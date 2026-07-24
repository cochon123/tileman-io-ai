from __future__ import annotations

import argparse
import importlib.util
import os
import warnings
from collections import deque
from pathlib import Path

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback, CheckpointCallback, EvalCallback
from stable_baselines3.common.env_checker import check_env
from stable_baselines3.common.vec_env import DummyVecEnv, SubprocVecEnv, VecMonitor

from .multiplayer_env import MultiplayerTilemanEnv
from .policy import CompactTilemanExtractor


class CombatMetricsCallback(BaseCallback):
    def __init__(self) -> None:
        super().__init__()
        self.areas: deque[float] = deque(maxlen=100)
        self.kills: deque[float] = deque(maxlen=100)
        self.captures: deque[float] = deque(maxlen=100)
        self.ranks: deque[float] = deque(maxlen=100)

    def _on_step(self) -> bool:
        for done, info in zip(self.locals.get("dones", ()), self.locals.get("infos", ())):
            if done:
                self.areas.append(float(info.get("peak_area", info.get("area", 0))))
                self.kills.append(float(info.get("kills", 0)))
                self.captures.append(float(info.get("captures", 0)))
                self.ranks.append(float(info.get("rank", 0)))
        return True

    def _on_rollout_end(self) -> None:
        if self.areas:
            self.logger.record("combat/area_mean", sum(self.areas) / len(self.areas))
            self.logger.record("combat/kills_mean", sum(self.kills) / len(self.kills))
            self.logger.record("combat/captures_mean", sum(self.captures) / len(self.captures))
            self.logger.record("combat/rank_mean", sum(self.ranks) / len(self.ranks))


def make_env(
    seed: int,
    world_size: int,
    opponents: int,
    kill_bonus: float,
    solo_probability: float,
    combat_scenario_probability: float,
    aggressive_opponents: bool,
):
    def factory() -> MultiplayerTilemanEnv:
        env = MultiplayerTilemanEnv(
            world_size=world_size,
            opponents=opponents,
            kill_bonus=kill_bonus,
            solo_probability=solo_probability,
            combat_scenario_probability=combat_scenario_probability,
            aggressive_opponents=aggressive_opponents,
            seed=seed,
        )
        env.reset(seed=seed)
        return env

    return factory


def make_vec_env(
    n_envs: int,
    seed: int,
    world_size: int,
    opponents: int,
    kill_bonus: float,
    solo_probability: float,
    combat_scenario_probability: float = 0.0,
    aggressive_opponents: bool = False,
):
    factories = [
        make_env(
            seed + index,
            world_size,
            opponents,
            kill_bonus,
            solo_probability,
            combat_scenario_probability,
            aggressive_opponents,
        )
        for index in range(n_envs)
    ]
    if n_envs == 1:
        vector = DummyVecEnv(factories)
    else:
        vector = SubprocVecEnv(factories, start_method="forkserver")
    return VecMonitor(vector, info_keywords=("area", "kills", "captures", "rank"))


def migrate_policy(old_model_path: Path, model: PPO) -> None:
    old_model = PPO.load(old_model_path, device="cpu")
    old_state = old_model.policy.state_dict()
    new_state = model.policy.state_dict()
    copied = expanded = skipped = 0

    for key, old_value in old_state.items():
        if key not in new_state:
            skipped += 1
            continue
        target = new_state[key]
        if target.shape == old_value.shape:
            new_state[key] = old_value.to(target.device)
            copied += 1
        elif (
            key.endswith("cnn.0.weight")
            and old_value.ndim == 4
            and old_value.shape[1] == 4
            and target.shape[1] == 7
            and target.shape[0] == old_value.shape[0]
        ):
            widened = torch.zeros_like(target)
            widened[:, :4] = old_value.to(target.device)
            new_state[key] = widened
            expanded += 1
        else:
            skipped += 1
    model.policy.load_state_dict(new_state)
    print(f"Migrated capture policy: {copied} tensors copied, {expanded} input layers expanded, {skipped} skipped")


def callbacks(output: Path, eval_env, n_envs: int, phase: str):
    return [
        CombatMetricsCallback(),
        CheckpointCallback(
            save_freq=max(100_000 // n_envs, 1),
            save_path=str(output / "checkpoints"),
            name_prefix=f"tileman_{phase}",
        ),
        EvalCallback(
            eval_env,
            best_model_save_path=str(output / "best"),
            log_path=str(output / "evaluation"),
            eval_freq=max(50_000 // n_envs, 1),
            n_eval_episodes=20,
            deterministic=True,
        ),
    ]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train a multiplayer combat policy")
    parser.add_argument("--source", type=Path, default=Path("runs/ppo-conservative/best/best_model.zip"))
    parser.add_argument(
        "--from-scratch",
        action="store_true",
        help="Randomly initialize the policy instead of loading --source",
    )
    parser.add_argument("--timesteps", type=int, default=1_000_000)
    parser.add_argument("--combat-fraction", type=float, default=0.3)
    parser.add_argument("--n-envs", type=int, default=min(8, os.cpu_count() or 1))
    parser.add_argument("--seed", type=int, default=31)
    parser.add_argument("--device", default="auto", choices=("auto", "cpu", "cuda"))
    parser.add_argument(
        "--torch-threads",
        type=int,
        default=1,
        help="CPU threads available to PPO inference and updates",
    )
    parser.add_argument("--output", type=Path, default=Path("runs/ppo-multiplayer"))
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if not args.from_scratch and not args.source.exists():
        raise FileNotFoundError(f"source capture model not found: {args.source}")
    if not 0 <= args.combat_fraction <= 1:
        raise ValueError("--combat-fraction must be between 0 and 1")
    if args.torch_threads < 1:
        raise ValueError("--torch-threads must be at least 1")
    args.output.mkdir(parents=True, exist_ok=True)
    probe = MultiplayerTilemanEnv()
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="The minimal resolution for an image.*")
        check_env(probe, warn=True)

    selected_device = args.device
    if selected_device == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("CUDA was requested but PyTorch cannot access the GPU")
    if selected_device == "auto":
        selected_device = "cuda" if torch.cuda.is_available() else "cpu"
    if selected_device == "cpu":
        torch.set_num_threads(args.torch_threads)
    initialization = "Training from scratch" if args.from_scratch else "Fine-tuning"
    print(
        f"{initialization} on {selected_device} with {args.n_envs} environment workers"
        + (
            f" and {args.torch_threads} PyTorch threads"
            if selected_device == "cpu"
            else ""
        )
    )

    combat_steps = int(args.timesteps * args.combat_fraction)
    objective_steps = args.timesteps - combat_steps
    train_env = make_vec_env(args.n_envs, args.seed, 64, 3, 0.5, 0.15, 0.6)
    eval_env = make_vec_env(1, args.seed + 10_000, 96, 6, 0.0, 0.0)
    tensorboard_log = (
        str(args.output / "tensorboard")
        if importlib.util.find_spec("tensorboard") is not None
        else None
    )
    policy_kwargs = {
        "features_extractor_class": CompactTilemanExtractor,
        "features_extractor_kwargs": {"features_dim": 256},
        "net_arch": {"pi": [128], "vf": [128]},
        "normalize_images": False,
    }
    model = PPO(
        "MultiInputPolicy",
        train_env,
        learning_rate=5e-5,
        n_steps=256,
        batch_size=256,
        n_epochs=4,
        gamma=0.995,
        gae_lambda=0.95,
        ent_coef=0.01,
        clip_range=0.2,
        target_kl=0.015,
        policy_kwargs=policy_kwargs,
        tensorboard_log=tensorboard_log,
        verbose=1,
        seed=args.seed,
        device=selected_device,
    )
    if args.from_scratch:
        print("Policy initialization: random weights (no checkpoint loaded)")
    else:
        migrate_policy(args.source, model)

    try:
        if combat_steps:
            print(f"Phase 1: {combat_steps:,} steps, exposed-trail curriculum, temporary +0.5 kill reward")
            model.learn(
                total_timesteps=combat_steps,
                callback=callbacks(args.output, eval_env, args.n_envs, "combat"),
                reset_num_timesteps=True,
                progress_bar=False,
            )
            model.save(args.output / "combat_model")
        train_env.close()

        if objective_steps:
            train_env = make_vec_env(
                args.n_envs,
                args.seed + 20_000,
                96,
                6,
                0.0,
                0.25,
                aggressive_opponents=True,
            )
            model.set_env(train_env)
            print(f"Phase 2: {objective_steps:,} steps, 6 opponents, outcome rewards only")
            model.learn(
                total_timesteps=objective_steps,
                callback=callbacks(args.output, eval_env, args.n_envs, "objective"),
                reset_num_timesteps=False,
                progress_bar=False,
            )
        model.save(args.output / "final_model")
    finally:
        train_env.close()
        eval_env.close()


if __name__ == "__main__":
    main()

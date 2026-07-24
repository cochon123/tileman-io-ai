from __future__ import annotations

import argparse
import importlib.util
import os
import warnings
from pathlib import Path

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import CheckpointCallback, EvalCallback
from stable_baselines3.common.env_checker import check_env
from stable_baselines3.common.vec_env import DummyVecEnv, SubprocVecEnv, VecMonitor

from .behavior_clone import behavior_clone
from .env import TilemanTrainingEnv
from .policy import CompactTilemanExtractor


def make_env(seed: int, world_size: int):
    def factory() -> TilemanTrainingEnv:
        env = TilemanTrainingEnv(world_shape=(world_size, world_size))
        env.reset(seed=seed)
        return env

    return factory


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train a conservative Tileman PPO policy")
    parser.add_argument("--timesteps", type=int, default=1_000_000)
    parser.add_argument("--n-envs", type=int, default=min(8, os.cpu_count() or 1))
    parser.add_argument("--world-size", type=int, default=128)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--device", default="auto", choices=("auto", "cpu", "cuda"))
    parser.add_argument("--expert-steps", type=int, default=20_000)
    parser.add_argument("--bc-epochs", type=int, default=4)
    parser.add_argument("--output", type=Path, default=Path("runs/ppo-conservative"))
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    probe = TilemanTrainingEnv(world_shape=(args.world_size, args.world_size))
    # The default SB3 CNN wants 36×36 images; our custom extractor supports 25×43.
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="The minimal resolution for an image.*")
        check_env(probe, warn=True)

    requested_device = args.device
    if requested_device == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("CUDA was requested but PyTorch cannot access the GPU")
    selected_device = "cuda" if requested_device == "auto" and torch.cuda.is_available() else requested_device
    if selected_device == "auto":
        selected_device = "cpu"
    if selected_device == "cpu":
        torch.set_num_threads(1)
    print(f"Training on {selected_device} with {args.n_envs} environment workers")

    factories = [make_env(args.seed + index, args.world_size) for index in range(args.n_envs)]
    vec_cls = SubprocVecEnv if args.n_envs > 1 else DummyVecEnv
    train_env = VecMonitor(vec_cls(factories, start_method="forkserver") if args.n_envs > 1 else vec_cls(factories))
    eval_env = VecMonitor(DummyVecEnv([make_env(args.seed + 10_000, args.world_size)]))
    rollout_size = 256 * args.n_envs
    batch_size = min(512, rollout_size)

    policy_kwargs = {
        "features_extractor_class": CompactTilemanExtractor,
        "features_extractor_kwargs": {"features_dim": 256},
        "net_arch": {"pi": [128], "vf": [128]},
        "normalize_images": False,
    }
    tensorboard_log = None
    if importlib.util.find_spec("tensorboard") is not None:
        tensorboard_log = str(args.output / "tensorboard")
    else:
        print("TensorBoard is not installed; continuing with console metrics only")
    model = PPO(
        "MultiInputPolicy",
        train_env,
        learning_rate=2.5e-4,
        n_steps=256,
        batch_size=batch_size,
        n_epochs=4,
        gamma=0.995,
        gae_lambda=0.95,
        ent_coef=0.01,
        clip_range=0.2,
        policy_kwargs=policy_kwargs,
        tensorboard_log=tensorboard_log,
        verbose=1,
        seed=args.seed,
        device=selected_device,
    )
    if args.expert_steps > 0 and args.bc_epochs > 0:
        print(f"Collecting {args.expert_steps} conservative expert steps")
        behavior_clone(
            model,
            steps=args.expert_steps,
            epochs=args.bc_epochs,
            batch_size=512,
            world_size=args.world_size,
            seed=args.seed + 20_000,
        )
    callbacks = [
        CheckpointCallback(
            save_freq=max(100_000 // args.n_envs, 1),
            save_path=str(args.output / "checkpoints"),
            name_prefix="tileman",
        ),
        EvalCallback(
            eval_env,
            best_model_save_path=str(args.output / "best"),
            log_path=str(args.output / "evaluation"),
            eval_freq=max(50_000 // args.n_envs, 1),
            n_eval_episodes=20,
            deterministic=True,
        ),
    ]
    try:
        model.learn(total_timesteps=args.timesteps, callback=callbacks, progress_bar=False)
        model.save(args.output / "final_model")
    finally:
        train_env.close()
        eval_env.close()


if __name__ == "__main__":
    main()

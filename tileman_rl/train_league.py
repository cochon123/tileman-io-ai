from __future__ import annotations

import argparse
import importlib.util
import os
from pathlib import Path

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import CheckpointCallback
from stable_baselines3.common.vec_env import SubprocVecEnv, VecMonitor

from .league_env import PolicyLeagueTilemanEnv
from .policy import CompactTilemanExtractor
from .train_multiplayer import CombatMetricsCallback, migrate_policy


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fine-tune a Tileman policy directly against a frozen PPO league"
    )
    parser.add_argument(
        "--source",
        type=Path,
        default=Path("runs/ppo-conservative/best/best_model.zip"),
    )
    parser.add_argument(
        "--opponent",
        action="append",
        type=Path,
        help="Frozen opponent checkpoint; repeat to mix several policies",
    )
    parser.add_argument("--timesteps", type=int, default=1_000_000)
    parser.add_argument("--n-envs", type=int, default=min(8, os.cpu_count() or 1))
    parser.add_argument("--world-size", type=int, default=96)
    parser.add_argument("--opponents", type=int, default=6)
    parser.add_argument("--seed", type=int, default=91)
    parser.add_argument("--learning-rate", type=float, default=2.5e-5)
    parser.add_argument("--device", choices=("cpu", "cuda", "auto"), default="auto")
    parser.add_argument("--output", type=Path, default=Path("runs/ppo-league"))
    return parser.parse_args()


def make_env(
    seed: int,
    opponent_paths: tuple[str, ...],
    world_size: int,
    opponents: int,
):
    def factory() -> PolicyLeagueTilemanEnv:
        return PolicyLeagueTilemanEnv(
            opponent_model_paths=opponent_paths,
            world_size=world_size,
            opponents=opponents,
            seed=seed,
        )

    return factory


def main() -> None:
    args = parse_args()
    opponent_paths = tuple(
        str(path) for path in (
            args.opponent or [Path("runs/ppo-conservative/best/best_model.zip")]
        )
    )
    missing = [path for path in (args.source, *map(Path, opponent_paths)) if not path.exists()]
    if missing:
        raise FileNotFoundError(f"model checkpoint not found: {missing[0]}")
    if args.device == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("CUDA requested but PyTorch cannot access it")
    device = args.device
    if device == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cpu":
        torch.set_num_threads(1)
    args.output.mkdir(parents=True, exist_ok=True)

    factories = [
        make_env(
            args.seed + index,
            opponent_paths,
            args.world_size,
            args.opponents,
        )
        for index in range(args.n_envs)
    ]
    train_env = VecMonitor(
        SubprocVecEnv(factories, start_method="forkserver"),
        info_keywords=("area", "kills", "captures", "rank"),
    )
    tensorboard_log = (
        str(args.output / "tensorboard")
        if importlib.util.find_spec("tensorboard") is not None
        else None
    )
    model = PPO(
        "MultiInputPolicy",
        train_env,
        learning_rate=args.learning_rate,
        n_steps=256,
        batch_size=min(512, 256 * args.n_envs),
        n_epochs=4,
        gamma=0.995,
        gae_lambda=0.95,
        ent_coef=0.015,
        clip_range=0.2,
        target_kl=0.015,
        policy_kwargs={
            "features_extractor_class": CompactTilemanExtractor,
            "features_extractor_kwargs": {"features_dim": 256},
            "net_arch": {"pi": [128], "vf": [128]},
            "normalize_images": False,
        },
        tensorboard_log=tensorboard_log,
        verbose=1,
        seed=args.seed,
        device=device,
    )
    migrate_policy(args.source, model)
    callbacks = [
        CombatMetricsCallback(),
        CheckpointCallback(
            save_freq=max(100_000 // args.n_envs, 1),
            save_path=str(args.output / "checkpoints"),
            name_prefix="tileman_league",
        ),
    ]
    print(
        f"League training on {device}: {args.timesteps:,} steps, "
        f"{args.n_envs} workers, opponents={opponent_paths}"
    )
    try:
        model.learn(args.timesteps, callback=callbacks, progress_bar=False)
        model.save(args.output / "final_model")
    finally:
        train_env.close()


if __name__ == "__main__":
    main()

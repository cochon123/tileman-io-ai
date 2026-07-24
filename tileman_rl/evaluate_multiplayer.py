from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import DummyVecEnv

from .multiplayer_env import MultiplayerTilemanEnv


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Evaluate a multiplayer Tileman policy")
    parser.add_argument("model", type=Path)
    parser.add_argument("--episodes", type=int, default=100)
    parser.add_argument("--envs", type=int, default=8)
    parser.add_argument("--world-size", type=int, default=96)
    parser.add_argument("--opponents", type=int, default=6)
    parser.add_argument("--aggressive-opponents", action="store_true")
    parser.add_argument("--device", default="cpu", choices=("cpu", "cuda", "auto"))
    parser.add_argument("--seed", type=int, default=50_000)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.device == "cpu":
        torch.set_num_threads(1)
    model = PPO.load(args.model, device=args.device)
    env = DummyVecEnv(
        [
            lambda index=index: MultiplayerTilemanEnv(
                world_size=args.world_size,
                opponents=args.opponents,
                solo_probability=0,
                kill_bonus=0,
                aggressive_opponents=args.aggressive_opponents,
                seed=args.seed + index,
            )
            for index in range(args.envs)
        ]
    )
    observations = env.reset()
    results: list[dict] = []
    while len(results) < args.episodes:
        actions, _ = model.predict(observations, deterministic=True)
        observations, _, dones, infos = env.step(actions)
        for done, info in zip(dones, infos):
            if done and len(results) < args.episodes:
                results.append(info)
    env.close()
    summary = {
        "episodes": len(results),
        "mean_area": float(np.mean([row["area"] for row in results])),
        "mean_kills": float(np.mean([row["kills"] for row in results])),
        "mean_captures": float(np.mean([row["captures"] for row in results])),
        "mean_rank": float(np.mean([row["rank"] for row in results])),
        "win_rate": float(np.mean([row["rank"] == 1 for row in results])),
        "death_rate": float(np.mean([row["deaths"] > 0 for row in results])),
    }
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

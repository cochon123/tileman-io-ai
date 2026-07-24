from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import PPO

from .env import TilemanTrainingEnv


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Evaluate a trained Tileman policy")
    parser.add_argument("model", type=Path)
    parser.add_argument("--episodes", type=int, default=100)
    parser.add_argument("--world-size", type=int, default=128)
    parser.add_argument("--seed", type=int, default=20_000)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    # Tiny single-sample inference is faster without a large CPU thread pool.
    torch.set_num_threads(1)
    model = PPO.load(args.model, device="cpu")
    env = TilemanTrainingEnv(world_shape=(args.world_size, args.world_size))
    results: list[dict[str, float | int | str]] = []

    for episode in range(args.episodes):
        observation, _ = env.reset(seed=args.seed + episode)
        terminated = truncated = False
        peak_trail = 0
        while not (terminated or truncated):
            action, _ = model.predict(observation, deterministic=True)
            observation, _, terminated, truncated, info = env.step(int(action))
            peak_trail = max(peak_trail, int(info["trail_length"]))
        results.append(
            {
                "area": int(info["area"]),
                "captures": int(info["captures"]),
                "steps": int(info["steps"]),
                "peak_trail": peak_trail,
                "reward": float(info["episode_reward"]),
                "end": str(info.get("episode_end", "unknown")),
            }
        )

    summary = {
        "episodes": args.episodes,
        "survival_rate": float(np.mean([row["end"] == "time_limit" for row in results])),
        "mean_area": float(np.mean([row["area"] for row in results])),
        "mean_captures": float(np.mean([row["captures"] for row in results])),
        "mean_peak_trail": float(np.mean([row["peak_trail"] for row in results])),
        "mean_reward": float(np.mean([row["reward"] for row in results])),
        "death_reasons": {
            reason: sum(row["end"] == reason for row in results)
            for reason in sorted({str(row["end"]) for row in results})
        },
    }
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

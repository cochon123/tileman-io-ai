from __future__ import annotations

import argparse
import time

import numpy as np

from tileman_rl.env import PythonTilemanTrainingEnv, TilemanTrainingEnv


def run(environment_class: type, actions: np.ndarray) -> tuple[float, int, float]:
    environment = environment_class(world_shape=(128, 128))
    environment.reset(seed=123)
    resets = 0
    checksum = 0.0
    started = time.perf_counter()
    for action in actions:
        observation, reward, terminated, truncated, _ = environment.step(int(action))
        checksum += reward + float(observation["stats"][4])
        if terminated or truncated:
            resets += 1
            environment.reset(seed=123 + resets)
    return time.perf_counter() - started, resets, checksum


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare Python and Rust simulator throughput")
    parser.add_argument("--steps", type=int, default=50_000)
    args = parser.parse_args()
    actions = np.random.default_rng(99).integers(0, 3, size=args.steps, dtype=np.int8)

    results = []
    for environment_class in (PythonTilemanTrainingEnv, TilemanTrainingEnv):
        elapsed, resets, checksum = run(environment_class, actions)
        results.append(elapsed)
        print(
            f"{environment_class.__name__:<30} "
            f"{args.steps / elapsed:>12,.0f} steps/s  "
            f"{elapsed:>7.3f}s  resets={resets} checksum={checksum:.6f}"
        )
    if TilemanTrainingEnv is PythonTilemanTrainingEnv:
        print("Rust extension is unavailable; build it before comparing backends.")
    else:
        print(f"speedup: {results[0] / results[1]:.1f}x")


if __name__ == "__main__":
    main()


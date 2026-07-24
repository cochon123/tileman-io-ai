from __future__ import annotations

import argparse
from time import perf_counter

import numpy as np

from tileman_rl.multiplayer_env import MultiplayerTilemanEnv


def run(backend: str, steps: int) -> dict[str, float | int]:
    env = MultiplayerTilemanEnv(
        world_size=64,
        opponents=3,
        max_episode_steps=1_000,
        kill_bonus=0.5,
        solo_probability=0.15,
        combat_scenario_probability=0.6,
        seed=31,
        backend=backend,
    )
    env.reset(seed=31)
    rng = np.random.default_rng(2026)
    episodes = kills = captures = 0
    started = perf_counter()
    for _ in range(steps):
        _, _, terminated, truncated, info = env.step(int(rng.integers(0, 3)))
        if terminated or truncated:
            episodes += 1
            kills += info["kills"]
            captures += info["captures"]
            env.reset()
    elapsed = perf_counter() - started
    return {
        "steps": steps,
        "seconds": elapsed,
        "steps_per_second": steps / elapsed,
        "episodes": episodes,
        "kills": kills,
        "captures": captures,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare multiplayer simulator backends")
    parser.add_argument("--steps", type=int, default=30_000)
    args = parser.parse_args()
    python_result = run("python", args.steps)
    rust_result = run("rust", args.steps)
    print("Python:", python_result)
    print("Rust:  ", rust_result)
    print(
        "Speedup:",
        f"{rust_result['steps_per_second'] / python_result['steps_per_second']:.1f}x",
    )


if __name__ == "__main__":
    main()

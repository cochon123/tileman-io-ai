from __future__ import annotations

import argparse
import json
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import PPO

from .multiworld import MultiAgentWorld


@dataclass
class TournamentPolicy:
    name: str
    model: PPO
    include_enemies: bool


def load_policy(name: str, path: Path, device: str) -> TournamentPolicy:
    model = PPO.load(path, device=device)
    channels = model.observation_space["grid"].shape[0]
    return TournamentPolicy(name, model, channels == 7)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run a balanced shared-world tournament between two PPO policies"
    )
    parser.add_argument("candidate", type=Path)
    parser.add_argument(
        "--baseline",
        type=Path,
        default=Path("runs/ppo-conservative/best/best_model.zip"),
    )
    parser.add_argument("--matches", type=int, default=8)
    parser.add_argument("--agents", type=int, default=16)
    parser.add_argument("--cols", type=int, default=160)
    parser.add_argument("--rows", type=int, default=120)
    parser.add_argument("--ticks", type=int, default=2_000)
    parser.add_argument("--seed", type=int, default=70_000)
    parser.add_argument("--device", choices=("cpu", "cuda", "auto"), default="cuda")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.agents < 2 or args.agents % 2:
        raise ValueError("--agents must be an even number of at least 2")
    if args.matches < 2 or args.matches % 2:
        raise ValueError("--matches must be an even number so every seed can swap sides")
    if args.device == "cpu":
        torch.set_num_threads(1)
    candidate = load_policy("candidate", args.candidate, args.device)
    baseline = load_policy("baseline", args.baseline, args.device)
    policies = (candidate, baseline)
    worlds = [
        MultiAgentWorld(
            cols=args.cols,
            rows=args.rows,
            agent_count=args.agents,
            # Every seed is run twice with policy assignments swapped. This
            # cancels spawn quality and the world's deterministic ID ordering.
            seed=args.seed + match_index // 2,
        )
        for match_index in range(args.matches)
    ]
    # Alternating IDs remove the first-half/second-half spawn grouping. Flipping
    # parity between matches also cancels the world's low-ID movement-order bias.
    candidate_ids = [
        {
            agent.id
            for agent in world.agents
            if (agent.id + match_index) % 2 == 0
        }
        for match_index, world in enumerate(worlds)
    ]

    area_integral = {"candidate": 0.0, "baseline": 0.0}
    leader_ticks = {"candidate": 0, "baseline": 0}
    started = time.perf_counter()
    for _ in range(args.ticks):
        actions_by_world: list[dict[int, int]] = [{} for _ in worlds]
        for policy in policies:
            grids: list[np.ndarray] = []
            stats: list[np.ndarray] = []
            destinations: list[tuple[int, int]] = []
            for world_index, world in enumerate(worlds):
                observations, alive_ids = world.observations(
                    include_enemies=policy.include_enemies
                )
                for observation_index, agent_id in enumerate(alive_ids):
                    is_candidate = agent_id in candidate_ids[world_index]
                    if is_candidate != (policy.name == "candidate"):
                        continue
                    grids.append(observations["grid"][observation_index])
                    stats.append(observations["stats"][observation_index])
                    destinations.append((world_index, agent_id))
            if grids:
                batch = {"grid": np.stack(grids), "stats": np.stack(stats)}
                predicted, _ = policy.model.predict(batch, deterministic=True)
                for (world_index, agent_id), action in zip(destinations, predicted):
                    actions_by_world[world_index][agent_id] = int(action)

        for world_index, (world, actions) in enumerate(zip(worlds, actions_by_world)):
            world.step(actions)
            candidate_area = sum(
                agent.area for agent in world.agents
                if agent.id in candidate_ids[world_index]
            )
            baseline_area = sum(
                agent.area for agent in world.agents
                if agent.id not in candidate_ids[world_index]
            )
            area_integral["candidate"] += candidate_area
            area_integral["baseline"] += baseline_area
            leader = max(world.agents, key=lambda agent: (agent.area, agent.kills, -agent.id))
            leader_name = (
                "candidate" if leader.id in candidate_ids[world_index] else "baseline"
            )
            leader_ticks[leader_name] += 1

    agents_per_policy = args.agents // 2
    divisor = args.matches * agents_per_policy
    totals: dict[str, dict[str, float]] = {}
    for name in ("candidate", "baseline"):
        selected = [
            agent
            for world_index, world in enumerate(worlds)
            for agent in world.agents
            if (agent.id in candidate_ids[world_index]) == (name == "candidate")
        ]
        totals[name] = {
            "mean_area": area_integral[name] / (args.ticks * divisor),
            "final_area": sum(agent.area for agent in selected) / divisor,
            "captures": sum(agent.captures for agent in selected) / divisor,
            "kills": sum(agent.kills for agent in selected) / divisor,
            "deaths": sum(agent.deaths for agent in selected) / divisor,
            "leader_share": leader_ticks[name] / (args.ticks * args.matches),
        }
    total_integral = area_integral["candidate"] + area_integral["baseline"]
    summary = {
        "matches": args.matches,
        "ticks": args.ticks,
        "agents_per_policy": agents_per_policy,
        "seconds": time.perf_counter() - started,
        "territory_share": area_integral["candidate"] / max(total_integral, 1),
        **totals,
    }
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

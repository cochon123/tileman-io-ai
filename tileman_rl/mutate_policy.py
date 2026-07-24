from __future__ import annotations

import argparse
from pathlib import Path

import torch
from stable_baselines3 import PPO


def main() -> None:
    parser = argparse.ArgumentParser(description="Create a PPO action-logit bias variant")
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--straight", type=float, default=0.0)
    parser.add_argument("--left", type=float, default=0.0)
    parser.add_argument("--right", type=float, default=0.0)
    args = parser.parse_args()

    model = PPO.load(args.source, device="cpu")
    delta = torch.tensor(
        [args.straight, args.left, args.right],
        dtype=model.policy.action_net.bias.dtype,
    )
    with torch.no_grad():
        model.policy.action_net.bias.add_(delta)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    model.save(args.output)
    print(f"saved {args.output}.zip with action bias delta {delta.tolist()}")


if __name__ == "__main__":
    main()

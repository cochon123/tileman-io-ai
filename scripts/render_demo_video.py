#!/usr/bin/env python3
"""Headless renderer: runs the trained policies on the shared world and
streams RGB frames to ffmpeg to produce a demo video.

Usage:
    .venv/bin/python scripts/render_demo_video.py \
        --output assets/gameplay.mp4 \
        --frames 600 --fps 30 --device cpu
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

import numpy as np

# Make the package importable when running from the repo root.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from stable_baselines3 import PPO

from tileman_rl.multiworld import MultiAgentWorld
from tileman_rl.env import STRAIGHT, TURN_LEFT, TURN_RIGHT  # noqa: F401


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def render_frame(
    owner: np.ndarray,
    trails: np.ndarray,
    agents: list,
    cols: int,
    rows: int,
    scale: int,
    bg: tuple[int, int, int] = (10, 12, 20),
) -> np.ndarray:
    """Render the world state to an RGB uint8 frame (HxWx3)."""
    H, W = rows * scale, cols * scale
    frame = np.tile(np.array(bg, dtype=np.uint8), (H, W, 1))

    # Territory tiles — darkened fill per owner.
    for agent in agents:
        if not agent.alive:
            continue
        code = agent.id + 1
        mask = owner == code
        if not mask.any():
            continue
        rgb = np.array(hex_to_rgb(agent.color), dtype=np.int16)
        fill = (rgb * 0.55).clip(0, 255).astype(np.uint8)
        ys, xs = np.where(mask)
        for y, x in zip(ys, xs):
            y0, y1 = y * scale, (y + 1) * scale
            x0, x1 = x * scale, (x + 1) * scale
            frame[y0:y1, x0:x1] = fill

    # Trails — bright full-color cells.
    for agent in agents:
        if not agent.alive:
            continue
        code = agent.id + 1
        mask = trails == code
        if not mask.any():
            continue
        rgb = np.array(hex_to_rgb(agent.color), dtype=np.uint8)
        ys, xs = np.where(mask)
        for y, x in zip(ys, xs):
            y0, y1 = y * scale, (y + 1) * scale
            x0, x1 = x * scale, (x + 1) * scale
            frame[y0:y1, x0:x1] = rgb

    # Agent heads — bright white pixel.
    head_rgb = np.array([245, 250, 255], dtype=np.uint8)
    for agent in agents:
        if not agent.alive:
            continue
        y0, y1 = agent.y * scale, (agent.y + 1) * scale
        x0, x1 = agent.x * scale, (agent.x + 1) * scale
        frame[y0:y1, x0:x1] = head_rgb

    return frame


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default="runs/ppo-conservative/best/best_model.zip")
    parser.add_argument("--model-b", default=None)
    parser.add_argument("--model-c", default=None)
    parser.add_argument("--agents", type=int, default=24)
    parser.add_argument("--cols", type=int, default=160)
    parser.add_argument("--rows", type=int, default=112)
    parser.add_argument("--frames", type=int, default=600)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--scale", type=int, default=5)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--output", default="assets/gameplay.mp4")
    args = parser.parse_args()

    print(f"[render] building world {args.cols}x{args.rows}, {args.agents} agents", flush=True)
    world = MultiAgentWorld(cols=args.cols, rows=args.rows, agent_count=args.agents)

    model_paths = [args.model]
    if args.model_b:
        model_paths.append(args.model_b)
    if args.model_c:
        model_paths.append(args.model_c)
    labels = {
        1: ("AI",),
        2: ("OLD", "NEW"),
        3: ("OLD", "KILLER", "CHAMP"),
    }[len(model_paths)]

    print(f"[render] loading models: {labels}", flush=True)
    policies = []
    for label, path in zip(labels, model_paths):
        model = PPO.load(path, device=args.device)
        grid_shape = model.observation_space["grid"].shape
        include_enemies = bool(grid_shape and grid_shape[0] == 7)
        policies.append((label, model, include_enemies))
        print(f"  - {label}: {path} (enemies={include_enemies})", flush=True)

    # Interleave agent IDs across policies to avoid movement-order bias.
    policy_count = len(policies)
    agent_ids_by_policy = [
        set(range(i, args.agents, policy_count)) for i in range(policy_count)
    ]

    H, W = args.rows * args.scale, args.cols * args.scale
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    ffmpeg_cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo",
        "-pixel_format", "rgb24",
        "-video_size", f"{W}x{H}",
        "-framerate", str(args.fps),
        "-i", "-",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-preset", "veryfast",
        "-crf", "23",
        str(out_path),
    ]
    print(f"[render] ffmpeg: {' '.join(ffmpeg_cmd)}", flush=True)
    proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)

    def write_frame(frame: np.ndarray) -> None:
        assert frame.shape == (H, W, 3), f"bad shape {frame.shape}"
        assert proc.stdin is not None
        proc.stdin.write(frame.tobytes())

    print(f"[render] simulating {args.frames} frames...", flush=True)
    for i in range(args.frames):
        action_by_agent: dict[int, int] = {}
        obs_cache: dict[bool, tuple[dict, list[int]]] = {}
        for idx, (label, model, include_enemies) in enumerate(policies):
            if include_enemies not in obs_cache:
                obs_cache[include_enemies] = world.observations(include_enemies=include_enemies)
            obs, agent_ids = obs_cache[include_enemies]
            my_ids = agent_ids_by_policy[idx]
            my_idx = [j for j, aid in enumerate(agent_ids) if aid in my_ids]
            if not my_idx:
                continue
            sub = {k: v[my_idx] for k, v in obs.items()}
            actions, _ = model.predict(sub, deterministic=True)
            action_by_agent.update(
                (agent_ids[j], int(a)) for j, a in zip(my_idx, actions)
            )
        world.step(action_by_agent)

        if i % 30 == 0:
            alive = sum(1 for a in world.agents if a.alive)
            print(f"  frame {i}/{args.frames}  tick {world.tick}  alive={alive}", flush=True)

        frame = render_frame(
            world.owner, world.trails, world.agents, args.cols, args.rows, args.scale
        )
        write_frame(frame)

    assert proc.stdin is not None
    proc.stdin.close()
    proc.wait()
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr.decode() if proc.stderr else "")
        sys.exit(1)
    print(f"[render] wrote {out_path}", flush=True)


if __name__ == "__main__":
    main()

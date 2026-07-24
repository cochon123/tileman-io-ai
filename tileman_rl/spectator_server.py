from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import threading
import time
from dataclasses import dataclass
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from stable_baselines3 import PPO

from .multiworld import MultiAgentWorld
from .env import STRAIGHT, TURN_LEFT, TURN_RIGHT


@dataclass
class SpectatorPolicy:
    label: str
    path: Path
    model: PPO
    include_enemies: bool
    agent_ids: set[int]


def partition_agent_ids(agent_count: int, policy_count: int) -> list[set[int]]:
    """Interleave policy assignments to avoid low-ID movement-order bias."""
    return [set(range(index, agent_count, policy_count)) for index in range(policy_count)]


def partition_agent_counts(counts: tuple[int, ...]) -> list[set[int]]:
    """Interleave exact policy populations while preserving requested counts."""
    if not counts or any(count < 1 for count in counts):
        raise ValueError("every policy must control at least one agent")
    assignments = [set() for _ in counts]
    remaining = list(counts)
    policy_index = 0
    for agent_id in range(sum(counts)):
        while remaining[policy_index] == 0:
            policy_index = (policy_index + 1) % len(counts)
        assignments[policy_index].add(agent_id)
        remaining[policy_index] -= 1
        policy_index = (policy_index + 1) % len(counts)
    return assignments


class SpectatorSimulation:
    def __init__(
        self,
        model_path: Path,
        cols: int,
        rows: int,
        agent_count: int,
        tick_rate: float,
        device: str,
        model_b_path: Path | None = None,
        model_c_path: Path | None = None,
        labels: tuple[str, ...] | None = None,
        agent_counts: tuple[int, ...] | None = None,
    ) -> None:
        self.model_path = model_path
        self.tick_rate = tick_rate
        self.world = MultiAgentWorld(cols=cols, rows=rows, agent_count=agent_count)
        paths = [model_path]
        if model_b_path:
            paths.append(model_b_path)
        if model_c_path:
            paths.append(model_c_path)
        if labels is None:
            labels = {
                1: ("AI",),
                2: ("OLD", "NEW"),
                3: ("OLD", "MULTI", "CHAMP"),
            }[len(paths)]
        if len(labels) != len(paths):
            raise ValueError("policy labels must match the number of models")
        if agent_counts is not None:
            if len(agent_counts) != len(paths) or sum(agent_counts) != agent_count:
                raise ValueError("policy counts must match models and total agents")
            assignments = partition_agent_counts(agent_counts)
        else:
            assignments = partition_agent_ids(agent_count, len(paths))
        policy_specs = list(zip(labels, paths, assignments))
        self.policies: list[SpectatorPolicy] = []
        for label, path, agent_ids in policy_specs:
            model = PPO.load(path, device=device)
            grid_shape = model.observation_space["grid"].shape
            self.policies.append(
                SpectatorPolicy(
                    label=label,
                    path=path,
                    model=model,
                    include_enemies=bool(grid_shape and grid_shape[0] == 7),
                    agent_ids=agent_ids,
                )
            )
        # Kept for compatibility with callers that inspect the single-model spectator.
        self.model = self.policies[0].model
        self.include_enemies = self.policies[0].include_enemies
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.thread = threading.Thread(target=self._run, name="tileman-simulation", daemon=True)
        self.cached_state = b"{}"
        self.started_at = time.monotonic()
        self.player_agent_id: int | None = None
        self.player_direction: int | None = None
        self.player_paused = False
        self._cache_state()

    def start(self) -> None:
        self.thread.start()

    def stop(self) -> None:
        self.stop_event.set()
        self.thread.join(timeout=3)

    def _run(self) -> None:
        interval = 1.0 / self.tick_rate
        next_tick = time.monotonic()
        while not self.stop_event.is_set():
            with self.lock:
                action_by_agent: dict[int, int] = {}
                observation_cache: dict[bool, tuple[dict, list[int]]] = {}
                for policy in self.policies:
                    if policy.include_enemies not in observation_cache:
                        observation_cache[policy.include_enemies] = self.world.observations(
                            include_enemies=policy.include_enemies
                        )
                    observation, agent_ids = observation_cache[policy.include_enemies]
                    indices = [
                        index for index, agent_id in enumerate(agent_ids)
                        if agent_id in policy.agent_ids
                    ]
                    if not indices:
                        continue
                    policy_observation = {
                        key: values[indices] for key, values in observation.items()
                    }
                    actions, _ = policy.model.predict(policy_observation, deterministic=True)
                    action_by_agent.update(
                        (agent_ids[index], int(action))
                        for index, action in zip(indices, actions)
                    )
                if self.player_agent_id is not None:
                    player = self.world.agents[self.player_agent_id]
                    action_by_agent.pop(self.player_agent_id, None)
                    if player.alive and not self.player_paused:
                        desired = player.direction if self.player_direction is None else self.player_direction
                        turn = (desired - player.direction) % 4
                        action_by_agent[self.player_agent_id] = (
                            STRAIGHT if turn == 0 else TURN_LEFT if turn == 3 else TURN_RIGHT
                        )
                self.world.step(action_by_agent)
                self._cache_state()
            next_tick += interval
            delay = next_tick - time.monotonic()
            if delay > 0:
                self.stop_event.wait(delay)
            else:
                next_tick = time.monotonic()

    def _cache_state(self) -> None:
        agents = self.world.public_agents()
        policy_by_agent = {
            agent_id: policy.label
            for policy in self.policies
            for agent_id in policy.agent_ids
        }
        for agent in agents:
            agent["policy"] = policy_by_agent[agent["id"]]
        payload = {
            "cols": self.world.cols,
            "rows": self.world.rows,
            "tick": self.world.tick,
            "tickRate": self.tick_rate,
            "territory": base64.b64encode(self.world.owner.astype("<u2", copy=False).tobytes()).decode("ascii"),
            "trails": base64.b64encode(self.world.trails.astype("<u2", copy=False).tobytes()).decode("ascii"),
            "agents": agents,
            "model": " vs ".join(policy.label for policy in self.policies),
            "models": [
                {"label": policy.label, "path": str(policy.path)}
                for policy in self.policies
            ],
            "uptime": time.monotonic() - self.started_at,
            "playerId": self.player_agent_id,
            "playerPaused": self.player_paused,
        }
        self.cached_state = json.dumps(payload, separators=(",", ":")).encode("utf-8")

    def state(self) -> bytes:
        with self.lock:
            return self.cached_state

    def player_command(self, command: str, direction: int | None = None) -> bytes:
        with self.lock:
            if command == "join":
                if self.player_agent_id is None:
                    self.player_agent_id = next(
                        (agent.id for agent in self.world.agents if agent.alive), 0
                    )
                self.player_paused = False
                self.player_direction = self.world.agents[self.player_agent_id].direction
            elif self.player_agent_id is None:
                raise ValueError("join the game before sending controls")
            elif command == "direction":
                if direction not in range(4):
                    raise ValueError("direction must be between 0 and 3")
                self.player_direction = direction
                self.player_paused = False
            elif command == "pause":
                self.player_paused = not self.player_paused
            elif command == "retry":
                agent = self.world.agents[self.player_agent_id]
                if not agent.alive:
                    self.world._spawn(agent)
                self.player_paused = False
                self.player_direction = agent.direction
            else:
                raise ValueError("unknown player command")
            self._cache_state()
            return json.dumps({
                "playerId": self.player_agent_id,
                "paused": self.player_paused,
            }).encode("utf-8")


def make_handler(simulation: SpectatorSimulation, root: Path):
    class SpectatorHandler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802
            if urlparse(self.path).path != "/api/player":
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            try:
                length = min(int(self.headers.get("Content-Length", "0")), 4096)
                payload = json.loads(self.rfile.read(length) or b"{}")
                body = simulation.player_command(payload.get("command", ""), payload.get("direction"))
            except (ValueError, TypeError, json.JSONDecodeError) as error:
                self.send_error(HTTPStatus.BAD_REQUEST, str(error))
                return
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:  # noqa: N802
            path = urlparse(self.path).path
            if path == "/api/state":
                body = simulation.state()
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)
                return

            if path == "/":
                path = "/spectator.html"
            relative = unquote(path).lstrip("/")
            requested = (root / relative).resolve()
            if root not in requested.parents and requested != root:
                self.send_error(HTTPStatus.FORBIDDEN)
                return
            try:
                body = requested.read_bytes()
            except (FileNotFoundError, IsADirectoryError):
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            content_type, _ = mimetypes.guess_type(requested.name)
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", content_type or "application/octet-stream")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, message: str, *args: object) -> None:
            if self.path != "/api/state":
                super().log_message(message, *args)

    return SpectatorHandler


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run the trained multi-agent Tileman spectator")
    parser.add_argument("--model", type=Path, default=Path("runs/ppo-conservative/best/best_model.zip"))
    parser.add_argument("--model-b", type=Path, help="Optional second model controlling the latter half of agents")
    parser.add_argument("--model-c", type=Path, help="Optional third model; requires --model-b")
    parser.add_argument("--label", default=None, help="Leaderboard label for the first model")
    parser.add_argument("--label-b", default=None, help="Leaderboard label for the second model")
    parser.add_argument("--label-c", default=None, help="Leaderboard label for the third model")
    parser.add_argument("--count", type=int, default=None, help="Instances controlled by the first model")
    parser.add_argument("--count-b", type=int, default=None, help="Instances controlled by the second model")
    parser.add_argument("--count-c", type=int, default=None, help="Instances controlled by the third model")
    parser.add_argument("--agents", type=int, default=32)
    parser.add_argument("--cols", type=int, default=256)
    parser.add_argument("--rows", type=int, default=180)
    parser.add_argument("--tick-rate", type=float, default=8.4)
    parser.add_argument("--device", default="auto", choices=("auto", "cpu", "cuda"))
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4174)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if not args.model.exists():
        raise FileNotFoundError(f"trained model not found: {args.model}")
    if args.model_b is not None and not args.model_b.exists():
        raise FileNotFoundError(f"second trained model not found: {args.model_b}")
    if args.model_c is not None and args.model_b is None:
        raise ValueError("--model-c requires --model-b")
    if args.model_c is not None and not args.model_c.exists():
        raise FileNotFoundError(f"third trained model not found: {args.model_c}")
    model_count = 1 + int(args.model_b is not None) + int(args.model_c is not None)
    custom_labels = (args.label, args.label_b, args.label_c)[:model_count]
    labels = (
        tuple(label or f"AI-{index + 1}" for index, label in enumerate(custom_labels))
        if any(label is not None for label in custom_labels)
        else None
    )
    custom_counts = (args.count, args.count_b, args.count_c)[:model_count]
    if any(count is not None for count in custom_counts):
        if any(count is None or count < 1 for count in custom_counts):
            raise ValueError("provide a positive count for every selected model")
        agent_counts = tuple(int(count) for count in custom_counts)
        if sum(agent_counts) != args.agents:
            raise ValueError("model counts must add up to --agents")
    else:
        agent_counts = None
    root = Path.cwd().resolve()
    simulation = SpectatorSimulation(
        args.model,
        args.cols,
        args.rows,
        args.agents,
        args.tick_rate,
        args.device,
        model_b_path=args.model_b,
        model_c_path=args.model_c,
        labels=labels,
        agent_counts=agent_counts,
    )
    server = ThreadingHTTPServer((args.host, args.port), make_handler(simulation, root))
    simulation.start()
    print(f"Tileman spectator: http://{args.host}:{args.port}")
    if len(simulation.policies) > 1:
        groups = ", ".join(
            f"{len(policy.agent_ids)} {policy.label} from {policy.path}"
            for policy in simulation.policies
        )
        print(f"Running {groups} on a {args.cols}×{args.rows} world")
    else:
        print(f"Running {args.agents} clones from {args.model} on a {args.cols}×{args.rows} world")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
        simulation.stop()
        server.server_close()


if __name__ == "__main__":
    main()

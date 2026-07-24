from __future__ import annotations

import colorsys
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from .env import DIRECTIONS, STRAIGHT, TURN_LEFT, TURN_RIGHT

try:
    from ._rust_core import MultiAgentCore as _RustMultiAgentCore
except (ImportError, AttributeError):
    _RustMultiAgentCore = None


NAMES = (
    "Atlas", "Nova", "Pixel", "Orbit", "Mosaic", "Vector", "Echo", "Comet",
    "Prism", "Kite", "Rook", "Glitch", "Nimbus", "Quartz", "Ember", "Tango",
    "Lumen", "Vega", "Juno", "Flux", "Pico", "Sable", "Cobalt", "Mango",
    "Axiom", "Tempo", "Onyx", "Ziggy", "Delta", "Neon", "Astro", "Basil",
    "Cosmo", "Fable", "Indigo", "Karma", "Lotus", "Mako", "Opal", "Rivet",
    "Sol", "Vivid", "Wisp", "Yarrow", "Zenith", "Arlo", "Bento", "Cinder",
)


def agent_color(index: int) -> str:
    hue = (index * 0.61803398875) % 1.0
    red, green, blue = colorsys.hsv_to_rgb(hue, 0.78, 0.96)
    return f"#{round(red * 255):02x}{round(green * 255):02x}{round(blue * 255):02x}"


@dataclass
class Agent:
    id: int
    name: str
    color: str
    x: int = 0
    y: int = 0
    direction: int = 0
    home_x: int = 0
    home_y: int = 0
    area: int = 0
    captures: int = 0
    kills: int = 0
    deaths: int = 0
    outside_steps: int = 0
    alive: bool = False
    respawn_ticks: int = 0
    trail_cells: list[tuple[int, int]] = field(default_factory=list)


class MultiAgentWorld:
    """Shared territory world driven by batches of relative policy actions."""

    def __init__(
        self,
        cols: int = 256,
        rows: int = 180,
        agent_count: int = 32,
        viewport_shape: tuple[int, int] = (25, 43),
        spawn_size: int = 5,
        seed: int = 11,
        backend: str | None = None,
    ) -> None:
        if agent_count > len(NAMES):
            raise ValueError(f"agent_count cannot exceed {len(NAMES)}")
        if backend not in (None, "python", "rust"):
            raise ValueError("backend must be 'python', 'rust', or None")
        if backend == "rust" and _RustMultiAgentCore is None:
            raise RuntimeError("Rust multiplayer core is not installed")
        self.cols = cols
        self.rows = rows
        self.agent_count = agent_count
        self.view_rows, self.view_cols = viewport_shape
        self.spawn_size = spawn_size
        self.rng = np.random.default_rng(seed)
        self.owner = np.zeros((rows, cols), dtype=np.uint16)
        self.trails = np.zeros((rows, cols), dtype=np.uint16)
        self._reachable = np.zeros((rows, cols), dtype=np.bool_)
        self.agents = [Agent(i, f"{NAMES[i]}-{i + 1:02d}", agent_color(i)) for i in range(agent_count)]
        self.tick = 0
        self._rust_core = (
            _RustMultiAgentCore(rows, cols, self.view_rows, self.view_cols)
            if backend != "python" and _RustMultiAgentCore is not None
            else None
        )
        self.backend = "rust" if self._rust_core is not None else "python"

        view_y, view_x = np.indices((self.view_rows, self.view_cols), dtype=np.int32)
        forward = self.view_rows // 2 - view_y
        right = view_x - self.view_cols // 2
        self._camera_offsets = np.empty((4, 2, self.view_rows, self.view_cols), dtype=np.int32)
        for direction, (forward_x, forward_y) in enumerate(DIRECTIONS):
            right_x, right_y = -forward_y, forward_x
            self._camera_offsets[direction, 0] = forward * forward_x + right * right_x
            self._camera_offsets[direction, 1] = forward * forward_y + right * right_y

        for agent in self.agents:
            self._spawn(agent)

    def _inside(self, x: int, y: int) -> bool:
        return 0 <= x < self.cols and 0 <= y < self.rows

    def _spawn(self, agent: Agent) -> None:
        radius = self.spawn_size // 2
        clearance = radius + 6
        x = y = 0
        for _ in range(500):
            candidate_x = int(self.rng.integers(clearance, self.cols - clearance))
            candidate_y = int(self.rng.integers(clearance, self.rows - clearance))
            region = self.owner[
                candidate_y - clearance : candidate_y + clearance + 1,
                candidate_x - clearance : candidate_x + clearance + 1,
            ]
            if not region.any():
                x, y = candidate_x, candidate_y
                break
        else:
            x = int(self.rng.integers(radius + 1, self.cols - radius - 1))
            y = int(self.rng.integers(radius + 1, self.rows - radius - 1))

        code = agent.id + 1
        self.owner[y - radius : y + radius + 1, x - radius : x + radius + 1] = code
        self.trails[self.trails == code] = 0
        agent.x = agent.home_x = x
        agent.y = agent.home_y = y
        agent.direction = int(self.rng.integers(0, 4))
        agent.area = self.spawn_size**2
        agent.outside_steps = 0
        agent.alive = True
        agent.respawn_ticks = 0
        agent.trail_cells = []

    def observations(self, include_enemies: bool = False) -> tuple[dict[str, np.ndarray], list[int]]:
        if self._rust_core is not None:
            grid_bytes, stats_bytes, ids = self._rust_core.observations(
                self.owner.tobytes(),
                self.trails.tobytes(),
                self._native_states(),
                [agent.trail_cells for agent in self.agents],
                include_enemies,
            )
            channel_count = 7 if include_enemies else 4
            count = len(ids)
            return {
                "grid": np.frombuffer(grid_bytes, dtype=np.uint8).reshape(
                    count, channel_count, self.view_rows, self.view_cols
                ),
                "stats": np.frombuffer(stats_bytes, dtype=np.float32).reshape(count, 5),
            }, ids

        alive = [agent for agent in self.agents if agent.alive]
        count = len(alive)
        channel_count = 7 if include_enemies else 4
        camera = np.zeros((count, channel_count, self.view_rows, self.view_cols), dtype=np.uint8)
        stats = np.zeros((count, 5), dtype=np.float32)
        centre_y = self.view_rows // 2
        centre_x = self.view_cols // 2
        heads = np.zeros_like(self.owner)
        if include_enemies:
            for agent in alive:
                heads[agent.y, agent.x] = agent.id + 1

        for batch_index, agent in enumerate(alive):
            code = agent.id + 1
            offsets = self._camera_offsets[agent.direction]
            world_x = agent.x + offsets[0]
            world_y = agent.y + offsets[1]
            visible = (
                (world_x >= 0) & (world_x < self.cols) & (world_y >= 0) & (world_y < self.rows)
            )
            visible_owner = np.zeros((self.view_rows, self.view_cols), dtype=np.uint16)
            visible_trail = np.zeros_like(visible_owner)
            visible_heads = np.zeros_like(visible_owner)
            visible_owner[visible] = self.owner[world_y[visible], world_x[visible]]
            visible_trail[visible] = self.trails[world_y[visible], world_x[visible]]
            if include_enemies:
                visible_heads[visible] = heads[world_y[visible], world_x[visible]]
            camera[batch_index, 0, visible_owner == code] = 255
            camera[batch_index, 1, visible_trail == code] = 255
            camera[batch_index, 2, centre_y, centre_x] = 255
            camera[batch_index, 3, ~visible] = 255
            if include_enemies:
                camera[batch_index, 4, (visible_owner != 0) & (visible_owner != code)] = 255
                camera[batch_index, 5, (visible_trail != 0) & (visible_trail != code)] = 255
                camera[batch_index, 6, (visible_heads != 0) & (visible_heads != code)] = 255

            forward_x, forward_y = DIRECTIONS[agent.direction]
            right_x, right_y = -forward_y, forward_x
            home_dx = agent.home_x - agent.x
            home_dy = agent.home_y - agent.y
            stats[batch_index] = (
                min(len(agent.trail_cells) / 32.0, 1.0),
                min(agent.outside_steps / 32.0, 1.0),
                np.clip((home_dx * right_x + home_dy * right_y) / max(centre_x, 1), -1, 1),
                np.clip((home_dx * forward_x + home_dy * forward_y) / max(centre_y, 1), -1, 1),
                min(agent.area / (128 * 128), 1.0),
            )
        return {"grid": camera, "stats": stats}, [agent.id for agent in alive]

    def observation_for(self, agent_id: int, include_enemies: bool = True) -> dict[str, np.ndarray]:
        """Return one agent's observation, including a terminal observation after death."""
        if self._rust_core is not None:
            grid_bytes, stats_bytes = self._rust_core.observation_for(
                self.owner.tobytes(),
                self.trails.tobytes(),
                self._native_states(),
                [agent.trail_cells for agent in self.agents],
                agent_id,
                include_enemies,
            )
            channel_count = 7 if include_enemies else 4
            return {
                "grid": np.frombuffer(grid_bytes, dtype=np.uint8).reshape(
                    channel_count, self.view_rows, self.view_cols
                ),
                "stats": np.frombuffer(stats_bytes, dtype=np.float32),
            }

        agent = self.agents[agent_id]
        channel_count = 7 if include_enemies else 4
        camera = np.zeros(
            (channel_count, self.view_rows, self.view_cols), dtype=np.uint8
        )
        centre_y = self.view_rows // 2
        centre_x = self.view_cols // 2
        code = agent.id + 1
        offsets = self._camera_offsets[agent.direction]
        world_x = agent.x + offsets[0]
        world_y = agent.y + offsets[1]
        visible = (
            (world_x >= 0)
            & (world_x < self.cols)
            & (world_y >= 0)
            & (world_y < self.rows)
        )
        visible_owner = np.zeros(
            (self.view_rows, self.view_cols), dtype=np.uint16
        )
        visible_trail = np.zeros_like(visible_owner)
        visible_owner[visible] = self.owner[world_y[visible], world_x[visible]]
        visible_trail[visible] = self.trails[world_y[visible], world_x[visible]]

        camera[0, visible_owner == code] = 255
        camera[1, visible_trail == code] = 255
        camera[2, centre_y, centre_x] = 255
        camera[3, ~visible] = 255
        if include_enemies:
            heads = np.zeros_like(self.owner)
            for other in self.agents:
                if other.alive:
                    heads[other.y, other.x] = other.id + 1
            visible_heads = np.zeros_like(visible_owner)
            visible_heads[visible] = heads[world_y[visible], world_x[visible]]
            camera[4, (visible_owner != 0) & (visible_owner != code)] = 255
            camera[5, (visible_trail != 0) & (visible_trail != code)] = 255
            camera[6, (visible_heads != 0) & (visible_heads != code)] = 255

        forward_x, forward_y = DIRECTIONS[agent.direction]
        right_x, right_y = -forward_y, forward_x
        home_dx = agent.home_x - agent.x
        home_dy = agent.home_y - agent.y
        stats = np.asarray(
            (
                min(len(agent.trail_cells) / 32.0, 1.0),
                min(agent.outside_steps / 32.0, 1.0),
                np.clip(
                    (home_dx * right_x + home_dy * right_y)
                    / max(centre_x, 1),
                    -1,
                    1,
                ),
                np.clip(
                    (home_dx * forward_x + home_dy * forward_y)
                    / max(centre_y, 1),
                    -1,
                    1,
                ),
                min(agent.area / (128 * 128), 1.0),
            ),
            dtype=np.float32,
        )
        return {"grid": camera, "stats": stats}

    def step(self, actions: dict[int, int] | list[int] | np.ndarray) -> None:
        if not isinstance(actions, dict):
            actions = {agent.id: int(action) for agent, action in zip(self.agents, actions)}
        self.tick += 1

        for agent in self.agents:
            if not agent.alive:
                agent.respawn_ticks -= 1
                if agent.respawn_ticks <= 0:
                    self._spawn(agent)

        if self._rust_core is not None:
            native_actions = [-1] * self.agent_count
            for agent_id, action in actions.items():
                if 0 <= agent_id < self.agent_count:
                    native_actions[agent_id] = int(action)
            result = self._rust_core.step(
                self.owner.tobytes(),
                self.trails.tobytes(),
                self._native_states(),
                [agent.trail_cells for agent in self.agents],
                native_actions,
            )
            self._apply_native_result(result)
            return

        for agent in self.agents:
            if not agent.alive or agent.id not in actions:
                continue
            action = int(actions[agent.id])
            if action == TURN_LEFT:
                agent.direction = (agent.direction - 1) % 4
            elif action == TURN_RIGHT:
                agent.direction = (agent.direction + 1) % 4
            elif action != STRAIGHT:
                continue

            dx, dy = DIRECTIONS[agent.direction]
            next_x, next_y = agent.x + int(dx), agent.y + int(dy)
            if not self._inside(next_x, next_y):
                self._kill(agent)
                continue

            code = agent.id + 1
            trail_code = int(self.trails[next_y, next_x])
            if trail_code == code:
                self._kill(agent)
                continue
            if trail_code and trail_code != code:
                victim = self.agents[trail_code - 1]
                self._kill(victim)
                agent.kills += 1

            agent.x, agent.y = next_x, next_y
            if self.owner[next_y, next_x] == code:
                if agent.trail_cells:
                    self._capture(agent)
                agent.outside_steps = 0
                agent.home_x, agent.home_y = agent.x, agent.y
            else:
                if not agent.trail_cells:
                    agent.home_x, agent.home_y = agent.x - int(dx), agent.y - int(dy)
                self.trails[next_y, next_x] = code
                agent.trail_cells.append((next_x, next_y))
                agent.outside_steps += 1

    def _kill(self, agent: Agent) -> None:
        if self._rust_core is not None:
            result = self._rust_core.kill(
                self.owner.tobytes(),
                self.trails.tobytes(),
                self._native_states(),
                [current.trail_cells for current in self.agents],
                agent.id,
            )
            self._apply_native_result(result)
            return

        if not agent.alive:
            return
        code = agent.id + 1
        self.owner[self.owner == code] = 0
        self.trails[self.trails == code] = 0
        agent.alive = False
        agent.area = 0
        agent.deaths += 1
        agent.trail_cells = []
        agent.outside_steps = 0
        agent.respawn_ticks = 36

    def _capture(self, agent: Agent) -> None:
        if self._rust_core is not None:
            result = self._rust_core.capture(
                self.owner.tobytes(),
                self.trails.tobytes(),
                self._native_states(),
                [current.trail_cells for current in self.agents],
                agent.id,
            )
            self._apply_native_result(result)
            return

        code = agent.id + 1
        trail = agent.trail_cells
        before = int(np.count_nonzero(self.owner == code))

        for x, y in trail:
            self.owner[y, x] = code
            self.trails[y, x] = 0

        # Flood from the real map boundary. A cropped flood fill can mistake its
        # artificial crop edge for a closed wall when older territory crosses it,
        # producing implausibly large or flickering captures.
        reachable = self._reachable
        reachable.fill(False)
        stack = (
            [(x, 0) for x in range(self.cols)]
            + [(x, self.rows - 1) for x in range(self.cols)]
            + [(0, y) for y in range(1, self.rows - 1)]
            + [(self.cols - 1, y) for y in range(1, self.rows - 1)]
        )
        while stack:
            x, y = stack.pop()
            if reachable[y, x] or self.owner[y, x] == code:
                continue

            left = x
            while (
                left > 0
                and not reachable[y, left - 1]
                and self.owner[y, left - 1] != code
            ):
                left -= 1
            right = x
            while (
                right + 1 < self.cols
                and not reachable[y, right + 1]
                and self.owner[y, right + 1] != code
            ):
                right += 1
            reachable[y, left : right + 1] = True

            for adjacent_y in (y - 1, y + 1):
                if not 0 <= adjacent_y < self.rows:
                    continue
                scan_x = left
                while scan_x <= right:
                    while (
                        scan_x <= right
                        and (
                            reachable[adjacent_y, scan_x]
                            or self.owner[adjacent_y, scan_x] == code
                        )
                    ):
                        scan_x += 1
                    if scan_x <= right:
                        stack.append((scan_x, adjacent_y))
                        while (
                            scan_x <= right
                            and not reachable[adjacent_y, scan_x]
                            and self.owner[adjacent_y, scan_x] != code
                        ):
                            scan_x += 1

        enclosed = (self.owner != code) & ~reachable
        self.owner[enclosed] = code
        # Enemy trails remain vulnerable even when the ground underneath changes
        # owner. Only the reconnecting agent's own trail is consumed above.
        after = int(np.count_nonzero(self.owner == code))
        if after > before:
            agent.captures += 1
        agent.trail_cells = []
        self._recount_areas()

    def _recount_areas(self) -> None:
        counts = np.bincount(self.owner.ravel(), minlength=self.agent_count + 1)
        for agent in self.agents:
            agent.area = int(counts[agent.id + 1]) if agent.alive else 0

    def _native_states(self) -> list[list[int]]:
        return [
            [
                agent.x,
                agent.y,
                agent.direction,
                agent.home_x,
                agent.home_y,
                agent.area,
                agent.captures,
                agent.kills,
                agent.deaths,
                agent.outside_steps,
                int(agent.alive),
                agent.respawn_ticks,
            ]
            for agent in self.agents
        ]

    def _apply_native_result(
        self,
        result: tuple[bytes, bytes, list[list[int]], list[list[tuple[int, int]]]],
    ) -> None:
        owner_bytes, trail_bytes, states, agent_trails = result
        self.owner[:] = np.frombuffer(owner_bytes, dtype=np.uint16).reshape(
            self.rows, self.cols
        )
        self.trails[:] = np.frombuffer(trail_bytes, dtype=np.uint16).reshape(
            self.rows, self.cols
        )
        for agent, state, trail in zip(self.agents, states, agent_trails):
            (
                agent.x,
                agent.y,
                agent.direction,
                agent.home_x,
                agent.home_y,
                agent.area,
                agent.captures,
                agent.kills,
                agent.deaths,
                agent.outside_steps,
                alive,
                agent.respawn_ticks,
            ) = state
            agent.alive = bool(alive)
            agent.trail_cells = trail

    def public_agents(self) -> list[dict[str, Any]]:
        return [
            {
                "id": agent.id,
                "name": agent.name,
                "color": agent.color,
                "x": agent.x,
                "y": agent.y,
                "direction": agent.direction,
                "alive": agent.alive,
                "area": agent.area,
                "captures": agent.captures,
                "kills": agent.kills,
                "deaths": agent.deaths,
                "trailLength": len(agent.trail_cells),
                "respawnTicks": max(agent.respawn_ticks, 0),
            }
            for agent in self.agents
        ]

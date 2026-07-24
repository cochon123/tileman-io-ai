from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Any

import gymnasium as gym
import numpy as np
from gymnasium import spaces

EMPTY = np.uint8(0)
OWNED = np.uint8(1)
TRAIL = np.uint8(2)

# Clockwise: up, right, down, left. Actions are straight, left, right.
DIRECTIONS = np.asarray(((0, -1), (1, 0), (0, 1), (-1, 0)), dtype=np.int32)
STRAIGHT, TURN_LEFT, TURN_RIGHT = 0, 1, 2


@dataclass(frozen=True)
class RewardConfig:
    capture_scale: float = 0.01
    step_cost: float = 0.0001
    outside_cost: float = 0.002
    safe_trail_length: int = 12
    excess_trail_cost: float = 0.001
    death_penalty: float = 1.0


class TilemanTrainingEnv(gym.Env):
    """Large headless world observed through a small player-centred camera."""

    metadata = {"render_modes": ["rgb_array", "ansi"], "render_fps": 12}
    backend = "python"

    def __init__(
        self,
        world_shape: tuple[int, int] = (128, 128),
        viewport_shape: tuple[int, int] = (25, 43),
        spawn_size: int = 5,
        max_episode_steps: int = 1_500,
        reward_config: RewardConfig | None = None,
        render_mode: str | None = None,
    ) -> None:
        super().__init__()
        self.rows, self.cols = world_shape
        self.view_rows, self.view_cols = viewport_shape
        self.spawn_size = spawn_size
        self.max_episode_steps = max_episode_steps
        self.rewards = reward_config or RewardConfig()
        self.render_mode = render_mode

        if min(self.rows, self.cols) < spawn_size + 4:
            raise ValueError("world_shape is too small for the spawn territory")
        if self.view_rows % 2 == 0 or self.view_cols % 2 == 0:
            raise ValueError("viewport dimensions must be odd so the player has a centre cell")
        if render_mode not in (None, *self.metadata["render_modes"]):
            raise ValueError(f"unsupported render mode: {render_mode}")

        self.action_space = spaces.Discrete(3)
        self.observation_space = spaces.Dict(
            {
                "grid": spaces.Box(
                    low=0,
                    high=255,
                    shape=(4, self.view_rows, self.view_cols),
                    dtype=np.uint8,
                ),
                # trail length, outside duration, home-right, home-forward, coverage
                "stats": spaces.Box(low=-1.0, high=1.0, shape=(5,), dtype=np.float32),
            }
        )

        view_y, view_x = np.indices((self.view_rows, self.view_cols), dtype=np.int32)
        forward = self.view_rows // 2 - view_y
        right = view_x - self.view_cols // 2
        self._camera_offsets = np.empty(
            (4, 2, self.view_rows, self.view_cols), dtype=np.int32
        )
        for direction, (forward_x, forward_y) in enumerate(DIRECTIONS):
            right_x, right_y = -forward_y, forward_x
            self._camera_offsets[direction, 0] = forward * forward_x + right * right_x
            self._camera_offsets[direction, 1] = forward * forward_y + right * right_y

        self.grid = np.zeros((self.rows, self.cols), dtype=np.uint8)
        self.player = np.zeros(2, dtype=np.int32)  # x, y
        self.direction = 1
        self.trail: list[tuple[int, int]] = []
        self.home = np.zeros(2, dtype=np.int32)
        self.area = 0
        self.steps = 0
        self.captures = 0
        self.outside_steps = 0
        self.episode_reward = 0.0
        self.death_reason = ""

    def reset(
        self,
        *,
        seed: int | None = None,
        options: dict[str, Any] | None = None,
    ) -> tuple[dict[str, np.ndarray], dict[str, Any]]:
        super().reset(seed=seed)
        options = options or {}
        self.grid.fill(EMPTY)

        radius = self.spawn_size // 2
        margin = radius + 2
        if "spawn" in options:
            cx, cy = map(int, options["spawn"])
        else:
            cx = int(self.np_random.integers(margin, self.cols - margin))
            cy = int(self.np_random.integers(margin, self.rows - margin))
        if not (margin <= cx < self.cols - margin and margin <= cy < self.rows - margin):
            raise ValueError("spawn must leave room for the initial territory")

        self.grid[cy - radius : cy + radius + 1, cx - radius : cx + radius + 1] = OWNED
        self.player[:] = (cx, cy)
        self.direction = int(options.get("direction", self.np_random.integers(0, 4)))
        self.trail = []
        self.home[:] = self.player
        self.area = self.spawn_size**2
        self.steps = 0
        self.captures = 0
        self.outside_steps = 0
        self.episode_reward = 0.0
        self.death_reason = ""
        return self._observation(), self._info(captured=0)

    def step(
        self, action: int
    ) -> tuple[dict[str, np.ndarray], float, bool, bool, dict[str, Any]]:
        if not self.action_space.contains(action):
            raise ValueError(f"invalid action {action}; expected 0=straight, 1=left, or 2=right")

        if action == TURN_LEFT:
            self.direction = (self.direction - 1) % 4
        elif action == TURN_RIGHT:
            self.direction = (self.direction + 1) % 4

        dx, dy = DIRECTIONS[self.direction]
        nx, ny = int(self.player[0] + dx), int(self.player[1] + dy)
        self.steps += 1

        if not self._inside(nx, ny):
            return self._terminal("map_boundary")
        target = self.grid[ny, nx]
        if target == TRAIL:
            return self._terminal("own_trail")

        self.player[:] = (nx, ny)
        captured = 0
        reward = -self.rewards.step_cost
        if target == EMPTY:
            if not self.trail:
                self.home[:] = (nx - dx, ny - dy)
            self.grid[ny, nx] = TRAIL
            self.trail.append((nx, ny))
            self.outside_steps += 1
            reward -= self.rewards.outside_cost
            reward -= self.rewards.excess_trail_cost * max(
                0, len(self.trail) - self.rewards.safe_trail_length
            )
        elif target == OWNED and self.trail:
            captured = self._capture_enclosed_area()
            self.captures += 1
            self.outside_steps = 0
            self.home[:] = self.player
            reward += captured * self.rewards.capture_scale

        truncated = self.steps >= self.max_episode_steps
        self.episode_reward += reward
        info = self._info(captured=captured)
        if truncated:
            info["episode_end"] = "time_limit"
        return self._observation(), float(reward), False, truncated, info

    def _terminal(
        self, reason: str
    ) -> tuple[dict[str, np.ndarray], float, bool, bool, dict[str, Any]]:
        reward = -self.rewards.death_penalty
        self.death_reason = reason
        self.episode_reward += reward
        info = self._info(captured=0)
        info["episode_end"] = reason
        return self._observation(), reward, True, False, info

    def _inside(self, x: int, y: int) -> bool:
        return 0 <= x < self.cols and 0 <= y < self.rows

    def _capture_enclosed_area(self) -> int:
        trail_count = len(self.trail)
        for x, y in self.trail:
            self.grid[y, x] = OWNED

        reachable = np.zeros_like(self.grid, dtype=np.bool_)
        queue: deque[tuple[int, int]] = deque()

        def enqueue(x: int, y: int) -> None:
            if self._inside(x, y) and not reachable[y, x] and self.grid[y, x] == EMPTY:
                reachable[y, x] = True
                queue.append((x, y))

        for x in range(self.cols):
            enqueue(x, 0)
            enqueue(x, self.rows - 1)
        for y in range(1, self.rows - 1):
            enqueue(0, y)
            enqueue(self.cols - 1, y)

        while queue:
            x, y = queue.popleft()
            enqueue(x + 1, y)
            enqueue(x - 1, y)
            enqueue(x, y + 1)
            enqueue(x, y - 1)

        enclosed = (self.grid == EMPTY) & ~reachable
        enclosed_count = int(enclosed.sum())
        self.grid[enclosed] = OWNED
        captured = trail_count + enclosed_count
        self.area += captured
        self.trail = []
        return captured

    def _observation(self) -> dict[str, np.ndarray]:
        camera = np.zeros((4, self.view_rows, self.view_cols), dtype=np.uint8)
        centre_y = self.view_rows // 2
        centre_x = self.view_cols // 2
        forward_x, forward_y = DIRECTIONS[self.direction]
        right_x, right_y = -forward_y, forward_x
        offsets = self._camera_offsets[self.direction]
        world_x = self.player[0] + offsets[0]
        world_y = self.player[1] + offsets[1]
        visible = (
            (world_x >= 0)
            & (world_x < self.cols)
            & (world_y >= 0)
            & (world_y < self.rows)
        )
        values = np.zeros((self.view_rows, self.view_cols), dtype=np.uint8)
        values[visible] = self.grid[world_y[visible], world_x[visible]]
        camera[0, values == OWNED] = 255
        camera[1, values == TRAIL] = 255
        camera[3, ~visible] = 255
        camera[2, centre_y, centre_x] = 255

        home_delta = self.home - self.player
        home_right = float(home_delta[0] * right_x + home_delta[1] * right_y)
        home_forward = float(home_delta[0] * forward_x + home_delta[1] * forward_y)
        stats = np.asarray(
            (
                min(len(self.trail) / 32.0, 1.0),
                min(self.outside_steps / 32.0, 1.0),
                np.clip(home_right / max(centre_x, 1), -1.0, 1.0),
                np.clip(home_forward / max(centre_y, 1), -1.0, 1.0),
                min(self.area / (self.rows * self.cols), 1.0),
            ),
            dtype=np.float32,
        )
        return {"grid": camera, "stats": stats}

    def _info(self, captured: int) -> dict[str, Any]:
        return {
            "area": self.area,
            "coverage": self.area / (self.rows * self.cols),
            "captured": captured,
            "captures": self.captures,
            "steps": self.steps,
            "trail_length": len(self.trail),
            "outside_steps": self.outside_steps,
            "episode_reward": self.episode_reward,
        }

    def render(self) -> np.ndarray | str | None:
        observation = self._observation()["grid"]
        if self.render_mode == "ansi":
            chars = np.full((self.view_rows, self.view_cols), ".", dtype="<U1")
            chars[observation[0] > 0] = "#"
            chars[observation[1] > 0] = "+"
            chars[observation[3] > 0] = "X"
            chars[self.view_rows // 2, self.view_cols // 2] = "@"
            return "\n".join("".join(row) for row in chars)
        if self.render_mode == "rgb_array":
            rgb = np.full((self.view_rows, self.view_cols, 3), (38, 43, 49), dtype=np.uint8)
            rgb[observation[0] > 0] = (20, 185, 162)
            rgb[observation[1] > 0] = (240, 35, 186)
            rgb[observation[3] > 0] = (5, 7, 10)
            rgb[self.view_rows // 2, self.view_cols // 2] = (210, 255, 248)
            return rgb
        return None


# Keep the reference implementation importable for compatibility tests and
# machines without a Rust build, while preferring the native core automatically.
PythonTilemanTrainingEnv = TilemanTrainingEnv
try:
    from .rust_env import RustTilemanTrainingEnv
except ImportError:
    pass
else:
    TilemanTrainingEnv = RustTilemanTrainingEnv

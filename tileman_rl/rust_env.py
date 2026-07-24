from __future__ import annotations

from typing import Any

import gymnasium as gym
import numpy as np
from gymnasium import spaces

from ._rust_core import TilemanCore
from .env import DIRECTIONS, RewardConfig


class RustTilemanTrainingEnv(gym.Env):
    """Gymnasium adapter for the native Rust single-player simulator."""

    metadata = {"render_modes": ["rgb_array", "ansi"], "render_fps": 12}
    backend = "rust"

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
                "stats": spaces.Box(low=-1.0, high=1.0, shape=(5,), dtype=np.float32),
            }
        )
        self._core = TilemanCore(
            self.rows,
            self.cols,
            self.view_rows,
            self.view_cols,
            self.max_episode_steps,
            self.rewards.step_cost,
            self.rewards.outside_cost,
            self.rewards.safe_trail_length,
            self.rewards.excess_trail_cost,
            self.rewards.capture_scale,
            self.rewards.death_penalty,
        )

    @staticmethod
    def _decode_observation(grid: bytes, stats: bytes) -> dict[str, np.ndarray]:
        camera = np.frombuffer(grid, dtype=np.uint8)
        # Shape is supplied by the caller because viewport dimensions are configurable.
        return {"grid": camera, "stats": np.frombuffer(stats, dtype=np.float32)}

    def _observation_from_native(
        self, native: tuple[bytes, list[float]]
    ) -> dict[str, np.ndarray]:
        observation = self._decode_observation(*native)
        observation["grid"] = observation["grid"].reshape(
            4, self.view_rows, self.view_cols
        )
        return observation

    def reset(
        self,
        *,
        seed: int | None = None,
        options: dict[str, Any] | None = None,
    ) -> tuple[dict[str, np.ndarray], dict[str, Any]]:
        super().reset(seed=seed)
        options = options or {}
        radius = self.spawn_size // 2
        margin = radius + 2
        if "spawn" in options:
            cx, cy = map(int, options["spawn"])
        else:
            cx = int(self.np_random.integers(margin, self.cols - margin))
            cy = int(self.np_random.integers(margin, self.rows - margin))
        if not (margin <= cx < self.cols - margin and margin <= cy < self.rows - margin):
            raise ValueError("spawn must leave room for the initial territory")
        direction = int(options.get("direction", self.np_random.integers(0, 4)))
        observation = self._observation_from_native(
            self._core.reset(cx, cy, direction, self.spawn_size)
        )
        return observation, self._info(captured=0, state=self._core.state())

    def step(
        self, action: int
    ) -> tuple[dict[str, np.ndarray], float, bool, bool, dict[str, Any]]:
        action = int(action)
        if not 0 <= action <= 2:
            raise ValueError(
                f"invalid action {action}; expected 0=straight, 1=left, or 2=right"
            )
        (
            grid,
            stats,
            reward,
            terminated,
            truncated,
            captured,
            end_reason,
            state,
        ) = self._core.step(action)
        observation = self._observation_from_native((grid, stats))
        info = self._info(captured=int(captured), state=state)
        if end_reason:
            info["episode_end"] = end_reason
        return observation, float(reward), bool(terminated), bool(truncated), info

    def _inside(self, x: int, y: int) -> bool:
        return 0 <= x < self.cols and 0 <= y < self.rows

    @property
    def grid(self) -> np.ndarray:
        return np.frombuffer(self._core.grid_bytes(), dtype=np.uint8).reshape(
            self.rows, self.cols
        )

    @property
    def player(self) -> np.ndarray:
        return np.asarray(self._core.player, dtype=np.int32)

    @property
    def direction(self) -> int:
        return int(self._core.direction)

    @property
    def trail(self) -> list[tuple[int, int]]:
        return self._core.trail

    @property
    def home(self) -> np.ndarray:
        return np.asarray(self._core.home, dtype=np.int32)

    @property
    def area(self) -> int:
        return int(self._core.area)

    @property
    def steps(self) -> int:
        return int(self._core.steps)

    @property
    def captures(self) -> int:
        return int(self._core.captures)

    @property
    def outside_steps(self) -> int:
        return int(self._core.outside_steps)

    @property
    def episode_reward(self) -> float:
        return float(self._core.episode_reward)

    @property
    def death_reason(self) -> str:
        return self._core.death_reason

    def _info(
        self,
        captured: int,
        state: tuple[int, int, int, int, int, float] | None = None,
    ) -> dict[str, Any]:
        if state is None:
            state = self._core.state()
        area, captures, steps, trail_length, outside_steps, episode_reward = state
        return {
            "area": int(area),
            "coverage": int(area) / (self.rows * self.cols),
            "captured": captured,
            "captures": int(captures),
            "steps": int(steps),
            "trail_length": int(trail_length),
            "outside_steps": int(outside_steps),
            "episode_reward": float(episode_reward),
        }

    def render(self) -> np.ndarray | str | None:
        grid, _ = self._core.observation()
        observation = np.frombuffer(grid, dtype=np.uint8).reshape(
            4, self.view_rows, self.view_cols
        )
        if self.render_mode == "ansi":
            chars = np.full((self.view_rows, self.view_cols), ".", dtype="<U1")
            chars[observation[0] > 0] = "#"
            chars[observation[1] > 0] = "+"
            chars[observation[3] > 0] = "X"
            chars[self.view_rows // 2, self.view_cols // 2] = "@"
            return "\n".join("".join(row) for row in chars)
        if self.render_mode == "rgb_array":
            rgb = np.full(
                (self.view_rows, self.view_cols, 3), (38, 43, 49), dtype=np.uint8
            )
            rgb[observation[0] > 0] = (20, 185, 162)
            rgb[observation[1] > 0] = (240, 35, 186)
            rgb[observation[3] > 0] = (5, 7, 10)
            rgb[self.view_rows // 2, self.view_cols // 2] = (210, 255, 248)
            return rgb
        return None

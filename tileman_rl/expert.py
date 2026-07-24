from __future__ import annotations

import numpy as np

from .env import DIRECTIONS, EMPTY, OWNED, TRAIL, STRAIGHT, TURN_LEFT, TURN_RIGHT, TilemanTrainingEnv


class ConservativeRectangleExpert:
    """Plans small safe loops and exposes only the same relative actions as the policy."""

    def __init__(self, seed: int = 0) -> None:
        self.rng = np.random.default_rng(seed)
        self.plan: list[int] = []

    def reset(self) -> None:
        self.plan = []

    def act(self, env: TilemanTrainingEnv) -> int:
        if not self.plan:
            self.plan = self._make_plan(env)
        desired_direction = self.plan.pop(0) if self.plan else env.direction
        turn = (desired_direction - env.direction) % 4
        if turn == 0:
            return STRAIGHT
        if turn == 1:
            return TURN_RIGHT
        if turn == 3:
            return TURN_LEFT
        # A plan should never require reversal; turning is safer than continuing if it does.
        self.plan = []
        return TURN_RIGHT

    def _make_plan(self, env: TilemanTrainingEnv) -> list[int]:
        candidates: list[list[int]] = []
        for outward in range(4):
            if (outward - env.direction) % 4 == 2:
                continue
            for side in ((outward + 1) % 4, (outward - 1) % 4):
                for width in (2, 3, 4):
                    for height in (3, 4, 5):
                        plan = self._rectangle(env, outward, side, width, height)
                        if plan:
                            candidates.append(plan)
        if not candidates:
            return [(env.direction + 1) % 4]
        candidates.sort(key=len)
        shortlist = candidates[: min(6, len(candidates))]
        return list(shortlist[int(self.rng.integers(len(shortlist)))])

    def _rectangle(
        self,
        env: TilemanTrainingEnv,
        outward: int,
        side: int,
        width: int,
        height: int,
    ) -> list[int] | None:
        x, y = map(int, env.player)
        dx, dy = DIRECTIONS[outward]
        distance_to_empty = 0
        probe_x, probe_y = x, y
        while distance_to_empty < 12:
            probe_x += int(dx)
            probe_y += int(dy)
            distance_to_empty += 1
            if not env._inside(probe_x, probe_y):
                return None
            if env.grid[probe_y, probe_x] == EMPTY:
                break
        if env.grid[probe_y, probe_x] != EMPTY:
            return None

        reverse_out = (outward + 2) % 4
        reverse_side = (side + 2) % 4
        segments = (
            (outward, distance_to_empty + width),
            (side, height),
            (reverse_out, distance_to_empty + width),
            (reverse_side, height),
        )
        plan = [direction for direction, count in segments for _ in range(count)]
        planned_trail: set[tuple[int, int]] = set()
        has_exited = False
        previous_direction = env.direction

        for index, direction in enumerate(plan):
            if (direction - previous_direction) % 4 == 2:
                return None
            previous_direction = direction
            step_x, step_y = DIRECTIONS[direction]
            x += int(step_x)
            y += int(step_y)
            if not env._inside(x, y) or env.grid[y, x] == TRAIL:
                return None
            value = env.grid[y, x]
            if value == EMPTY:
                if (x, y) in planned_trail:
                    return None
                planned_trail.add((x, y))
                has_exited = True
            elif has_exited and value == OWNED:
                return plan[: index + 1]
        return None

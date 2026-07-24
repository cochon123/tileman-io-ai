from __future__ import annotations

from dataclasses import dataclass

import gymnasium as gym
import numpy as np
from gymnasium import spaces

from .env import DIRECTIONS, EMPTY, OWNED, STRAIGHT, TRAIL, TURN_LEFT, TURN_RIGHT
from .multiworld import MultiAgentWorld

try:
    from ._rust_core import MultiplayerTrainingCore as _RustMultiplayerTrainingCore
except (ImportError, AttributeError):
    _RustMultiplayerTrainingCore = None


@dataclass
class SharedWorldRectangleBot:
    seed: int
    aggressive: bool = False

    def __post_init__(self) -> None:
        self.rng = np.random.default_rng(self.seed)
        self.plan: list[int] = []

    def reset(self) -> None:
        self.plan = []

    def act(self, world: MultiAgentWorld, agent_id: int) -> int:
        agent = world.agents[agent_id]
        if self.aggressive:
            hunt_direction = self._hunt_enemy_trail(world, agent_id)
            if hunt_direction is not None:
                self.plan = []
                turn = (hunt_direction - agent.direction) % 4
                return STRAIGHT if turn == 0 else TURN_RIGHT if turn == 1 else TURN_LEFT
        if not self.plan:
            self.plan = self._make_plan(world, agent_id)
        desired = self.plan.pop(0) if self.plan else agent.direction
        turn = (desired - agent.direction) % 4
        if turn == 0:
            return STRAIGHT
        if turn == 1:
            return TURN_RIGHT
        if turn == 3:
            return TURN_LEFT
        self.plan = []
        return TURN_RIGHT

    def _hunt_enemy_trail(self, world: MultiAgentWorld, agent_id: int) -> int | None:
        agent = world.agents[agent_id]
        targets = np.argwhere(world.trails == 1)  # learner is always agent zero / code one
        if not len(targets):
            return None
        distances = np.abs(targets[:, 1] - agent.x) + np.abs(targets[:, 0] - agent.y)
        nearest_index = int(np.argmin(distances))
        if distances[nearest_index] > 20:
            return None
        target_y, target_x = map(int, targets[nearest_index])
        candidates = []
        for direction, (dx, dy) in enumerate(DIRECTIONS):
            if (direction - agent.direction) % 4 == 2:
                continue
            next_x, next_y = agent.x + int(dx), agent.y + int(dy)
            if not world._inside(next_x, next_y) or world.trails[next_y, next_x] == agent_id + 1:
                continue
            distance = abs(target_x - next_x) + abs(target_y - next_y)
            candidates.append((distance, direction))
        return min(candidates)[1] if candidates else None

    def _make_plan(self, world: MultiAgentWorld, agent_id: int) -> list[int]:
        agent = world.agents[agent_id]
        candidates: list[list[int]] = []
        for outward in range(4):
            if (outward - agent.direction) % 4 == 2:
                continue
            for side in ((outward + 1) % 4, (outward - 1) % 4):
                for width in (2, 3, 4, 5):
                    for height in (3, 4, 5, 6):
                        plan = self._rectangle(world, agent_id, outward, side, width, height)
                        if plan:
                            candidates.append(plan)
        if not candidates:
            return [(agent.direction + int(self.rng.choice((-1, 1)))) % 4]
        candidates.sort(key=len)
        shortlist = candidates[: min(10, len(candidates))]
        return list(shortlist[int(self.rng.integers(len(shortlist)))])

    def _rectangle(
        self,
        world: MultiAgentWorld,
        agent_id: int,
        outward: int,
        side: int,
        width: int,
        height: int,
    ) -> list[int] | None:
        agent = world.agents[agent_id]
        code = agent_id + 1
        x, y = agent.x, agent.y
        dx, dy = DIRECTIONS[outward]
        distance_to_outside = 0
        probe_x, probe_y = x, y
        while distance_to_outside < 12:
            probe_x += int(dx)
            probe_y += int(dy)
            distance_to_outside += 1
            if not world._inside(probe_x, probe_y):
                return None
            if world.owner[probe_y, probe_x] != code:
                break
        if world.owner[probe_y, probe_x] == code:
            return None

        segments = (
            (outward, distance_to_outside + width),
            (side, height),
            ((outward + 2) % 4, distance_to_outside + width),
            ((side + 2) % 4, height),
        )
        plan = [direction for direction, count in segments for _ in range(count)]
        planned_trail: set[tuple[int, int]] = set()
        has_exited = False
        previous = agent.direction
        for index, direction in enumerate(plan):
            if (direction - previous) % 4 == 2:
                return None
            previous = direction
            step_x, step_y = DIRECTIONS[direction]
            x += int(step_x)
            y += int(step_y)
            if not world._inside(x, y) or world.trails[y, x] == code:
                return None
            is_owned = world.owner[y, x] == code
            if not is_owned:
                if (x, y) in planned_trail:
                    return None
                planned_trail.add((x, y))
                has_exited = True
            elif has_exited:
                return plan[: index + 1]
        return None


class MultiplayerTilemanEnv(gym.Env):
    """One learning policy competing with scripted territory-building opponents."""

    metadata = {"render_modes": []}

    def __init__(
        self,
        world_size: int = 80,
        opponents: int = 3,
        max_episode_steps: int = 1_000,
        kill_bonus: float = 0.2,
        solo_probability: float = 0.25,
        combat_scenario_probability: float = 0.0,
        aggressive_opponents: bool = False,
        seed: int = 0,
        backend: str | None = None,
    ) -> None:
        super().__init__()
        self.world_size = world_size
        self.opponents = opponents
        self.max_episode_steps = max_episode_steps
        self.kill_bonus = kill_bonus
        self.solo_probability = solo_probability
        self.combat_scenario_probability = combat_scenario_probability
        self.aggressive_opponents = aggressive_opponents
        if backend not in (None, "python", "rust"):
            raise ValueError("backend must be 'python', 'rust', or None")
        if backend == "rust" and _RustMultiplayerTrainingCore is None:
            raise RuntimeError("Rust multiplayer training core is not installed")
        self._native_core = (
            _RustMultiplayerTrainingCore(
                world_size,
                opponents,
                max_episode_steps,
                kill_bonus,
                aggressive_opponents,
            )
            if backend != "python" and _RustMultiplayerTrainingCore is not None
            else None
        )
        self.backend = "rust" if self._native_core is not None else "python"
        self.base_seed = seed
        self.episode_index = 0
        self.world: MultiAgentWorld | None = None
        self.bots: dict[int, SharedWorldRectangleBot] = {}
        self.steps = 0
        self.peak_area = 0
        self.solo_episode = False
        self.scenario_victim_id: int | None = None
        self.action_space = spaces.Discrete(3)
        self.observation_space = spaces.Dict(
            {
                "grid": spaces.Box(0, 255, shape=(7, 25, 43), dtype=np.uint8),
                "stats": spaces.Box(-1.0, 1.0, shape=(5,), dtype=np.float32),
            }
        )

    def reset(self, *, seed: int | None = None, options: dict | None = None):
        super().reset(seed=seed)
        current_seed = int(seed if seed is not None else self.base_seed + self.episode_index)
        self.episode_index += 1
        self.solo_episode = bool(self.np_random.random() < self.solo_probability)
        combat_scenario = bool(
            not self.solo_episode
            and self.opponents
            and self.np_random.random() < self.combat_scenario_probability
        )
        if self._native_core is not None:
            grid_bytes, stats_bytes, native_info = self._native_core.reset(
                current_seed,
                self.solo_episode,
                combat_scenario,
            )
            self.world = None
            self.bots = {}
            self.steps = 0
            self.scenario_victim_id = self._native_core.scenario_victim_id
            info = self._native_info(native_info)
            self.peak_area = info["peak_area"]
            return self._native_observation(grid_bytes, stats_bytes), info

        self.world = MultiAgentWorld(
            cols=self.world_size,
            rows=self.world_size,
            agent_count=self.opponents + 1,
            seed=current_seed,
            backend="python",
        )
        self.bots = {
            agent_id: SharedWorldRectangleBot(
                current_seed * 101 + agent_id,
                aggressive=self.aggressive_opponents and agent_id % 2 == 1,
            )
            for agent_id in range(1, self.opponents + 1)
        }
        self.steps = 0
        self.peak_area = self.world.agents[0].area
        self.scenario_victim_id = None
        if self.solo_episode:
            for agent in self.world.agents[1:]:
                self.world._kill(agent)
                agent.respawn_ticks = self.max_episode_steps + 10
        elif combat_scenario:
            self._inject_vulnerable_trail()
        return self.world.observation_for(0), self._info(rank=self.opponents + 1)

    def _inject_vulnerable_trail(self) -> None:
        assert self.world is not None
        learner = self.world.agents[0]
        victim = self.world.agents[1]
        victim_code = victim.id + 1
        forward_x, forward_y = DIRECTIONS[learner.direction]
        right_x, right_y = -forward_y, forward_x
        injected: list[tuple[int, int]] = []
        for lateral in range(-3, 4):
            x = learner.x + int(forward_x) * 5 + int(right_x) * lateral
            y = learner.y + int(forward_y) * 5 + int(right_y) * lateral
            if self.world._inside(x, y) and self.world.owner[y, x] == 0:
                self.world.trails[y, x] = victim_code
                injected.append((x, y))
        if injected:
            victim.trail_cells.extend(injected)
            self.scenario_victim_id = victim.id

    def step(self, action: int):
        if not self.action_space.contains(action):
            raise ValueError(f"invalid action: {action}")
        if self._native_core is not None:
            (
                grid_bytes,
                stats_bytes,
                reward,
                terminated,
                truncated,
                native_info,
            ) = self._native_core.step(int(action))
            self.steps += 1
            self.scenario_victim_id = self._native_core.scenario_victim_id
            info = self._native_info(native_info)
            self.peak_area = info["peak_area"]
            return (
                self._native_observation(grid_bytes, stats_bytes),
                float(reward),
                bool(terminated),
                bool(truncated),
                info,
            )

        assert self.world is not None
        learner = self.world.agents[0]
        previous_area = learner.area
        previous_kills = learner.kills
        actions = {0: int(action)}
        if not self.solo_episode:
            for agent_id, bot in self.bots.items():
                if agent_id == self.scenario_victim_id:
                    continue
                if self.world.agents[agent_id].alive:
                    actions[agent_id] = bot.act(self.world, agent_id)
                else:
                    bot.reset()
        self.world.step(actions)
        if self.scenario_victim_id is not None and not self.world.agents[self.scenario_victim_id].alive:
            self.scenario_victim_id = None
        self.steps += 1

        return self._complete_transition(previous_area, previous_kills)

    def _complete_transition(self, previous_area: int, previous_kills: int):
        assert self.world is not None

        learner = self.world.agents[0]
        self.peak_area = max(self.peak_area, previous_area, learner.area)
        area_delta = learner.area - previous_area
        new_kills = learner.kills - previous_kills
        reward = float(np.clip(area_delta / 100.0, -2.0, 5.0))
        reward += new_kills * self.kill_bonus
        if learner.alive:
            reward += 0.005 * (learner.area / (self.world_size**2))
            if learner.trail_cells:
                reward -= 0.001
                reward -= 0.0005 * max(0, len(learner.trail_cells) - 16)

        terminated = not learner.alive
        truncated = self.steps >= self.max_episode_steps
        alive_areas = sorted((agent.area for agent in self.world.agents), reverse=True)
        rank = alive_areas.index(learner.area) + 1
        if terminated:
            reward -= 1.0
        elif truncated and not self.solo_episode:
            reward += 1.0 - ((rank - 1) / max(self.opponents, 1))
        info = self._info(rank)
        return self.world.observation_for(0), reward, terminated, truncated, info

    def _info(self, rank: int) -> dict:
        assert self.world is not None
        learner = self.world.agents[0]
        return {
            "area": learner.area,
            "peak_area": self.peak_area,
            "kills": learner.kills,
            "deaths": learner.deaths,
            "captures": learner.captures,
            "rank": rank,
            "trail_length": len(learner.trail_cells),
            "solo": self.solo_episode,
        }

    @staticmethod
    def _native_observation(grid_bytes: bytes, stats_bytes: bytes) -> dict[str, np.ndarray]:
        return {
            "grid": np.frombuffer(grid_bytes, dtype=np.uint8).reshape(7, 25, 43),
            "stats": np.frombuffer(stats_bytes, dtype=np.float32),
        }

    @staticmethod
    def _native_info(state: list[int]) -> dict:
        area, peak_area, kills, deaths, captures, rank, trail_length, solo = state
        return {
            "area": area,
            "peak_area": peak_area,
            "kills": kills,
            "deaths": deaths,
            "captures": captures,
            "rank": rank,
            "trail_length": trail_length,
            "solo": bool(solo),
        }

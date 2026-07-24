from __future__ import annotations

from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import PPO

from .multiplayer_env import MultiplayerTilemanEnv


class PolicyLeagueTilemanEnv(MultiplayerTilemanEnv):
    """A learner competing directly against frozen PPO policy snapshots."""

    def __init__(
        self,
        opponent_model_paths: tuple[str, ...],
        world_size: int = 96,
        opponents: int = 6,
        max_episode_steps: int = 1_500,
        kill_bonus: float = 0.35,
        seed: int = 0,
    ) -> None:
        if not opponent_model_paths:
            raise ValueError("at least one opponent model is required")
        torch.set_num_threads(1)
        self.opponent_model_paths = tuple(Path(path) for path in opponent_model_paths)
        self.opponent_models = [PPO.load(path, device="cpu") for path in self.opponent_model_paths]
        self.opponent_enemy_channels = [
            model.observation_space["grid"].shape[0] == 7
            for model in self.opponent_models
        ]
        self.policy_by_agent: dict[int, int] = {}
        super().__init__(
            world_size=world_size,
            opponents=opponents,
            max_episode_steps=max_episode_steps,
            kill_bonus=kill_bonus,
            solo_probability=0.0,
            combat_scenario_probability=0.0,
            aggressive_opponents=False,
            seed=seed,
            backend="python",
        )

    def reset(self, *, seed: int | None = None, options: dict | None = None):
        observation, info = super().reset(seed=seed, options=options)
        # Rotate assignments every episode so no opponent ID permanently belongs
        # to one snapshot when a small league of models is supplied.
        offset = self.episode_index % len(self.opponent_models)
        self.policy_by_agent = {
            agent_id: (agent_id - 1 + offset) % len(self.opponent_models)
            for agent_id in range(1, self.opponents + 1)
        }
        return observation, info

    def step(self, action: int):
        if not self.action_space.contains(action):
            raise ValueError(f"invalid action: {action}")
        assert self.world is not None
        learner = self.world.agents[0]
        previous_area = learner.area
        previous_kills = learner.kills
        previous_deaths = learner.deaths
        was_alive = learner.alive
        actions = {0: int(action)}

        observation_cache: dict[bool, tuple[dict, list[int]]] = {}
        for policy_index, model in enumerate(self.opponent_models):
            include_enemies = self.opponent_enemy_channels[policy_index]
            if include_enemies not in observation_cache:
                observation_cache[include_enemies] = self.world.observations(
                    include_enemies=include_enemies
                )
            observations, alive_ids = observation_cache[include_enemies]
            indices = [
                index
                for index, agent_id in enumerate(alive_ids)
                if agent_id != 0 and self.policy_by_agent[agent_id] == policy_index
            ]
            if not indices:
                continue
            policy_observation = {
                key: values[indices] for key, values in observations.items()
            }
            predicted, _ = model.predict(policy_observation, deterministic=True)
            actions.update(
                (alive_ids[index], int(predicted_action))
                for index, predicted_action in zip(indices, predicted)
            )

        self.world.step(actions)
        self.steps += 1
        return self._complete_transition(
            previous_area, previous_kills, previous_deaths, was_alive
        )

    @staticmethod
    def competitive_area_reward(area_delta: int) -> float:
        return float(np.clip(area_delta / 100.0, -10.0, 30.0))

    def _complete_transition(
        self,
        previous_area: int,
        previous_kills: int,
        previous_deaths: int,
        was_alive: bool,
    ):
        """Competition reward that distinguishes large, leaderboard-sized loops."""
        assert self.world is not None
        learner = self.world.agents[0]
        self.peak_area = max(self.peak_area, previous_area, learner.area)
        # Respawning grants 25 seed tiles but is not a strategic capture.
        area_delta = learner.area - previous_area if was_alive else 0
        new_kills = learner.kills - previous_kills
        new_deaths = learner.deaths - previous_deaths

        # Linear scaling makes one 2,000-tile capture worth exactly four 500-tile
        # captures. Only extreme values are bounded for optimizer stability.
        reward = self.competitive_area_reward(area_delta)
        reward += 0.5 * new_kills
        if learner.alive:
            enemy_areas = [agent.area for agent in self.world.agents[1:]]
            mean_enemy_area = float(np.mean(enemy_areas)) if enemy_areas else 0.0
            reward += 0.001
            reward += 0.02 * learner.area / (self.world_size**2)
            reward += 0.002 * np.tanh((learner.area - mean_enemy_area) / 500.0)
            if learner.trail_cells:
                reward -= 0.0002
                reward -= 0.00005 * max(0, len(learner.trail_cells) - 40)

        # A spectator match continues through deaths and respawns. Ending the RL
        # episode on death taught excessive caution and did not match deployment.
        terminated = False
        truncated = self.steps >= self.max_episode_steps
        areas = sorted((agent.area for agent in self.world.agents), reverse=True)
        rank = areas.index(learner.area) + 1
        reward -= 2.0 * new_deaths
        if truncated:
            reward += 2.0 * (1.0 - (rank - 1) / max(self.opponents, 1))
        return self.world.observation_for(0), reward, terminated, truncated, self._info(rank)

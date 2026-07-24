import unittest
import warnings

import numpy as np
from stable_baselines3.common.env_checker import check_env

from tileman_rl.multiplayer_env import MultiplayerTilemanEnv


class MultiplayerTilemanEnvTests(unittest.TestCase):
    def test_contract_and_enemy_channels(self):
        env = MultiplayerTilemanEnv(world_size=64, opponents=3, solo_probability=0, seed=3)
        observation, _ = env.reset(seed=3)
        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", message="The minimal resolution for an image.*")
            check_env(env, warn=True)
        self.assertEqual(env.backend, "rust")
        self.assertEqual(observation["grid"].shape, (7, 25, 43))
        self.assertEqual(observation["grid"].dtype, np.uint8)

    def test_episode_advances_with_scripted_opponents(self):
        env = MultiplayerTilemanEnv(world_size=64, opponents=3, max_episode_steps=100, seed=8)
        env.reset(seed=8)
        for _ in range(20):
            _, reward, terminated, truncated, info = env.step(env.action_space.sample())
            if terminated or truncated:
                break
        self.assertTrue(np.isfinite(reward))
        self.assertIn("rank", info)
        self.assertGreater(env.steps, 0)

    def test_combat_curriculum_places_visible_enemy_trail(self):
        env = MultiplayerTilemanEnv(
            world_size=64,
            opponents=3,
            solo_probability=0,
            combat_scenario_probability=1,
            seed=12,
        )
        observation, _ = env.reset(seed=12)
        self.assertIsNotNone(env.scenario_victim_id)
        self.assertGreater(np.count_nonzero(observation["grid"][5]), 0)

    def test_aggressive_opponent_selects_a_hunting_action(self):
        env = MultiplayerTilemanEnv(
            world_size=64,
            opponents=3,
            solo_probability=0,
            aggressive_opponents=True,
            seed=15,
            backend="python",
        )
        env.reset(seed=15)
        learner = env.world.agents[0]
        hunter = env.world.agents[1]
        env.world.trails.fill(0)
        env.world.trails[hunter.y, min(hunter.x + 3, env.world.cols - 1)] = 1
        action = env.bots[1].act(env.world, 1)
        self.assertIn(action, (0, 1, 2))


if __name__ == "__main__":
    unittest.main()

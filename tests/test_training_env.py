import unittest
import warnings

import numpy as np
from stable_baselines3.common.env_checker import check_env

from tileman_rl.env import RewardConfig, TilemanTrainingEnv
from tileman_rl.expert import ConservativeRectangleExpert


class TilemanTrainingEnvTests(unittest.TestCase):
    def make_env(self, **kwargs):
        env = TilemanTrainingEnv(
            world_shape=(40, 40), viewport_shape=(25, 31), spawn_size=3, **kwargs
        )
        env.reset(seed=1, options={"spawn": (20, 20), "direction": 1})
        return env

    def test_stable_baselines_contract(self):
        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", message="The minimal resolution for an image.*")
            check_env(self.make_env(), warn=True)

    def test_observation_is_local_and_player_centred(self):
        env = self.make_env()
        observation, _ = env.reset(seed=1, options={"spawn": (20, 20), "direction": 1})
        self.assertEqual(observation["grid"].shape, (4, 25, 31))
        self.assertEqual(observation["grid"].dtype, np.uint8)
        self.assertEqual(observation["grid"][2, 12, 15], 255)
        self.assertEqual(observation["grid"][0].sum() // 255, 9)

    def test_relative_actions_capture_the_same_loop_as_browser_model(self):
        env = self.make_env()
        # Absolute route R,R,R,D,D,L,L,L,U,U expressed as relative actions.
        for action in [0, 0, 0, 2, 0, 2, 0, 0, 2, 0]:
            _, _, terminated, truncated, info = env.step(action)
        self.assertFalse(terminated)
        self.assertFalse(truncated)
        self.assertEqual(info["captures"], 1)
        self.assertEqual(info["area"], 17)
        self.assertEqual(len(env.trail), 0)

    def test_excess_trail_penalty_only_starts_after_safe_length(self):
        rewards = RewardConfig(
            capture_scale=0.01,
            step_cost=0.0001,
            outside_cost=0.002,
            safe_trail_length=2,
            excess_trail_cost=0.01,
        )
        env = self.make_env(reward_config=rewards)
        env.step(0)  # owned
        _, first, *_ = env.step(0)
        _, second, *_ = env.step(0)
        _, third, *_ = env.step(0)
        self.assertAlmostEqual(first, -0.0021)
        self.assertAlmostEqual(second, -0.0021)
        self.assertAlmostEqual(third, -0.0121)

    def test_crossing_own_trail_is_terminal(self):
        env = self.make_env()
        for action in [0, 0, 0, 2, 2, 2]:
            _, reward, terminated, _, info = env.step(action)
            if terminated:
                break
        self.assertTrue(terminated)
        self.assertEqual(reward, -1.0)
        self.assertEqual(info["episode_end"], "own_trail")

    def test_render_uses_only_the_viewport(self):
        env = TilemanTrainingEnv(
            world_shape=(80, 80), viewport_shape=(25, 43), render_mode="rgb_array"
        )
        env.reset(seed=3)
        self.assertEqual(env.render().shape, (25, 43, 3))

    def test_conservative_expert_survives_and_captures(self):
        env = self.make_env()
        expert = ConservativeRectangleExpert(seed=2)
        peak_trail = 0
        for _ in range(300):
            _, _, terminated, truncated, info = env.step(expert.act(env))
            peak_trail = max(peak_trail, info["trail_length"])
            if terminated or truncated:
                break
        self.assertFalse(terminated)
        self.assertGreaterEqual(info["captures"], 3)
        self.assertLessEqual(peak_trail, 24)


if __name__ == "__main__":
    unittest.main()

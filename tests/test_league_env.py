import unittest

from tileman_rl.league_env import PolicyLeagueTilemanEnv


class PolicyLeagueTilemanEnvTests(unittest.TestCase):
    def test_requires_an_opponent_policy(self):
        with self.assertRaises(ValueError):
            PolicyLeagueTilemanEnv(())

    def test_large_captures_remain_more_valuable_than_medium_captures(self):
        medium = PolicyLeagueTilemanEnv.competitive_area_reward(500)
        large = PolicyLeagueTilemanEnv.competitive_area_reward(2_000)
        self.assertGreater(large, medium)
        self.assertAlmostEqual(large, 4 * medium)


if __name__ == "__main__":
    unittest.main()

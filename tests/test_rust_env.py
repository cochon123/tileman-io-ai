import unittest

import numpy as np

from tileman_rl.env import PythonTilemanTrainingEnv

try:
    from tileman_rl.rust_env import RustTilemanTrainingEnv
except ImportError:
    RustTilemanTrainingEnv = None


@unittest.skipIf(RustTilemanTrainingEnv is None, "Rust extension has not been built")
class RustTilemanTrainingEnvTests(unittest.TestCase):
    def test_native_backend_matches_reference_transitions(self):
        kwargs = {
            "world_shape": (40, 40),
            "viewport_shape": (25, 31),
            "spawn_size": 3,
            "max_episode_steps": 200,
        }
        python_env = PythonTilemanTrainingEnv(**kwargs)
        rust_env = RustTilemanTrainingEnv(**kwargs)
        actions = np.random.default_rng(19).integers(0, 3, size=2_000)

        for episode_seed in range(20):
            options = {"spawn": (20, 20), "direction": episode_seed % 4}
            expected, expected_info = python_env.reset(
                seed=episode_seed, options=options
            )
            actual, actual_info = rust_env.reset(seed=episode_seed, options=options)
            np.testing.assert_array_equal(actual["grid"], expected["grid"])
            np.testing.assert_allclose(actual["stats"], expected["stats"])
            self.assertEqual(actual_info, expected_info)

            for action in actions[episode_seed * 100 : (episode_seed + 1) * 100]:
                expected_step = python_env.step(int(action))
                actual_step = rust_env.step(int(action))
                np.testing.assert_array_equal(actual_step[0]["grid"], expected_step[0]["grid"])
                np.testing.assert_allclose(actual_step[0]["stats"], expected_step[0]["stats"])
                self.assertAlmostEqual(actual_step[1], expected_step[1])
                self.assertEqual(actual_step[2:], expected_step[2:])
                if actual_step[2] or actual_step[3]:
                    break


if __name__ == "__main__":
    unittest.main()


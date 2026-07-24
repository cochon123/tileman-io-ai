import unittest
from collections import deque

import numpy as np

from tileman_rl.multiworld import MultiAgentWorld


class MultiAgentWorldTests(unittest.TestCase):
    def test_agents_spawn_with_separate_territories(self):
        world = MultiAgentWorld(cols=80, rows=60, agent_count=8, seed=4)
        self.assertEqual(world.backend, "rust")
        self.assertEqual(len(world.agents), 8)
        self.assertTrue(all(agent.alive and agent.area == 25 for agent in world.agents))
        self.assertEqual(len(np.unique(world.owner[world.owner > 0])), 8)

    def test_rust_backend_matches_python_across_deaths_captures_and_respawns(self):
        python_world = MultiAgentWorld(
            cols=80, rows=60, agent_count=8, seed=42, backend="python"
        )
        rust_world = MultiAgentWorld(
            cols=80, rows=60, agent_count=8, seed=42, backend="rust"
        )
        rng = np.random.default_rng(123)

        for tick in range(500):
            actions = {
                agent_id: int(rng.integers(0, 3))
                for agent_id in range(8)
                if rng.random() > 0.1
            }
            python_world.step(actions)
            rust_world.step(actions)
            np.testing.assert_array_equal(rust_world.owner, python_world.owner)
            np.testing.assert_array_equal(rust_world.trails, python_world.trails)
            self.assertEqual(rust_world._native_states(), python_world._native_states())
            self.assertEqual(
                [agent.trail_cells for agent in rust_world.agents],
                [agent.trail_cells for agent in python_world.agents],
            )

            if tick % 50 == 0:
                python_observation, python_ids = python_world.observations(
                    include_enemies=True
                )
                rust_observation, rust_ids = rust_world.observations(
                    include_enemies=True
                )
                self.assertEqual(rust_ids, python_ids)
                np.testing.assert_array_equal(
                    rust_observation["grid"], python_observation["grid"]
                )
                np.testing.assert_array_equal(
                    rust_observation["stats"], python_observation["stats"]
                )

    def test_policy_observations_are_batched_and_player_centred(self):
        world = MultiAgentWorld(cols=80, rows=60, agent_count=5, seed=5)
        observation, ids = world.observations()
        self.assertEqual(ids, [0, 1, 2, 3, 4])
        self.assertEqual(observation["grid"].shape, (5, 4, 25, 43))
        self.assertEqual(observation["stats"].shape, (5, 5))
        self.assertTrue(np.all(observation["grid"][:, 2, 12, 21] == 255))

    def test_single_agent_observation_matches_batched_renderer(self):
        world = MultiAgentWorld(cols=80, rows=60, agent_count=5, seed=5)
        batched, ids = world.observations(include_enemies=True)
        for agent_id in ids:
            single = world.observation_for(agent_id, include_enemies=True)
            batch_index = ids.index(agent_id)
            np.testing.assert_array_equal(single["grid"], batched["grid"][batch_index])
            np.testing.assert_array_equal(single["stats"], batched["stats"][batch_index])

    def test_agents_move_from_relative_actions(self):
        world = MultiAgentWorld(cols=80, rows=60, agent_count=2, seed=6)
        before = [(agent.x, agent.y) for agent in world.agents]
        world.step({0: 0, 1: 2})
        after = [(agent.x, agent.y) for agent in world.agents]
        self.assertNotEqual(before, after)
        self.assertEqual(world.tick, 1)

    def test_capture_floods_from_real_map_edge_and_preserves_enemy_trails(self):
        world = MultiAgentWorld(cols=30, rows=24, agent_count=2, seed=7)
        learner = world.agents[0]
        world.owner.fill(0)
        world.trails.fill(0)

        # A complete owned ring encloses a 6x5 pocket.
        world.owner[7, 8:16] = 1
        world.owner[13, 8:16] = 1
        world.owner[7:14, 8] = 1
        world.owner[7:14, 15] = 1
        learner.x, learner.y = 15, 13
        learner.home_x, learner.home_y = 8, 7
        learner.trail_cells = [(15, 13)]
        world.trails[13, 15] = 1
        world.trails[10, 11] = 2

        world._capture(learner)

        self.assertTrue(np.all(world.owner[8:13, 9:15] == 1))
        self.assertEqual(world.trails[10, 11], 2)
        self.assertEqual(world.trails[13, 15], 0)

    def test_open_space_is_never_filled_by_an_artificial_crop_boundary(self):
        world = MultiAgentWorld(cols=30, rows=24, agent_count=1, seed=8)
        learner = world.agents[0]
        world.owner.fill(0)
        world.trails.fill(0)

        # Three sides of a box are owned, but the top is open to the map edge.
        world.owner[6:17, 8] = 1
        world.owner[6:17, 16] = 1
        world.owner[16, 8:17] = 1
        learner.x, learner.y = 16, 16
        learner.home_x, learner.home_y = 8, 16
        learner.trail_cells = [(16, 16)]
        world.trails[16, 16] = 1

        world._capture(learner)

        self.assertEqual(world.owner[10, 12], 0)

    def test_scanline_capture_matches_reference_flood_fill(self):
        rng = np.random.default_rng(17)
        for _ in range(20):
            world = MultiAgentWorld(cols=24, rows=18, agent_count=2, seed=8)
            learner = world.agents[0]
            world.owner[:] = rng.choice(
                (0, 1, 2), size=world.owner.shape, p=(0.65, 0.25, 0.10)
            )
            world.trails.fill(0)
            learner.trail_cells = [(learner.x, learner.y)]
            world.owner[learner.y, learner.x] = 1
            world.trails[learner.y, learner.x] = 1

            reachable = np.zeros_like(world.owner, dtype=np.bool_)
            queue: deque[tuple[int, int]] = deque()

            def enqueue(x: int, y: int) -> None:
                if (
                    0 <= x < world.cols
                    and 0 <= y < world.rows
                    and not reachable[y, x]
                    and world.owner[y, x] != 1
                ):
                    reachable[y, x] = True
                    queue.append((x, y))

            for x in range(world.cols):
                enqueue(x, 0)
                enqueue(x, world.rows - 1)
            for y in range(1, world.rows - 1):
                enqueue(0, y)
                enqueue(world.cols - 1, y)
            while queue:
                x, y = queue.popleft()
                enqueue(x + 1, y)
                enqueue(x - 1, y)
                enqueue(x, y + 1)
                enqueue(x, y - 1)

            expected = world.owner.copy()
            expected[(expected != 1) & ~reachable] = 1
            world._capture(learner)
            np.testing.assert_array_equal(world.owner, expected)


if __name__ == "__main__":
    unittest.main()

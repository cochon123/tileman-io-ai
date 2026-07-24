import unittest

from tileman_rl.spectator_server import partition_agent_counts, partition_agent_ids


class SpectatorServerTests(unittest.TestCase):
    def test_three_policy_partition_is_balanced_and_interleaved(self):
        groups = partition_agent_ids(33, 3)
        self.assertEqual([len(group) for group in groups], [11, 11, 11])
        self.assertEqual(groups[0], set(range(0, 33, 3)))
        self.assertEqual(set.union(*groups), set(range(33)))

    def test_uneven_population_differs_by_at_most_one(self):
        groups = partition_agent_ids(32, 3)
        sizes = [len(group) for group in groups]
        self.assertLessEqual(max(sizes) - min(sizes), 1)

    def test_custom_populations_are_exact_and_interleaved(self):
        groups = partition_agent_counts((3, 2, 4))
        self.assertEqual([len(group) for group in groups], [3, 2, 4])
        self.assertEqual(set.union(*groups), set(range(9)))
        self.assertTrue(groups[0].isdisjoint(groups[1]))
        self.assertTrue(groups[1].isdisjoint(groups[2]))

    def test_custom_populations_reject_empty_policy(self):
        with self.assertRaises(ValueError):
            partition_agent_counts((3, 0, 2))


if __name__ == "__main__":
    unittest.main()

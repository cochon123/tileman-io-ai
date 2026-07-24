from __future__ import annotations

import numpy as np
import torch
from torch.nn import functional as F
from stable_baselines3 import PPO

from .env import TilemanTrainingEnv
from .expert import ConservativeRectangleExpert


def collect_demonstrations(
    steps: int,
    world_size: int,
    seed: int,
) -> tuple[dict[str, np.ndarray], np.ndarray]:
    env = TilemanTrainingEnv(world_shape=(world_size, world_size))
    expert = ConservativeRectangleExpert(seed)
    observation, _ = env.reset(seed=seed)
    grid = np.empty((steps, *observation["grid"].shape), dtype=np.uint8)
    stats = np.empty((steps, *observation["stats"].shape), dtype=np.float32)
    actions = np.empty(steps, dtype=np.int64)

    for index in range(steps):
        action = expert.act(env)
        grid[index] = observation["grid"]
        stats[index] = observation["stats"]
        actions[index] = action
        observation, _, terminated, truncated, _ = env.step(action)
        if terminated or truncated:
            expert.reset()
            observation, _ = env.reset(seed=seed + index + 1)
    return {"grid": grid, "stats": stats}, actions


def behavior_clone(
    model: PPO,
    steps: int,
    epochs: int,
    batch_size: int,
    world_size: int,
    seed: int,
) -> float:
    observations, actions = collect_demonstrations(steps, world_size, seed)
    policy = model.policy
    policy.set_training_mode(True)
    rng = np.random.default_rng(seed)
    last_accuracy = 0.0
    counts = np.bincount(actions, minlength=3)
    class_weights = torch.as_tensor(
        steps / (3 * np.maximum(counts, 1)), dtype=torch.float32, device=policy.device
    )
    original_learning_rates = [group["lr"] for group in policy.optimizer.param_groups]
    for group in policy.optimizer.param_groups:
        group["lr"] = 1e-3
    print(f"Expert action counts: straight={counts[0]}, left={counts[1]}, right={counts[2]}")

    try:
        for epoch in range(epochs):
            order = rng.permutation(steps)
            correct = np.zeros(3, dtype=np.int64)
            seen = np.zeros(3, dtype=np.int64)
            total = 0
            running_loss = 0.0
            for start in range(0, steps, batch_size):
                indices = order[start : start + batch_size]
                batch = {
                    key: torch.as_tensor(value[indices], device=policy.device)
                    for key, value in observations.items()
                }
                targets = torch.as_tensor(actions[indices], device=policy.device)
                distribution = policy.get_distribution(batch)
                logits = distribution.distribution.logits
                loss = F.cross_entropy(logits, targets, weight=class_weights)
                policy.optimizer.zero_grad()
                loss.backward()
                torch.nn.utils.clip_grad_norm_(policy.parameters(), 1.0)
                policy.optimizer.step()
                predictions = logits.argmax(dim=1)
                for action in range(3):
                    mask = targets == action
                    seen[action] += int(mask.sum().item())
                    correct[action] += int((predictions[mask] == action).sum().item())
                total += len(indices)
                running_loss += float(loss.item()) * len(indices)
            last_accuracy = int(correct.sum()) / total
            recalls = correct / np.maximum(seen, 1)
            print(
                f"Behavior cloning epoch {epoch + 1}/{epochs}: "
                f"loss={running_loss / total:.4f}, accuracy={last_accuracy:.1%}, "
                f"recall={recalls[0]:.0%}/{recalls[1]:.0%}/{recalls[2]:.0%}"
            )
    finally:
        for group, learning_rate in zip(policy.optimizer.param_groups, original_learning_rates):
            group["lr"] = learning_rate
    return last_accuracy

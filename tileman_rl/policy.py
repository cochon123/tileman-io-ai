from __future__ import annotations

import gymnasium as gym
import torch
from stable_baselines3.common.torch_layers import BaseFeaturesExtractor
from torch import nn


class CompactTilemanExtractor(BaseFeaturesExtractor):
    """Small CNN for a semantic viewport plus compact navigation statistics."""

    def __init__(self, observation_space: gym.spaces.Dict, features_dim: int = 256) -> None:
        super().__init__(observation_space, features_dim)
        grid_shape = observation_space["grid"].shape
        self.cnn = nn.Sequential(
            nn.Conv2d(grid_shape[0], 32, kernel_size=3, stride=1, padding=1),
            nn.ReLU(),
            nn.Conv2d(32, 48, kernel_size=3, stride=2, padding=1),
            nn.ReLU(),
            nn.Conv2d(48, 64, kernel_size=3, stride=2, padding=1),
            nn.ReLU(),
            nn.AdaptiveAvgPool2d((4, 6)),
            nn.Flatten(),
        )
        with torch.no_grad():
            sample = torch.zeros((1, *grid_shape), dtype=torch.float32)
            cnn_size = int(self.cnn(sample).shape[1])
        stats_size = observation_space["stats"].shape[0]
        self.head = nn.Sequential(
            nn.Linear(cnn_size + stats_size, features_dim),
            nn.ReLU(),
        )

    def forward(self, observations: dict[str, torch.Tensor]) -> torch.Tensor:
        grid = observations["grid"].float() / 255.0
        visual = self.cnn(grid)
        return self.head(torch.cat((visual, observations["stats"].float()), dim=1))

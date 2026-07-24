use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;
use pyo3::types::PyBytes;
use std::collections::{HashSet, VecDeque};

const EMPTY: u8 = 0;
const OWNED: u8 = 1;
const TRAIL: u8 = 2;
const DIRECTIONS: [(i32, i32); 4] = [(0, -1), (1, 0), (0, 1), (-1, 0)];

#[pyclass]
struct TilemanCore {
    rows: usize,
    cols: usize,
    view_rows: usize,
    view_cols: usize,
    max_episode_steps: usize,
    grid: Vec<u8>,
    player_x: i32,
    player_y: i32,
    direction: usize,
    trail: Vec<(i32, i32)>,
    camera: Vec<u8>,
    reachable: Vec<u8>,
    flood_queue: Vec<usize>,
    home_x: i32,
    home_y: i32,
    area: usize,
    steps: usize,
    captures: usize,
    outside_steps: usize,
    episode_reward: f64,
    death_reason: String,
    step_cost: f64,
    outside_cost: f64,
    safe_trail_length: usize,
    excess_trail_cost: f64,
    capture_scale: f64,
    death_penalty: f64,
}

#[pymethods]
impl TilemanCore {
    #[new]
    #[allow(clippy::too_many_arguments)]
    fn new(
        rows: usize,
        cols: usize,
        view_rows: usize,
        view_cols: usize,
        max_episode_steps: usize,
        step_cost: f64,
        outside_cost: f64,
        safe_trail_length: usize,
        excess_trail_cost: f64,
        capture_scale: f64,
        death_penalty: f64,
    ) -> PyResult<Self> {
        if rows == 0 || cols == 0 || view_rows == 0 || view_cols == 0 {
            return Err(PyValueError::new_err(
                "world and viewport dimensions must be positive",
            ));
        }
        Ok(Self {
            rows,
            cols,
            view_rows,
            view_cols,
            max_episode_steps,
            grid: vec![EMPTY; rows * cols],
            player_x: 0,
            player_y: 0,
            direction: 0,
            trail: Vec::new(),
            camera: vec![0; 4 * view_rows * view_cols],
            reachable: vec![0; rows * cols],
            flood_queue: Vec::with_capacity(rows * cols),
            home_x: 0,
            home_y: 0,
            area: 0,
            steps: 0,
            captures: 0,
            outside_steps: 0,
            episode_reward: 0.0,
            death_reason: String::new(),
            step_cost,
            outside_cost,
            safe_trail_length,
            excess_trail_cost,
            capture_scale,
            death_penalty,
        })
    }

    fn reset<'py>(
        &mut self,
        py: Python<'py>,
        cx: i32,
        cy: i32,
        direction: usize,
        spawn_size: usize,
    ) -> PyResult<(Bound<'py, PyBytes>, Bound<'py, PyBytes>)> {
        if direction >= 4 {
            return Err(PyValueError::new_err("direction must be between 0 and 3"));
        }
        self.grid.fill(EMPTY);
        let radius = (spawn_size / 2) as i32;
        for y in (cy - radius)..=(cy + radius) {
            for x in (cx - radius)..=(cx + radius) {
                if !self.inside(x, y) {
                    return Err(PyValueError::new_err(
                        "spawn territory is outside the world",
                    ));
                }
                let index = self.index(x, y);
                self.grid[index] = OWNED;
            }
        }
        self.player_x = cx;
        self.player_y = cy;
        self.direction = direction;
        self.trail.clear();
        self.home_x = cx;
        self.home_y = cy;
        self.area = spawn_size * spawn_size;
        self.steps = 0;
        self.captures = 0;
        self.outside_steps = 0;
        self.episode_reward = 0.0;
        self.death_reason.clear();
        Ok(self.observation(py))
    }

    #[allow(clippy::type_complexity)]
    fn step<'py>(
        &mut self,
        py: Python<'py>,
        action: usize,
    ) -> PyResult<(
        Bound<'py, PyBytes>,
        Bound<'py, PyBytes>,
        f64,
        bool,
        bool,
        usize,
        String,
        (usize, usize, usize, usize, usize, f64),
    )> {
        if action > 2 {
            return Err(PyValueError::new_err(
                "invalid action; expected 0=straight, 1=left, or 2=right",
            ));
        }
        if action == 1 {
            self.direction = (self.direction + 3) % 4;
        } else if action == 2 {
            self.direction = (self.direction + 1) % 4;
        }

        let (dx, dy) = DIRECTIONS[self.direction];
        let next_x = self.player_x + dx;
        let next_y = self.player_y + dy;
        self.steps += 1;

        let mut reward = -self.step_cost;
        let mut captured = 0usize;
        let mut terminated = false;
        let mut truncated = false;
        let mut end_reason = "";

        if !self.inside(next_x, next_y) {
            reward = -self.death_penalty;
            terminated = true;
            end_reason = "map_boundary";
        } else if self.grid[self.index(next_x, next_y)] == TRAIL {
            reward = -self.death_penalty;
            terminated = true;
            end_reason = "own_trail";
        } else {
            self.player_x = next_x;
            self.player_y = next_y;
            let target = self.grid[self.index(next_x, next_y)];
            if target == EMPTY {
                if self.trail.is_empty() {
                    self.home_x = next_x - dx;
                    self.home_y = next_y - dy;
                }
                let index = self.index(next_x, next_y);
                self.grid[index] = TRAIL;
                self.trail.push((next_x, next_y));
                self.outside_steps += 1;
                reward -= self.outside_cost;
                reward -= self.excess_trail_cost
                    * self.trail.len().saturating_sub(self.safe_trail_length) as f64;
            } else if target == OWNED && !self.trail.is_empty() {
                captured = self.capture();
                self.captures += 1;
                self.outside_steps = 0;
                self.home_x = self.player_x;
                self.home_y = self.player_y;
                reward += captured as f64 * self.capture_scale;
            }
            truncated = self.steps >= self.max_episode_steps;
            if truncated {
                end_reason = "time_limit";
            }
        }

        if terminated {
            self.death_reason.clear();
            self.death_reason.push_str(end_reason);
        }
        self.episode_reward += reward;
        let (grid, stats) = self.observation(py);
        Ok((
            grid,
            stats,
            reward,
            terminated,
            truncated,
            captured,
            end_reason.to_owned(),
            self.state(),
        ))
    }

    fn observation<'py>(&mut self, py: Python<'py>) -> (Bound<'py, PyBytes>, Bound<'py, PyBytes>) {
        self.camera.fill(0);
        let plane = self.view_rows * self.view_cols;
        let centre_y = self.view_rows / 2;
        let centre_x = self.view_cols / 2;
        let (forward_x, forward_y) = DIRECTIONS[self.direction];
        let right_x = -forward_y;
        let right_y = forward_x;

        for view_y in 0..self.view_rows {
            let forward = centre_y as i32 - view_y as i32;
            for view_x in 0..self.view_cols {
                let right = view_x as i32 - centre_x as i32;
                let world_x = self.player_x + forward * forward_x + right * right_x;
                let world_y = self.player_y + forward * forward_y + right * right_y;
                let pixel = view_y * self.view_cols + view_x;
                if !self.inside(world_x, world_y) {
                    self.camera[3 * plane + pixel] = 255;
                    continue;
                }
                match self.grid[self.index(world_x, world_y)] {
                    OWNED => self.camera[pixel] = 255,
                    TRAIL => self.camera[plane + pixel] = 255,
                    _ => {}
                }
            }
        }
        self.camera[2 * plane + centre_y * self.view_cols + centre_x] = 255;

        let home_dx = self.home_x - self.player_x;
        let home_dy = self.home_y - self.player_y;
        let clamp = |value: f32| value.clamp(-1.0, 1.0);
        let stats = [
            (self.trail.len() as f32 / 32.0).min(1.0),
            (self.outside_steps as f32 / 32.0).min(1.0),
            clamp((home_dx * right_x + home_dy * right_y) as f32 / centre_x.max(1) as f32),
            clamp((home_dx * forward_x + home_dy * forward_y) as f32 / centre_y.max(1) as f32),
            (self.area as f32 / (self.rows * self.cols) as f32).min(1.0),
        ];
        let mut stats_bytes = [0u8; 5 * size_of::<f32>()];
        for (chunk, value) in stats_bytes.chunks_exact_mut(4).zip(stats) {
            chunk.copy_from_slice(&value.to_ne_bytes());
        }
        (
            PyBytes::new(py, &self.camera),
            PyBytes::new(py, &stats_bytes),
        )
    }

    fn grid_bytes<'py>(&self, py: Python<'py>) -> Bound<'py, PyBytes> {
        PyBytes::new(py, &self.grid)
    }

    #[getter]
    fn player(&self) -> (i32, i32) {
        (self.player_x, self.player_y)
    }

    #[getter]
    fn direction(&self) -> usize {
        self.direction
    }

    #[getter]
    fn trail(&self) -> Vec<(i32, i32)> {
        self.trail.clone()
    }

    #[getter]
    fn home(&self) -> (i32, i32) {
        (self.home_x, self.home_y)
    }

    #[getter]
    fn area(&self) -> usize {
        self.area
    }

    #[getter]
    fn steps(&self) -> usize {
        self.steps
    }

    #[getter]
    fn captures(&self) -> usize {
        self.captures
    }

    #[getter]
    fn outside_steps(&self) -> usize {
        self.outside_steps
    }

    #[getter]
    fn episode_reward(&self) -> f64 {
        self.episode_reward
    }

    #[getter]
    fn death_reason(&self) -> &str {
        &self.death_reason
    }

    fn state(&self) -> (usize, usize, usize, usize, usize, f64) {
        (
            self.area,
            self.captures,
            self.steps,
            self.trail.len(),
            self.outside_steps,
            self.episode_reward,
        )
    }
}

impl TilemanCore {
    #[inline]
    fn inside(&self, x: i32, y: i32) -> bool {
        x >= 0 && x < self.cols as i32 && y >= 0 && y < self.rows as i32
    }

    #[inline]
    fn index(&self, x: i32, y: i32) -> usize {
        y as usize * self.cols + x as usize
    }

    fn capture(&mut self) -> usize {
        let trail_count = self.trail.len();
        for &(x, y) in &self.trail {
            let index = self.index(x, y);
            self.grid[index] = OWNED;
        }

        self.reachable.fill(0);
        self.flood_queue.clear();
        let cols = self.cols;
        let rows = self.rows;
        let enqueue = |index: usize, reachable: &mut [u8], queue: &mut Vec<usize>| {
            if reachable[index] == 0 && self.grid[index] == EMPTY {
                reachable[index] = 1;
                queue.push(index);
            }
        };

        for x in 0..cols {
            enqueue(x, &mut self.reachable, &mut self.flood_queue);
            enqueue(
                (rows - 1) * cols + x,
                &mut self.reachable,
                &mut self.flood_queue,
            );
        }
        for y in 1..rows.saturating_sub(1) {
            enqueue(y * cols, &mut self.reachable, &mut self.flood_queue);
            enqueue(
                y * cols + cols - 1,
                &mut self.reachable,
                &mut self.flood_queue,
            );
        }

        let mut head = 0;
        while head < self.flood_queue.len() {
            let index = self.flood_queue[head];
            head += 1;
            let x = index % cols;
            if x + 1 < cols {
                enqueue(index + 1, &mut self.reachable, &mut self.flood_queue);
            }
            if x > 0 {
                enqueue(index - 1, &mut self.reachable, &mut self.flood_queue);
            }
            if index + cols < self.grid.len() {
                enqueue(index + cols, &mut self.reachable, &mut self.flood_queue);
            }
            if index >= cols {
                enqueue(index - cols, &mut self.reachable, &mut self.flood_queue);
            }
        }

        let mut enclosed_count = 0;
        for (index, cell) in self.grid.iter_mut().enumerate() {
            if *cell == EMPTY && self.reachable[index] == 0 {
                *cell = OWNED;
                enclosed_count += 1;
            }
        }
        let captured = trail_count + enclosed_count;
        self.area += captured;
        self.trail.clear();
        captured
    }
}

const AGENT_STATE_WIDTH: usize = 12;
const STATE_X: usize = 0;
const STATE_Y: usize = 1;
const STATE_DIRECTION: usize = 2;
const STATE_HOME_X: usize = 3;
const STATE_HOME_Y: usize = 4;
const STATE_AREA: usize = 5;
const STATE_CAPTURES: usize = 6;
const STATE_KILLS: usize = 7;
const STATE_DEATHS: usize = 8;
const STATE_OUTSIDE_STEPS: usize = 9;
const STATE_ALIVE: usize = 10;
const STATE_RESPAWN_TICKS: usize = 11;

#[pyclass]
struct MultiAgentCore {
    rows: usize,
    cols: usize,
    view_rows: usize,
    view_cols: usize,
    owner: Vec<u16>,
    trails: Vec<u16>,
    reachable: Vec<u8>,
    flood_queue: Vec<usize>,
    camera: Vec<u8>,
}

#[pymethods]
impl MultiAgentCore {
    #[new]
    fn new(rows: usize, cols: usize, view_rows: usize, view_cols: usize) -> PyResult<Self> {
        if rows == 0 || cols == 0 || view_rows == 0 || view_cols == 0 {
            return Err(PyValueError::new_err(
                "world and viewport dimensions must be positive",
            ));
        }
        Ok(Self {
            rows,
            cols,
            view_rows,
            view_cols,
            owner: vec![0; rows * cols],
            trails: vec![0; rows * cols],
            reachable: vec![0; rows * cols],
            flood_queue: Vec::with_capacity(rows * cols),
            camera: Vec::new(),
        })
    }

    #[allow(clippy::type_complexity)]
    fn step<'py>(
        &mut self,
        py: Python<'py>,
        owner_bytes: &[u8],
        trail_bytes: &[u8],
        mut states: Vec<Vec<i64>>,
        mut agent_trails: Vec<Vec<(i32, i32)>>,
        actions: Vec<i32>,
    ) -> PyResult<(
        Bound<'py, PyBytes>,
        Bound<'py, PyBytes>,
        Vec<Vec<i64>>,
        Vec<Vec<(i32, i32)>>,
    )> {
        self.load_grids(owner_bytes, trail_bytes)?;
        Self::validate_agents(&states, &agent_trails)?;
        if actions.len() != states.len() {
            return Err(PyValueError::new_err(
                "actions must contain one entry per agent",
            ));
        }
        self.advance(&mut states, &mut agent_trails, &actions);

        let (owner, trails) = self.grid_bytes(py);
        Ok((owner, trails, states, agent_trails))
    }

    #[allow(clippy::type_complexity)]
    fn kill<'py>(
        &mut self,
        py: Python<'py>,
        owner_bytes: &[u8],
        trail_bytes: &[u8],
        mut states: Vec<Vec<i64>>,
        mut agent_trails: Vec<Vec<(i32, i32)>>,
        agent_id: usize,
    ) -> PyResult<(
        Bound<'py, PyBytes>,
        Bound<'py, PyBytes>,
        Vec<Vec<i64>>,
        Vec<Vec<(i32, i32)>>,
    )> {
        self.load_grids(owner_bytes, trail_bytes)?;
        Self::validate_agents(&states, &agent_trails)?;
        if agent_id >= states.len() {
            return Err(PyValueError::new_err("agent_id is out of range"));
        }
        self.kill_agent(agent_id, &mut states, &mut agent_trails);
        let (owner, trails) = self.grid_bytes(py);
        Ok((owner, trails, states, agent_trails))
    }

    #[allow(clippy::type_complexity)]
    fn capture<'py>(
        &mut self,
        py: Python<'py>,
        owner_bytes: &[u8],
        trail_bytes: &[u8],
        mut states: Vec<Vec<i64>>,
        mut agent_trails: Vec<Vec<(i32, i32)>>,
        agent_id: usize,
    ) -> PyResult<(
        Bound<'py, PyBytes>,
        Bound<'py, PyBytes>,
        Vec<Vec<i64>>,
        Vec<Vec<(i32, i32)>>,
    )> {
        self.load_grids(owner_bytes, trail_bytes)?;
        Self::validate_agents(&states, &agent_trails)?;
        if agent_id >= states.len() {
            return Err(PyValueError::new_err("agent_id is out of range"));
        }
        self.capture_agent(agent_id, &mut states, &mut agent_trails);
        let (owner, trails) = self.grid_bytes(py);
        Ok((owner, trails, states, agent_trails))
    }

    #[allow(clippy::too_many_arguments)]
    fn observation_for<'py>(
        &mut self,
        py: Python<'py>,
        owner_bytes: &[u8],
        trail_bytes: &[u8],
        states: Vec<Vec<i64>>,
        agent_trails: Vec<Vec<(i32, i32)>>,
        agent_id: usize,
        include_enemies: bool,
    ) -> PyResult<(Bound<'py, PyBytes>, Bound<'py, PyBytes>)> {
        self.load_grids(owner_bytes, trail_bytes)?;
        Self::validate_agents(&states, &agent_trails)?;
        if agent_id >= states.len() {
            return Err(PyValueError::new_err("agent_id is out of range"));
        }
        let channels = if include_enemies { 7 } else { 4 };
        let plane = self.view_rows * self.view_cols;
        self.camera.resize(channels * plane, 0);
        self.camera.fill(0);
        self.render_agent(&states, &agent_trails, agent_id, include_enemies, 0);
        let stats = self.agent_stats(&states, &agent_trails, agent_id);
        Ok((
            PyBytes::new(py, &self.camera),
            PyBytes::new(py, &Self::stats_bytes(&stats)),
        ))
    }

    #[allow(clippy::type_complexity)]
    fn observations<'py>(
        &mut self,
        py: Python<'py>,
        owner_bytes: &[u8],
        trail_bytes: &[u8],
        states: Vec<Vec<i64>>,
        agent_trails: Vec<Vec<(i32, i32)>>,
        include_enemies: bool,
    ) -> PyResult<(Bound<'py, PyBytes>, Bound<'py, PyBytes>, Vec<usize>)> {
        self.load_grids(owner_bytes, trail_bytes)?;
        Self::validate_agents(&states, &agent_trails)?;
        let ids: Vec<usize> = states
            .iter()
            .enumerate()
            .filter_map(|(id, state)| (state[STATE_ALIVE] != 0).then_some(id))
            .collect();
        let channels = if include_enemies { 7 } else { 4 };
        let plane = self.view_rows * self.view_cols;
        self.camera.resize(ids.len() * channels * plane, 0);
        self.camera.fill(0);
        let mut stats = Vec::with_capacity(ids.len() * 5);
        for (batch_index, &agent_id) in ids.iter().enumerate() {
            self.render_agent(
                &states,
                &agent_trails,
                agent_id,
                include_enemies,
                batch_index * channels * plane,
            );
            stats.extend_from_slice(&self.agent_stats(&states, &agent_trails, agent_id));
        }
        Ok((
            PyBytes::new(py, &self.camera),
            PyBytes::new(py, &Self::stats_bytes(&stats)),
            ids,
        ))
    }
}

impl MultiAgentCore {
    fn advance(
        &mut self,
        states: &mut [Vec<i64>],
        agent_trails: &mut [Vec<(i32, i32)>],
        actions: &[i32],
    ) {
        for agent_id in 0..states.len() {
            if states[agent_id][STATE_ALIVE] == 0 || actions[agent_id] < 0 {
                continue;
            }
            let action = actions[agent_id];
            if action == 1 {
                states[agent_id][STATE_DIRECTION] = (states[agent_id][STATE_DIRECTION] + 3) % 4;
            } else if action == 2 {
                states[agent_id][STATE_DIRECTION] = (states[agent_id][STATE_DIRECTION] + 1) % 4;
            } else if action != 0 {
                continue;
            }

            let direction = states[agent_id][STATE_DIRECTION] as usize;
            let (dx, dy) = DIRECTIONS[direction];
            let next_x = states[agent_id][STATE_X] as i32 + dx;
            let next_y = states[agent_id][STATE_Y] as i32 + dy;
            if !self.inside(next_x, next_y) {
                self.kill_agent(agent_id, states, agent_trails);
                continue;
            }

            let code = agent_id as u16 + 1;
            let index = self.index(next_x, next_y);
            let trail_code = self.trails[index];
            if trail_code == code {
                self.kill_agent(agent_id, states, agent_trails);
                continue;
            }
            if trail_code != 0 {
                let victim_id = trail_code as usize - 1;
                self.kill_agent(victim_id, states, agent_trails);
                states[agent_id][STATE_KILLS] += 1;
            }

            states[agent_id][STATE_X] = next_x as i64;
            states[agent_id][STATE_Y] = next_y as i64;
            if self.owner[index] == code {
                if !agent_trails[agent_id].is_empty() {
                    self.capture_agent(agent_id, states, agent_trails);
                }
                states[agent_id][STATE_OUTSIDE_STEPS] = 0;
                states[agent_id][STATE_HOME_X] = next_x as i64;
                states[agent_id][STATE_HOME_Y] = next_y as i64;
            } else {
                if agent_trails[agent_id].is_empty() {
                    states[agent_id][STATE_HOME_X] = (next_x - dx) as i64;
                    states[agent_id][STATE_HOME_Y] = (next_y - dy) as i64;
                }
                self.trails[index] = code;
                agent_trails[agent_id].push((next_x, next_y));
                states[agent_id][STATE_OUTSIDE_STEPS] += 1;
            }
        }
    }

    fn validate_agents(states: &[Vec<i64>], trails: &[Vec<(i32, i32)>]) -> PyResult<()> {
        if states.len() != trails.len()
            || states.iter().any(|state| state.len() != AGENT_STATE_WIDTH)
        {
            return Err(PyValueError::new_err("invalid multiplayer agent state"));
        }
        Ok(())
    }

    fn load_grids(&mut self, owner_bytes: &[u8], trail_bytes: &[u8]) -> PyResult<()> {
        let byte_len = self.rows * self.cols * size_of::<u16>();
        if owner_bytes.len() != byte_len || trail_bytes.len() != byte_len {
            return Err(PyValueError::new_err(
                "multiplayer grid byte length does not match world dimensions",
            ));
        }
        for (target, bytes) in self.owner.iter_mut().zip(owner_bytes.chunks_exact(2)) {
            *target = u16::from_ne_bytes([bytes[0], bytes[1]]);
        }
        for (target, bytes) in self.trails.iter_mut().zip(trail_bytes.chunks_exact(2)) {
            *target = u16::from_ne_bytes([bytes[0], bytes[1]]);
        }
        Ok(())
    }

    fn grid_bytes<'py>(&self, py: Python<'py>) -> (Bound<'py, PyBytes>, Bound<'py, PyBytes>) {
        let mut owner_bytes = Vec::with_capacity(self.owner.len() * 2);
        let mut trail_bytes = Vec::with_capacity(self.trails.len() * 2);
        for &value in &self.owner {
            owner_bytes.extend_from_slice(&value.to_ne_bytes());
        }
        for &value in &self.trails {
            trail_bytes.extend_from_slice(&value.to_ne_bytes());
        }
        (
            PyBytes::new(py, &owner_bytes),
            PyBytes::new(py, &trail_bytes),
        )
    }

    #[inline]
    fn inside(&self, x: i32, y: i32) -> bool {
        x >= 0 && x < self.cols as i32 && y >= 0 && y < self.rows as i32
    }

    #[inline]
    fn index(&self, x: i32, y: i32) -> usize {
        y as usize * self.cols + x as usize
    }

    fn kill_agent(
        &mut self,
        agent_id: usize,
        states: &mut [Vec<i64>],
        agent_trails: &mut [Vec<(i32, i32)>],
    ) {
        if states[agent_id][STATE_ALIVE] == 0 {
            return;
        }
        let code = agent_id as u16 + 1;
        for cell in &mut self.owner {
            if *cell == code {
                *cell = 0;
            }
        }
        for cell in &mut self.trails {
            if *cell == code {
                *cell = 0;
            }
        }
        states[agent_id][STATE_ALIVE] = 0;
        states[agent_id][STATE_AREA] = 0;
        states[agent_id][STATE_DEATHS] += 1;
        states[agent_id][STATE_OUTSIDE_STEPS] = 0;
        states[agent_id][STATE_RESPAWN_TICKS] = 36;
        agent_trails[agent_id].clear();
    }

    fn capture_agent(
        &mut self,
        agent_id: usize,
        states: &mut [Vec<i64>],
        agent_trails: &mut [Vec<(i32, i32)>],
    ) {
        let code = agent_id as u16 + 1;
        let before = self.owner.iter().filter(|&&cell| cell == code).count();
        for &(x, y) in &agent_trails[agent_id] {
            let index = self.index(x, y);
            self.owner[index] = code;
            self.trails[index] = 0;
        }

        self.reachable.fill(0);
        self.flood_queue.clear();
        let enqueue =
            |index: usize, reachable: &mut [u8], queue: &mut Vec<usize>, owner: &[u16]| {
                if reachable[index] == 0 && owner[index] != code {
                    reachable[index] = 1;
                    queue.push(index);
                }
            };
        for x in 0..self.cols {
            enqueue(x, &mut self.reachable, &mut self.flood_queue, &self.owner);
            enqueue(
                (self.rows - 1) * self.cols + x,
                &mut self.reachable,
                &mut self.flood_queue,
                &self.owner,
            );
        }
        for y in 1..self.rows.saturating_sub(1) {
            enqueue(
                y * self.cols,
                &mut self.reachable,
                &mut self.flood_queue,
                &self.owner,
            );
            enqueue(
                y * self.cols + self.cols - 1,
                &mut self.reachable,
                &mut self.flood_queue,
                &self.owner,
            );
        }
        let mut head = 0;
        while head < self.flood_queue.len() {
            let index = self.flood_queue[head];
            head += 1;
            let x = index % self.cols;
            if x + 1 < self.cols {
                enqueue(
                    index + 1,
                    &mut self.reachable,
                    &mut self.flood_queue,
                    &self.owner,
                );
            }
            if x > 0 {
                enqueue(
                    index - 1,
                    &mut self.reachable,
                    &mut self.flood_queue,
                    &self.owner,
                );
            }
            if index + self.cols < self.owner.len() {
                enqueue(
                    index + self.cols,
                    &mut self.reachable,
                    &mut self.flood_queue,
                    &self.owner,
                );
            }
            if index >= self.cols {
                enqueue(
                    index - self.cols,
                    &mut self.reachable,
                    &mut self.flood_queue,
                    &self.owner,
                );
            }
        }
        for (index, cell) in self.owner.iter_mut().enumerate() {
            if *cell != code && self.reachable[index] == 0 {
                *cell = code;
            }
        }
        let after = self.owner.iter().filter(|&&cell| cell == code).count();
        if after > before {
            states[agent_id][STATE_CAPTURES] += 1;
        }
        agent_trails[agent_id].clear();
        self.recount_areas(states);
    }

    fn recount_areas(&self, states: &mut [Vec<i64>]) {
        let mut counts = vec![0usize; states.len() + 1];
        for &cell in &self.owner {
            if (cell as usize) < counts.len() {
                counts[cell as usize] += 1;
            }
        }
        for (agent_id, state) in states.iter_mut().enumerate() {
            state[STATE_AREA] = if state[STATE_ALIVE] != 0 {
                counts[agent_id + 1] as i64
            } else {
                0
            };
        }
    }

    fn render_agent(
        &mut self,
        states: &[Vec<i64>],
        _agent_trails: &[Vec<(i32, i32)>],
        agent_id: usize,
        include_enemies: bool,
        base: usize,
    ) {
        let plane = self.view_rows * self.view_cols;
        let centre_y = self.view_rows / 2;
        let centre_x = self.view_cols / 2;
        let state = &states[agent_id];
        let code = agent_id as u16 + 1;
        let direction = state[STATE_DIRECTION] as usize;
        let (forward_x, forward_y) = DIRECTIONS[direction];
        let right_x = -forward_y;
        let right_y = forward_x;

        for view_y in 0..self.view_rows {
            let forward = centre_y as i32 - view_y as i32;
            for view_x in 0..self.view_cols {
                let right = view_x as i32 - centre_x as i32;
                let world_x = state[STATE_X] as i32 + forward * forward_x + right * right_x;
                let world_y = state[STATE_Y] as i32 + forward * forward_y + right * right_y;
                let pixel = view_y * self.view_cols + view_x;
                if !self.inside(world_x, world_y) {
                    self.camera[base + 3 * plane + pixel] = 255;
                    continue;
                }
                let index = self.index(world_x, world_y);
                let owner = self.owner[index];
                let trail = self.trails[index];
                if owner == code {
                    self.camera[base + pixel] = 255;
                }
                if trail == code {
                    self.camera[base + plane + pixel] = 255;
                }
                if include_enemies {
                    if owner != 0 && owner != code {
                        self.camera[base + 4 * plane + pixel] = 255;
                    }
                    if trail != 0 && trail != code {
                        self.camera[base + 5 * plane + pixel] = 255;
                    }
                    if states.iter().enumerate().any(|(other_id, other)| {
                        other_id != agent_id
                            && other[STATE_ALIVE] != 0
                            && other[STATE_X] == world_x as i64
                            && other[STATE_Y] == world_y as i64
                    }) {
                        self.camera[base + 6 * plane + pixel] = 255;
                    }
                }
            }
        }
        self.camera[base + 2 * plane + centre_y * self.view_cols + centre_x] = 255;
    }

    fn agent_stats(
        &self,
        states: &[Vec<i64>],
        agent_trails: &[Vec<(i32, i32)>],
        agent_id: usize,
    ) -> [f32; 5] {
        let state = &states[agent_id];
        let direction = state[STATE_DIRECTION] as usize;
        let (forward_x, forward_y) = DIRECTIONS[direction];
        let right_x = -forward_y;
        let right_y = forward_x;
        let home_dx = state[STATE_HOME_X] - state[STATE_X];
        let home_dy = state[STATE_HOME_Y] - state[STATE_Y];
        let centre_y = (self.view_rows / 2).max(1) as f32;
        let centre_x = (self.view_cols / 2).max(1) as f32;
        [
            (agent_trails[agent_id].len() as f32 / 32.0).min(1.0),
            (state[STATE_OUTSIDE_STEPS] as f32 / 32.0).min(1.0),
            ((home_dx * right_x as i64 + home_dy * right_y as i64) as f32 / centre_x)
                .clamp(-1.0, 1.0),
            ((home_dx * forward_x as i64 + home_dy * forward_y as i64) as f32 / centre_y)
                .clamp(-1.0, 1.0),
            (state[STATE_AREA] as f32 / (128 * 128) as f32).min(1.0),
        ]
    }

    fn stats_bytes(stats: &[f32]) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(std::mem::size_of_val(stats));
        for &value in stats {
            bytes.extend_from_slice(&value.to_ne_bytes());
        }
        bytes
    }
}

struct FastRng {
    state: u64,
}

impl FastRng {
    fn new(seed: u64) -> Self {
        Self {
            state: seed ^ 0x9e37_79b9_7f4a_7c15,
        }
    }

    fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut value = self.state;
        value = (value ^ (value >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        value = (value ^ (value >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        value ^ (value >> 31)
    }

    fn range(&mut self, start: usize, end: usize) -> usize {
        debug_assert!(start < end);
        start + (self.next_u64() as usize % (end - start))
    }
}

struct RustRectangleBot {
    rng: FastRng,
    aggressive: bool,
    plan: VecDeque<usize>,
}

impl RustRectangleBot {
    fn new(seed: u64, aggressive: bool) -> Self {
        Self {
            rng: FastRng::new(seed),
            aggressive,
            plan: VecDeque::new(),
        }
    }

    fn reset(&mut self) {
        self.plan.clear();
    }

    fn act(&mut self, world: &MultiAgentCore, states: &[Vec<i64>], agent_id: usize) -> i32 {
        let direction = states[agent_id][STATE_DIRECTION] as usize;
        if self.aggressive
            && let Some(hunt_direction) = self.hunt_enemy_trail(world, states, agent_id)
        {
            self.plan.clear();
            return Self::relative_action(direction, hunt_direction);
        }
        if self.plan.is_empty() {
            self.plan = self.make_plan(world, states, agent_id).into();
        }
        let desired = self.plan.pop_front().unwrap_or(direction);
        let turn = (desired + 4 - direction) % 4;
        match turn {
            0 => 0,
            1 => 2,
            3 => 1,
            _ => {
                self.plan.clear();
                2
            }
        }
    }

    fn relative_action(current: usize, desired: usize) -> i32 {
        match (desired + 4 - current) % 4 {
            0 => 0,
            1 => 2,
            _ => 1,
        }
    }

    fn hunt_enemy_trail(
        &self,
        world: &MultiAgentCore,
        states: &[Vec<i64>],
        agent_id: usize,
    ) -> Option<usize> {
        let x = states[agent_id][STATE_X] as i32;
        let y = states[agent_id][STATE_Y] as i32;
        let current = states[agent_id][STATE_DIRECTION] as usize;
        let mut nearest: Option<(i32, i32, i32)> = None;
        for (index, &trail) in world.trails.iter().enumerate() {
            if trail != 1 {
                continue;
            }
            let target_x = (index % world.cols) as i32;
            let target_y = (index / world.cols) as i32;
            let distance = (target_x - x).abs() + (target_y - y).abs();
            if nearest.is_none_or(|(best, _, _)| distance < best) {
                nearest = Some((distance, target_x, target_y));
            }
        }
        let (distance, target_x, target_y) = nearest?;
        if distance > 20 {
            return None;
        }
        let mut candidates = Vec::with_capacity(3);
        for (direction, &(dx, dy)) in DIRECTIONS.iter().enumerate() {
            if (direction + 4 - current) % 4 == 2 {
                continue;
            }
            let next_x = x + dx;
            let next_y = y + dy;
            if !world.inside(next_x, next_y)
                || world.trails[world.index(next_x, next_y)] == agent_id as u16 + 1
            {
                continue;
            }
            candidates.push((
                (target_x - next_x).abs() + (target_y - next_y).abs(),
                direction,
            ));
        }
        candidates.into_iter().min().map(|(_, direction)| direction)
    }

    fn make_plan(
        &mut self,
        world: &MultiAgentCore,
        states: &[Vec<i64>],
        agent_id: usize,
    ) -> Vec<usize> {
        let current = states[agent_id][STATE_DIRECTION] as usize;
        let outward_directions: Vec<usize> = (0..4)
            .filter(|&direction| (direction + 4 - current) % 4 != 2)
            .collect();
        let mut candidates = Vec::new();
        // Exhaustively constructing all 96 rectangles dominated multiplayer
        // simulation time. A bounded sample preserves varied, validated loops
        // while keeping bot planning cost predictable.
        for _ in 0..12 {
            let outward = outward_directions[self.rng.range(0, outward_directions.len())];
            let side = if self.rng.range(0, 2) == 0 {
                (outward + 1) % 4
            } else {
                (outward + 3) % 4
            };
            let width = self.rng.range(2, 6);
            let height = self.rng.range(3, 7);
            if let Some(plan) =
                Self::rectangle(world, states, agent_id, outward, side, width, height)
            {
                candidates.push(plan);
            }
        }
        if candidates.is_empty() {
            let turn = if self.rng.range(0, 2) == 0 { 3 } else { 1 };
            return vec![(current + turn) % 4];
        }
        candidates.sort_by_key(Vec::len);
        let shortlist = candidates.len().min(4);
        candidates.swap_remove(self.rng.range(0, shortlist))
    }

    #[allow(clippy::too_many_arguments)]
    fn rectangle(
        world: &MultiAgentCore,
        states: &[Vec<i64>],
        agent_id: usize,
        outward: usize,
        side: usize,
        width: usize,
        height: usize,
    ) -> Option<Vec<usize>> {
        let code = agent_id as u16 + 1;
        let mut x = states[agent_id][STATE_X] as i32;
        let mut y = states[agent_id][STATE_Y] as i32;
        let (dx, dy) = DIRECTIONS[outward];
        let mut distance_to_outside = 0;
        let mut probe_x = x;
        let mut probe_y = y;
        while distance_to_outside < 12 {
            probe_x += dx;
            probe_y += dy;
            distance_to_outside += 1;
            if !world.inside(probe_x, probe_y) {
                return None;
            }
            if world.owner[world.index(probe_x, probe_y)] != code {
                break;
            }
        }
        if world.owner[world.index(probe_x, probe_y)] == code {
            return None;
        }

        let segments = [
            (outward, distance_to_outside + width),
            (side, height),
            ((outward + 2) % 4, distance_to_outside + width),
            ((side + 2) % 4, height),
        ];
        let mut plan = Vec::new();
        for (direction, count) in segments {
            plan.extend(std::iter::repeat_n(direction, count));
        }
        let mut planned_trail = HashSet::new();
        let mut has_exited = false;
        let mut previous = states[agent_id][STATE_DIRECTION] as usize;
        for (index, &direction) in plan.iter().enumerate() {
            if (direction + 4 - previous) % 4 == 2 {
                return None;
            }
            previous = direction;
            let (step_x, step_y) = DIRECTIONS[direction];
            x += step_x;
            y += step_y;
            if !world.inside(x, y) || world.trails[world.index(x, y)] == code {
                return None;
            }
            let is_owned = world.owner[world.index(x, y)] == code;
            if !is_owned {
                if !planned_trail.insert((x, y)) {
                    return None;
                }
                has_exited = true;
            } else if has_exited {
                return Some(plan[..=index].to_vec());
            }
        }
        None
    }
}

#[pyclass]
struct MultiplayerTrainingCore {
    world: MultiAgentCore,
    states: Vec<Vec<i64>>,
    agent_trails: Vec<Vec<(i32, i32)>>,
    bots: Vec<RustRectangleBot>,
    rng: FastRng,
    spawn_size: usize,
    opponents: usize,
    max_episode_steps: usize,
    kill_bonus: f64,
    aggressive_opponents: bool,
    steps: usize,
    peak_area: i64,
    solo_episode: bool,
    scenario_victim_id: Option<usize>,
}

#[pymethods]
impl MultiplayerTrainingCore {
    #[new]
    fn new(
        world_size: usize,
        opponents: usize,
        max_episode_steps: usize,
        kill_bonus: f64,
        aggressive_opponents: bool,
    ) -> PyResult<Self> {
        if world_size < 24 {
            return Err(PyValueError::new_err("world_size must be at least 24"));
        }
        if opponents > 47 {
            return Err(PyValueError::new_err("opponents cannot exceed 47"));
        }
        let agent_count = opponents + 1;
        Ok(Self {
            world: MultiAgentCore::new(world_size, world_size, 25, 43)?,
            states: vec![vec![0; AGENT_STATE_WIDTH]; agent_count],
            agent_trails: vec![Vec::new(); agent_count],
            bots: Vec::new(),
            rng: FastRng::new(0),
            spawn_size: 5,
            opponents,
            max_episode_steps,
            kill_bonus,
            aggressive_opponents,
            steps: 0,
            peak_area: 0,
            solo_episode: false,
            scenario_victim_id: None,
        })
    }

    fn reset<'py>(
        &mut self,
        py: Python<'py>,
        seed: u64,
        solo_episode: bool,
        combat_scenario: bool,
    ) -> (Bound<'py, PyBytes>, Bound<'py, PyBytes>, Vec<i64>) {
        self.world.owner.fill(0);
        self.world.trails.fill(0);
        self.rng = FastRng::new(seed);
        self.states.fill(vec![0; AGENT_STATE_WIDTH]);
        for trail in &mut self.agent_trails {
            trail.clear();
        }
        for agent_id in 0..self.states.len() {
            self.spawn_agent(agent_id);
        }
        self.bots = (1..=self.opponents)
            .map(|agent_id| {
                RustRectangleBot::new(
                    seed.wrapping_mul(101).wrapping_add(agent_id as u64),
                    self.aggressive_opponents && agent_id % 2 == 1,
                )
            })
            .collect();
        self.steps = 0;
        self.peak_area = self.spawn_size.pow(2) as i64;
        self.solo_episode = solo_episode;
        self.scenario_victim_id = None;
        if solo_episode {
            for agent_id in 1..self.states.len() {
                self.world
                    .kill_agent(agent_id, &mut self.states, &mut self.agent_trails);
                self.states[agent_id][STATE_RESPAWN_TICKS] = self.max_episode_steps as i64 + 10;
            }
        } else if self.opponents > 0 && combat_scenario {
            self.inject_vulnerable_trail();
        }
        let (grid, stats) = self.observation(py);
        (grid, stats, self.info((self.opponents + 1) as i64))
    }

    #[allow(clippy::type_complexity)]
    fn step<'py>(
        &mut self,
        py: Python<'py>,
        action: i32,
    ) -> PyResult<(
        Bound<'py, PyBytes>,
        Bound<'py, PyBytes>,
        f64,
        bool,
        bool,
        Vec<i64>,
    )> {
        if !(0..=2).contains(&action) {
            return Err(PyValueError::new_err("action must be between 0 and 2"));
        }
        let previous_area = self.states[0][STATE_AREA];
        let previous_kills = self.states[0][STATE_KILLS];

        for agent_id in 0..self.states.len() {
            if self.states[agent_id][STATE_ALIVE] == 0 {
                self.states[agent_id][STATE_RESPAWN_TICKS] -= 1;
                if self.states[agent_id][STATE_RESPAWN_TICKS] <= 0 {
                    self.spawn_agent(agent_id);
                }
            }
        }

        let mut actions = vec![-1; self.states.len()];
        actions[0] = action;
        if !self.solo_episode {
            for (agent_id, action_slot) in actions.iter_mut().enumerate().skip(1) {
                if self.scenario_victim_id == Some(agent_id) {
                    continue;
                }
                if self.states[agent_id][STATE_ALIVE] != 0 {
                    *action_slot = self.bots[agent_id - 1].act(&self.world, &self.states, agent_id);
                } else {
                    self.bots[agent_id - 1].reset();
                }
            }
        }
        self.world
            .advance(&mut self.states, &mut self.agent_trails, &actions);
        if self
            .scenario_victim_id
            .is_some_and(|agent_id| self.states[agent_id][STATE_ALIVE] == 0)
        {
            self.scenario_victim_id = None;
        }
        self.steps += 1;

        let learner_area = self.states[0][STATE_AREA];
        self.peak_area = self.peak_area.max(previous_area).max(learner_area);
        let area_delta = learner_area - previous_area;
        let new_kills = self.states[0][STATE_KILLS] - previous_kills;
        let mut reward = (area_delta as f64 / 100.0).clamp(-2.0, 5.0);
        reward += new_kills as f64 * self.kill_bonus;
        let alive = self.states[0][STATE_ALIVE] != 0;
        if alive {
            reward += 0.005 * learner_area as f64 / (self.world.rows * self.world.cols) as f64;
            if !self.agent_trails[0].is_empty() {
                reward -= 0.001;
                reward -= 0.0005 * self.agent_trails[0].len().saturating_sub(16) as f64;
            }
        }
        let terminated = !alive;
        let truncated = self.steps >= self.max_episode_steps;
        let rank = self.rank();
        if terminated {
            reward -= 1.0;
        } else if truncated && !self.solo_episode {
            reward += 1.0 - (rank - 1) as f64 / self.opponents.max(1) as f64;
        }
        let (grid, stats) = self.observation(py);
        Ok((
            grid,
            stats,
            reward,
            terminated,
            truncated,
            self.info(rank as i64),
        ))
    }

    #[getter]
    fn scenario_victim_id(&self) -> Option<usize> {
        self.scenario_victim_id
    }
}

impl MultiplayerTrainingCore {
    fn spawn_agent(&mut self, agent_id: usize) {
        let radius = self.spawn_size / 2;
        let clearance = radius + 6;
        let mut location = None;
        for _ in 0..500 {
            let x = self.rng.range(clearance, self.world.cols - clearance);
            let y = self.rng.range(clearance, self.world.rows - clearance);
            let clear = (y - clearance..=y + clearance).all(|row| {
                (x - clearance..=x + clearance)
                    .all(|col| self.world.owner[row * self.world.cols + col] == 0)
            });
            if clear {
                location = Some((x, y));
                break;
            }
        }
        let (x, y) = location.unwrap_or_else(|| {
            (
                self.rng.range(radius + 1, self.world.cols - radius - 1),
                self.rng.range(radius + 1, self.world.rows - radius - 1),
            )
        });
        let code = agent_id as u16 + 1;
        for row in y - radius..=y + radius {
            for col in x - radius..=x + radius {
                self.world.owner[row * self.world.cols + col] = code;
            }
        }
        for cell in &mut self.world.trails {
            if *cell == code {
                *cell = 0;
            }
        }
        let state = &mut self.states[agent_id];
        state[STATE_X] = x as i64;
        state[STATE_Y] = y as i64;
        state[STATE_HOME_X] = x as i64;
        state[STATE_HOME_Y] = y as i64;
        state[STATE_DIRECTION] = self.rng.range(0, 4) as i64;
        state[STATE_AREA] = self.spawn_size.pow(2) as i64;
        state[STATE_OUTSIDE_STEPS] = 0;
        state[STATE_ALIVE] = 1;
        state[STATE_RESPAWN_TICKS] = 0;
        self.agent_trails[agent_id].clear();
    }

    fn inject_vulnerable_trail(&mut self) {
        let learner = &self.states[0];
        let direction = learner[STATE_DIRECTION] as usize;
        let (forward_x, forward_y) = DIRECTIONS[direction];
        let right_x = -forward_y;
        let right_y = forward_x;
        let mut injected = Vec::new();
        for lateral in -3..=3 {
            let x = learner[STATE_X] as i32 + forward_x * 5 + right_x * lateral;
            let y = learner[STATE_Y] as i32 + forward_y * 5 + right_y * lateral;
            if self.world.inside(x, y) {
                let index = self.world.index(x, y);
                if self.world.owner[index] == 0 {
                    self.world.trails[index] = 2;
                    injected.push((x, y));
                }
            }
        }
        if !injected.is_empty() {
            self.agent_trails[1].extend(injected);
            self.scenario_victim_id = Some(1);
        }
    }

    fn observation<'py>(&mut self, py: Python<'py>) -> (Bound<'py, PyBytes>, Bound<'py, PyBytes>) {
        let plane = self.world.view_rows * self.world.view_cols;
        self.world.camera.resize(7 * plane, 0);
        self.world.camera.fill(0);
        self.world
            .render_agent(&self.states, &self.agent_trails, 0, true, 0);
        let stats = self.world.agent_stats(&self.states, &self.agent_trails, 0);
        (
            PyBytes::new(py, &self.world.camera),
            PyBytes::new(py, &MultiAgentCore::stats_bytes(&stats)),
        )
    }

    fn rank(&self) -> usize {
        let mut areas: Vec<i64> = self.states.iter().map(|state| state[STATE_AREA]).collect();
        areas.sort_unstable_by(|left, right| right.cmp(left));
        areas
            .iter()
            .position(|&area| area == self.states[0][STATE_AREA])
            .unwrap_or(self.opponents)
            + 1
    }

    fn info(&self, rank: i64) -> Vec<i64> {
        vec![
            self.states[0][STATE_AREA],
            self.peak_area,
            self.states[0][STATE_KILLS],
            self.states[0][STATE_DEATHS],
            self.states[0][STATE_CAPTURES],
            rank,
            self.agent_trails[0].len() as i64,
            i64::from(self.solo_episode),
        ]
    }
}

#[pymodule]
fn _rust_core(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_class::<TilemanCore>()?;
    module.add_class::<MultiAgentCore>()?;
    module.add_class::<MultiplayerTrainingCore>()?;
    Ok(())
}

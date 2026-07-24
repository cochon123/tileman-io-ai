export const EMPTY = 0;
export const OWNED = 1;
export const TRAIL = 2;

export const DIRECTIONS = Object.freeze({
  up: { x: 0, y: -1, opposite: "down" },
  right: { x: 1, y: 0, opposite: "left" },
  down: { x: 0, y: 1, opposite: "up" },
  left: { x: -1, y: 0, opposite: "right" },
});

export class TilemanEnv {
  constructor({ cols = 60, rows = 40, spawnSize = 5 } = {}) {
    this.cols = cols;
    this.rows = rows;
    this.spawnSize = spawnSize;
    this.bestArea = 0;
    this.reset();
  }

  index(x, y) { return y * this.cols + x; }
  cell(x, y) { return this.grid[this.index(x, y)]; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.cols && y < this.rows; }

  reset() {
    this.grid = new Uint8Array(this.cols * this.rows);
    const cx = Math.floor(this.cols / 2);
    const cy = Math.floor(this.rows / 2);
    const radius = Math.floor(this.spawnSize / 2);
    for (let y = cy - radius; y <= cy + radius; y += 1) {
      for (let x = cx - radius; x <= cx + radius; x += 1) this.grid[this.index(x, y)] = OWNED;
    }
    this.player = { x: cx, y: cy, direction: "right" };
    this.trail = [];
    this.steps = 0;
    this.captures = 0;
    this.totalReward = 0;
    this.terminated = false;
    this.deathReason = "";
    this.area = this.spawnSize ** 2;
    this.bestArea = Math.max(this.bestArea, this.area);
    return this.getObservation();
  }

  step(action = this.player.direction) {
    if (this.terminated) return { observation: this.getObservation(), reward: 0, terminated: true, info: { reason: this.deathReason } };
    const requested = DIRECTIONS[action] ? action : this.player.direction;
    if (requested !== DIRECTIONS[this.player.direction].opposite) this.player.direction = requested;

    const vector = DIRECTIONS[this.player.direction];
    const nx = this.player.x + vector.x;
    const ny = this.player.y + vector.y;
    this.steps += 1;
    let reward = -0.0001;
    let captured = 0;

    if (!this.inside(nx, ny)) return this.end("Hit the map boundary", -1);
    const target = this.cell(nx, ny);
    if (target === TRAIL) return this.end("Crossed its own trail", -1);

    this.player.x = nx;
    this.player.y = ny;
    if (target === EMPTY) {
      this.grid[this.index(nx, ny)] = TRAIL;
      this.trail.push(this.index(nx, ny));
      reward -= 0.002;
      reward -= 0.001 * Math.max(0, this.trail.length - 12);
    } else if (target === OWNED && this.trail.length > 0) {
      captured = this.captureEnclosedArea();
      this.captures += 1;
      reward += captured / 100;
    }

    this.totalReward += reward;
    return {
      observation: this.getObservation(), reward, terminated: false,
      info: { captured, area: this.area, coverage: this.area / this.grid.length },
    };
  }

  end(reason, penalty) {
    this.terminated = true;
    this.deathReason = reason;
    this.totalReward += penalty;
    return { observation: this.getObservation(), reward: penalty, terminated: true, info: { reason } };
  }

  captureEnclosedArea() {
    for (const index of this.trail) this.grid[index] = OWNED;
    const reachable = new Uint8Array(this.grid.length);
    const queue = new Int32Array(this.grid.length);
    let head = 0;
    let tail = 0;
    const enqueue = (x, y) => {
      if (!this.inside(x, y)) return;
      const index = this.index(x, y);
      if (reachable[index] || this.grid[index] !== EMPTY) return;
      reachable[index] = 1;
      queue[tail++] = index;
    };

    for (let x = 0; x < this.cols; x += 1) { enqueue(x, 0); enqueue(x, this.rows - 1); }
    for (let y = 1; y < this.rows - 1; y += 1) { enqueue(0, y); enqueue(this.cols - 1, y); }
    while (head < tail) {
      const index = queue[head++];
      const x = index % this.cols;
      const y = Math.floor(index / this.cols);
      enqueue(x + 1, y); enqueue(x - 1, y); enqueue(x, y + 1); enqueue(x, y - 1);
    }

    let captured = this.trail.length;
    for (let index = 0; index < this.grid.length; index += 1) {
      if (this.grid[index] === EMPTY && !reachable[index]) {
        this.grid[index] = OWNED;
        captured += 1;
      }
    }
    this.trail = [];
    this.area += captured;
    this.bestArea = Math.max(this.bestArea, this.area);
    return captured;
  }

  getObservation() {
    return {
      grid: this.grid.slice(),
      shape: [this.rows, this.cols],
      player: { ...this.player },
      trailLength: this.trail.length,
      area: this.area,
      steps: this.steps,
    };
  }
}

export const W = 72,
  H = 48,
  LIMIT = 900;
const N = W * H,
  dx = [0, 1, 0, -1],
  dy = [-1, 0, 1, 0];
export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Flood from the rim. Only the closing player's own land blocks water.
function capture(owner, trail, id) {
  const seen = new Uint8Array(N),
    queue = new Uint16Array(N);
  let end = 0;
  function push(i) {
    if (!seen[i] && owner[i] !== id) {
      seen[i] = 1;
      queue[end++] = i;
    }
  }
  for (let i = 0; i < N; i++) {
    if (trail[i] === id) {
      owner[i] = id;
      trail[i] = 0;
    }
  }
  for (let x = 0; x < W; x++) {
    push(x);
    push(N - W + x);
  }
  for (let y = 0; y < N; y += W) {
    push(y);
    push(y + W - 1);
  }
  for (let j = 0; j < end; j++) {
    const i = queue[j];
    if (i % W) push(i - 1);
    if (i % W < W - 1) push(i + 1);
    if (i >= W) push(i - W);
    if (i < N - W) push(i + W);
  }
  for (let i = 0; i < N; i++) if (!seen[i]) owner[i] = id;
}

export class Game {
  constructor(factories, seed) {
    if (factories.length > 8) throw new RangeError("At most eight seats");
    // Keep the original six-seat layout and random sequence for past seeds.
    const columns = factories.length > 6 ? 4 : 3;
    const width = W / columns;
    const margin = Math.floor(width * 0.3);
    const rng = random(seed);
    this.tick = 0;
    this.owner = new Uint8Array(N);
    this.trail = new Uint8Array(N);
    this.players = factories.map((factory, i) => {
      const x =
          margin +
          (i % columns) * width +
          Math.floor(rng() * (width - 2 * margin)),
        y = 7 + Math.floor(i / columns) * 24 + Math.floor(rng() * 10);
      for (let k = y - 2; k <= y + 2; k++)
        this.owner.fill(i + 1, k * W + x - 2, k * W + x + 3);
      return {
        id: i + 1,
        x,
        y,
        dir: Math.floor(rng() * 4),
        area: 25,
        peak: 25,
        kills: 0,
        alive: true,
        steps: 0,
        out: 0,
      };
    });
    this.bots = factories.map((factory, i) =>
      factory(random(seed ^ Math.imul(i + 1, 2654435761))),
    );
  }
  get done() {
    return (
      this.tick >= LIMIT || this.players.filter((p) => p.alive).length <= 1
    );
  }
  step() {
    if (this.done) return;
    const { players, owner, trail, tick } = this;
    const active = players.filter((p) => p.alive);
    const moves = active.map((p) => {
      const copy = players.map((q) => ({ ...q }));
      const dir = this.bots[p.id - 1]({
        me: copy[p.id - 1],
        players: copy,
        owner: owner.slice(),
        trail: trail.slice(),
        tick,
      });
      if (!Number.isInteger(dir) || dir < 0 || dir > 3)
        throw Error("Invalid direction " + dir);
      return dir === (p.dir + 2) % 4 ? p.dir : dir;
    });
    this.tick++;
    active.forEach((p, j) => {
      p.steps++;
      p.dir = moves[j];
      p.x += dx[p.dir];
      p.y += dy[p.dir];
      const hit = trail[p.y * W + p.x];
      if (p.x < 0 || p.y < 0 || p.x >= W || p.y >= H || hit === p.id)
        p.alive = false;
      else if (hit) {
        players[hit - 1].alive = false;
        p.kills++;
      }
    });
    for (const p of active)
      if (active.some((q) => q !== p && q.x === p.x && q.y === p.y))
        p.alive = false;
    for (const p of active)
      if (!p.alive) {
        for (let i = 0; i < N; i++) {
          if (owner[i] === p.id) owner[i] = 0;
          if (trail[i] === p.id) trail[i] = 0;
        }
        p.area = 0;
      }
    for (const p of active)
      if (p.alive) {
        const i = p.y * W + p.x;
        if (owner[i] === p.id) {
          if (p.out) capture(owner, trail, p.id);
          p.out = 0;
        } else {
          trail[i] = p.id;
          p.out++;
        }
        p.area = 0;
      }
    for (let i = 0; i < N; i++) if (owner[i]) players[owner[i] - 1].area++;
    for (const p of active) p.peak = Math.max(p.peak, p.area);
  }
}
export function rank(a, b) {
  return (
    b.alive - a.alive ||
    b.steps - a.steps ||
    b.area - a.area ||
    b.peak - a.peak ||
    b.kills - a.kills
  );
}
export function play(factories, seed) {
  const game = new Game(factories, seed);
  while (!game.done) game.step();
  return game.players.slice().sort(rank);
}

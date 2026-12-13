import { W, H } from "../game.js";
const dx = [0, 1, 0, -1],
  dy = [-1, 0, 1, 0],
  N = W * H;
export default function factory(rng) {
  let plan = [];
  function home(p, owner, trail, players) {
    const seen = new Uint8Array(N * 4),
      queue = new Int32Array(N * 4),
      first = new Int8Array(N * 4);
    let head = 0,
      tail = 0;
    const start = (p.y * W + p.x) * 4 + p.dir;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const state = queue[head++],
        cell = state >> 2,
        d = state & 3,
        x = cell % W,
        y = (cell / W) | 0;
      for (const nd of [d, (d + 1) & 3, (d + 3) & 3]) {
        const a = x + dx[nd],
          b = y + dy[nd],
          i = b * W + a;
        if (a < 0 || a >= W || b < 0 || b >= H || trail[i] === p.id) continue;
        let danger = false;
        for (const q of players)
          if (
            q.alive &&
            q.id !== p.id &&
            Math.abs(q.x - a) + Math.abs(q.y - b) <= 1
          ) {
            danger = true;
            break;
          }
        if (danger) continue;
        const f = state === start ? nd : first[state],
          s = i * 4 + nd;
        if (owner[i] === p.id) return f;
        if (!seen[s]) {
          seen[s] = 1;
          first[s] = f;
          queue[tail++] = s;
        }
      }
    }
    return -1;
  }
  function choose(p, owner, trail, players) {
    let best = -1e9,
      bestPath = null;
    for (let d = 0; d < 4; d++) {
      if (d === ((p.dir + 2) & 3)) continue;
      for (const side of [1, 3])
        for (const depth of [3, 5])
          for (const width of [3, 5, 7, 9, 12]) {
            const path = [],
              cells = [],
              used = new Set();
            let x = p.x,
              y = p.y,
              invalid = false,
              exited = false,
              lead = 0;
            const add = (dir) => {
              x += dx[dir];
              y += dy[dir];
              const i = y * W + x;
              if (
                x < 1 ||
                x >= W - 1 ||
                y < 1 ||
                y >= H - 1 ||
                trail[i] === p.id ||
                used.has(i)
              ) {
                invalid = true;
                return;
              }
              if (owner[i] !== p.id) {
                exited = true;
                used.add(i);
                cells.push(i);
              }
              path.push(dir);
            };
            // Travel to the edge of the current territory.
            while (!invalid && !exited && lead++ < 35) add(d);
            if (invalid || !exited) continue;
            for (let k = 1; k < depth && !invalid; k++) add(d);
            const sd = (d + side) & 3;
            for (let k = 0; k < width && !invalid; k++) add(sd);
            const back = (d + 2) & 3;
            for (let k = 0; k < depth + 15 && !invalid; k++) {
              add(back);
              if (!invalid && owner[y * W + x] === p.id) break;
            }
            if (invalid || owner[y * W + x] !== p.id) continue;
            let risk = 0;
            for (const q of players)
              if (q.alive && q.id !== p.id) {
                let min = 100;
                for (const i of cells) {
                  const dist =
                    Math.abs(q.x - (i % W)) + Math.abs(q.y - ((i / W) | 0));
                  if (dist < min) min = dist;
                }
                if (min < 4) risk += 150;
                else if (min < 8) risk += (8 - min) * 10;
                else if (min < 15) risk += (15 - min) * 1.5;
              }
            const score =
              depth * width * 1.3 - path.length * 1.1 - risk + rng() * 0.15;
            if (score > best) {
              best = score;
              bestPath = path;
            }
          }
    }
    return bestPath;
  }
  return ({ me: p, players, owner, trail, tick }) => {
    const enemies = players.filter((q) => q.alive && q.id !== p.id);
    if (plan.length) {
      const d = plan[0],
        x = p.x + dx[d],
        y = p.y + dy[d],
        i = y * W + x;
      let unsafe =
        x < 0 ||
        x >= W ||
        y < 0 ||
        y >= H ||
        trail[i] === p.id ||
        d === ((p.dir + 2) & 3);
      for (const q of enemies) {
        const dist = Math.abs(q.x - x) + Math.abs(q.y - y);
        if (dist <= 2) unsafe = true;
        if (p.out && dist <= 4) unsafe = true;
      }
      if (unsafe) plan = [];
    }
    if (!plan.length && p.out) {
      const d = home(p, owner, trail, enemies);
      if (d >= 0) return d;
    }
    if (!p.out && (p.area >= 300 || (tick > 700 && p.area >= 200))) {
      plan = [];
      for (const d of [(p.dir + 1) & 3, p.dir, (p.dir + 3) & 3]) {
        const x = p.x + dx[d],
          y = p.y + dy[d],
          i = y * W + x;
        if (x < 0 || x >= W || y < 0 || y >= H || owner[i] !== p.id) continue;
        if (enemies.some((q) => Math.abs(q.x - x) + Math.abs(q.y - y) <= 2))
          continue;
        return d;
      }
    }
    if (!plan.length && !p.out) plan = choose(p, owner, trail, enemies) || [];
    if (plan.length) return plan.shift();
    let best = -1e9,
      dir = p.dir;
    for (const d of [p.dir, (p.dir + 1) & 3, (p.dir + 3) & 3]) {
      const x = p.x + dx[d],
        y = p.y + dy[d],
        i = y * W + x;
      if (x < 0 || x >= W || y < 0 || y >= H || trail[i] === p.id) continue;
      let score = owner[i] === p.id ? 10 : 0;
      for (const q of enemies) {
        const dist = Math.abs(q.x - x) + Math.abs(q.y - y);
        if (dist <= 2) score -= 100;
        else score += Math.min(dist, 15) * 0.03;
      }
      score += rng() * 0.1;
      if (score > best) {
        best = score;
        dir = d;
      }
    }
    return dir;
  };
}

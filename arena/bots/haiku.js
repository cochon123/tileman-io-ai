// Haiku 5.5 competition bot.
// Stateless one-ply planner: each move scores the three legal headings
// (reversal is never legal) by survival room, kills on foreign trails,
// enclosure gain when closing a loop on own land, distance home once the
// trail gets long, and head-on collision risk with nearby heads.

export default function factory(rng, { W, H, LIMIT, count }) {
  const N = W * H;
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];
  const ROOM_CAP = 160;
  const OUT_SOFT = 14;
  const HOME_LIMIT = 60;
  const KILL_W = 300;
  const CAPTURE_W = 1.2;
  const RISK_W = 25;
  const OUT_W = 0.6;
  const HOME_W = 4;

  const seen = new Uint32Array(N);
  const dist = new Int32Array(N);
  const queue = new Int32Array(N);
  let stamp = 0;

  // Per-call view of the board, set at the top of each move.
  let owner = null;
  let trail = null;
  let id = 0;

  // Neighbour of cell i in direction k (0 up, 1 right, 2 down, 3 left), or -1.
  function nb(i, k) {
    const x = i % W;
    if (k === 0) return i >= W ? i - W : -1;
    if (k === 1) return x < W - 1 ? i + 1 : -1;
    if (k === 2) return i < N - W ? i + W : -1;
    return x > 0 ? i - 1 : -1;
  }

  // Free cells (no trail) reachable from start, counted up to ROOM_CAP.
  function room(start) {
    stamp++;
    let head = 0,
      tail = 0;
    queue[tail++] = start;
    seen[start] = stamp;
    while (head < tail && tail < ROOM_CAP) {
      const i = queue[head++];
      for (let k = 0; k < 4; k++) {
        const j = nb(i, k);
        if (j >= 0 && seen[j] !== stamp && trail[j] === 0) {
          seen[j] = stamp;
          queue[tail++] = j;
          if (tail >= ROOM_CAP) break;
        }
      }
    }
    return tail;
  }

  // Steps from start to the nearest own land, through anything except own trail.
  function homeDist(start) {
    if (owner[start] === id) return 0;
    stamp++;
    let head = 0,
      tail = 0;
    queue[tail++] = start;
    seen[start] = stamp;
    dist[start] = 0;
    while (head < tail) {
      const i = queue[head++];
      if (dist[i] >= HOME_LIMIT) break;
      for (let k = 0; k < 4; k++) {
        const j = nb(i, k);
        if (j < 0 || seen[j] === stamp || trail[j] === id) continue;
        seen[j] = stamp;
        dist[j] = dist[i] + 1;
        if (owner[j] === id) return dist[j];
        queue[tail++] = j;
      }
    }
    return HOME_LIMIT;
  }

  // Land owned after closing a loop on cell t, mirroring the engine's capture:
  // flood from the rim across everything not already ours; the rest becomes ours.
  function enclosedLand(t) {
    stamp++;
    const blocked = (i) => i === t || owner[i] === id || trail[i] === id;
    let head = 0,
      tail = 0;
    const seed = (r) => {
      if (seen[r] !== stamp && !blocked(r)) {
        seen[r] = stamp;
        queue[tail++] = r;
      }
    };
    for (let x = 0; x < W; x++) {
      seed(x);
      seed(N - W + x);
    }
    for (let y = 0; y < N; y += W) {
      seed(y);
      seed(y + W - 1);
    }
    while (head < tail) {
      const i = queue[head++];
      for (let k = 0; k < 4; k++) {
        const j = nb(i, k);
        if (j >= 0 && seen[j] !== stamp && !blocked(j)) {
          seen[j] = stamp;
          queue[tail++] = j;
        }
      }
    }
    return N - tail;
  }

  return function ({ me, players, owner: board, trail: lines, tick }) {
    owner = board;
    trail = lines;
    id = me.id;
    const { x, y, dir: d, out } = me;

    let best = -Infinity;
    let pick = d;
    for (const c of [d, (d + 1) & 3, (d + 3) & 3]) {
      const nx = x + DX[c];
      const ny = y + DY[c];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const t = ny * W + nx;
      if (trail[t] === id) continue;

      let s = 0;
      // Cutting a foreign trail eliminates its owner; the cutter survives.
      if (trail[t]) s += KILL_W;

      // Another head could step onto t on the same tick: head-on collisions kill both.
      for (const q of players) {
        if (!q.alive || q.id === id) continue;
        if (Math.abs(q.x - nx) + Math.abs(q.y - ny) <= 1) s -= RISK_W;
      }

      s += room(t);

      if (out > 0) {
        if (owner[t] === id) s += CAPTURE_W * (enclosedLand(t) - me.area);
        s -= OUT_W * out;
        if (out >= OUT_SOFT) s -= HOME_W * homeDist(t);
      }

      s += rng() * 0.01;
      if (s > best) {
        best = s;
        pick = c;
      }
    }
    return pick;
  };
}

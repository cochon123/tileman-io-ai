// Rectangle expeditions with safety-first return routing.
// Leaves home on a three-leg loop (out, sideways, back) when the route has room
// and no enemy head is close. Once out, it aborts to the shortest return path
// whenever an enemy gets close to the trail (losing the trail kills the owner
// and wipes all of their land).
const P = { L: 4, S: 3, threat: 7, minNear: 9, G: 2 };
const DX = [0, 1, 0, -1],
  DY = [-1, 0, 1, 0];

export default function factory(rng, { W, H, walls }) {
  const N = W * H;
  const dist = new Int16Array(N),
    queue = new Int16Array(N);
  let legs = []; // [dir, remainingSteps][] for the current expedition

  const man = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

  // Free cells (not walls, not ours) in a direction, starting after (a,b).
  function runFree(owner, id, a, b, dir, limit) {
    let r = 0;
    for (let k = 0; k < limit; k++) {
      a += DX[dir];
      b += DY[dir];
      if (a < 0 || b < 0 || a >= W || b >= H) break;
      const i = b * W + a;
      if (walls[i] || owner[i] === id) break;
      r++;
    }
    return r;
  }

  return ({ me, players, owner, trail }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir;
    const en = players.filter((p) => p.alive && p.id !== id);
    const eDist = (a, b) => {
      let m = 1e9;
      for (const e of en) m = Math.min(m, man(e.x, e.y, a, b));
      return m;
    };

    // Shortest distance to our land through passable cells (not walls, not our trail).
    dist.fill(-1);
    let h = 0,
      t = 0;
    for (let i = 0; i < N; i++)
      if (owner[i] === id) {
        dist[i] = 0;
        queue[t++] = i;
      }
    while (h < t) {
      const i = queue[h++],
        cx = i % W,
        nd = dist[i] + 1;
      if (cx > 0 && dist[i - 1] < 0 && !walls[i - 1] && trail[i - 1] !== id) {
        dist[i - 1] = nd;
        queue[t++] = i - 1;
      }
      if (
        cx < W - 1 &&
        dist[i + 1] < 0 &&
        !walls[i + 1] &&
        trail[i + 1] !== id
      ) {
        dist[i + 1] = nd;
        queue[t++] = i + 1;
      }
      if (i >= W && dist[i - W] < 0 && !walls[i - W] && trail[i - W] !== id) {
        dist[i - W] = nd;
        queue[t++] = i - W;
      }
      if (
        i < N - W &&
        dist[i + W] < 0 &&
        !walls[i + W] &&
        trail[i + W] !== id
      ) {
        dist[i + W] = nd;
        queue[t++] = i + W;
      }
    }

    const home = owner[y * W + x] === id;
    const cands = [];
    for (const dir of [d, (d + 1) % 4, (d + 3) % 4]) {
      const a = x + DX[dir],
        b = y + DY[dir];
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const c = b * W + a;
      if (walls[c] || trail[c] === id) continue;
      cands.push({
        dir,
        a,
        b,
        c,
        near: eDist(a, b),
        dh: dist[c] < 0 ? 1e4 : dist[c],
        isHome: owner[c] === id,
        victim: trail[c] !== 0 && trail[c] !== id,
      });
    }
    if (!cands.length) return d;

    // How close can an enemy get to any of our trail cells?
    let threat = 1e9;
    if (me.out && en.length) {
      for (let i = 0; i < N; i++)
        if (trail[i] === id) {
          const tx = i % W,
            ty = (i / W) | 0;
          for (const e of en) threat = Math.min(threat, man(e.x, e.y, tx, ty));
        }
    }
    if (me.out && threat <= P.threat) legs = [];

    // Start a new expedition from home if there is room and no enemy close.
    if (home && !legs.length) {
      let best = null,
        bs = -1e9;
      for (const o of cands) {
        if (o.isHome || o.near < P.minNear) continue;
        const r = 1 + runFree(owner, id, o.a, o.b, o.dir, 11);
        const s1 = runFree(owner, id, o.a, o.b, (o.dir + 1) % 4, 10);
        const s2 = runFree(owner, id, o.a, o.b, (o.dir + 3) % 4, 10);
        const side = Math.max(s1, s2);
        if (r < 3 || side < 2) continue;
        const sc = Math.min(r, 10) * 2 + Math.min(side, 8) + Math.min(o.near, 8);
        if (sc > bs) {
          bs = sc;
          best = { o, r, s1, s2 };
        }
      }
      if (best) {
        const o = best.o;
        const L = Math.min(best.r, P.L + Math.max(0, Math.floor((best.o.near - P.minNear) / P.G)), 7);
        const sideDir = best.s1 >= best.s2 ? (o.dir + 1) % 4 : (o.dir + 3) % 4;
        const S = Math.max(2, Math.min(Math.max(best.s1, best.s2), P.S));
        legs = [
          [o.dir, L],
          [sideDir, S],
          [(o.dir + 2) % 4, L],
        ];
      }
    }

    let pick = null;
    if (legs.length) {
      const o = cands.find((c) => c.dir === legs[0][0]);
      if (o && o.near >= 2) {
        pick = o;
        if (--legs[0][1] === 0) legs.shift();
      } else legs = [];
    }

    if (!pick) {
      let bestScore = -1e18;
      for (const o of cands) {
        let s = 0;
        if (o.near <= 1) s -= 5000;
        else if (o.near <= 4) s -= (5 - o.near) * 120;
        if (o.victim) s += 200;
        if (me.out) {
          s -= Math.min(o.dh, 500) * 10;
          // keep the trail away from enemy heads: an enemy stepping on it kills us
          if (o.dir === d) s += 2;
        } else if (o.isHome) {
          s += runFree(owner, id, o.a, o.b, o.dir, 12) * 3;
        } else {
          s -= 200; // do not start spikes outside the expedition planner
        }
        if (o.dir === d) s += 1;
        s += rng() * 0.1;
        if (s > bestScore) {
          bestScore = s;
          pick = o;
        }
      }
    }
    return pick.dir;
  };
}

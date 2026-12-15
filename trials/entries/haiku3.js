// haiku3: rectangle-loop expeditions with per-tick safety, return-path BFS and enemy-trail hunting.
export default function factory(rng, { W, H, walls }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const dist = new Int16Array(N);
  const queue = new Int32Array(N);
  const MAX_OUT = 6,
    MAX_SIDE = 3,
    MIN_AREA = 8,
    HUNT_MIN_AREA = 12;
  let plan = null;

  return ({ me, players, owner, trail }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir;
    const enemies = players.filter((p) => p.alive && p.id !== id);
    const idx = (a, b) => b * W + a;
    const inb = (a, b) => a >= 0 && b >= 0 && a < W && b < H;
    const free = (a, b) =>
      inb(a, b) && !walls[idx(a, b)] && trail[idx(a, b)] !== id;
    const mine = (a, b) => owner[idx(a, b)] === id;
    const risk = (a, b) => {
      let r = 0;
      for (const e of enemies) {
        const m = Math.abs(e.x - a) + Math.abs(e.y - b);
        if (m === 0) r += 5000;
        else if (m === 1) r += 800;
        else if (m === 2) r += 60;
      }
      return r;
    };

    if (!me.out) plan = null;

    // Expedition planner: leave from (x,y) heading o, go out, sweep sideways, then return home.
    const planFrom = (o) => {
      let a = x,
        b = y,
        Lr = 0;
      while (Lr < MAX_OUT) {
        const na = a + DX[o],
          nb = b + DY[o];
        if (!free(na, nb) || mine(na, nb)) break;
        a = na;
        b = nb;
        Lr++;
      }
      if (Lr < 2) return null;
      let best = null;
      for (const s of [(o + 1) % 4, (o + 3) % 4]) {
        let a2 = a,
          b2 = b,
          Wd = 0;
        while (Wd < MAX_SIDE) {
          const na = a2 + DX[s],
            nb = b2 + DY[s];
          if (!free(na, nb) || mine(na, nb)) break;
          a2 = na;
          b2 = nb;
          Wd++;
        }
        if (Wd < 2) continue;
        let near = 0;
        for (const e of enemies) {
          const m = Math.abs(e.x - x) + Math.abs(e.y - y);
          if (m < Lr + Wd + 3) near++;
        }
        const value = (Lr * Wd) / (1 + near);
        if (!best || value > best.value) best = { o, s, L: Lr, Wd, value };
      }
      return best;
    };

    // Trail-hunting: step onto an enemy's trail if it is worth killing.
    const huntDir = () => {
      let bestK = -1,
        bestA = HUNT_MIN_AREA - 1;
      for (const k of [d, (d + 1) % 4, (d + 3) % 4]) {
        const a = x + DX[k],
          b = y + DY[k];
        if (!inb(a, b) || walls[idx(a, b)] || trail[idx(a, b)] === id) continue;
        const v = trail[idx(a, b)];
        if (!v || v === id) continue;
        const victim = players[v - 1];
        if (!victim || !victim.alive) continue;
        if (victim.area > bestA && risk(a, b) < 800) {
          bestA = victim.area;
          bestK = k;
        }
      }
      return bestK;
    };

    let move = -1;
    if (me.out) {
      // BFS distance from home land through non-trail, non-wall cells.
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
          cy = (i / W) | 0,
          nd = dist[i] + 1;
        const nbrs = [
          cx > 0 ? i - 1 : -1,
          cx < W - 1 ? i + 1 : -1,
          cy > 0 ? i - W : -1,
          cy < H - 1 ? i + W : -1,
        ];
        for (const n of nbrs) {
          if (n < 0 || dist[n] >= 0 || walls[n] || trail[n] === id) continue;
          dist[n] = nd;
          queue[t++] = n;
        }
      }

      move = huntDir();
      if (move >= 0) plan = null;

      if (move < 0 && plan) {
        const want = plan.leg === 0 ? plan.o : plan.leg === 1 ? plan.s : -1;
        if (want < 0) plan = null;
        else {
          const a = x + DX[want],
            b = y + DY[want];
          if (free(a, b) && risk(a, b) < 800) {
            move = want;
            plan.step++;
            const len = plan.leg === 0 ? plan.L : plan.Wd;
            if (plan.step >= len) {
              plan.leg++;
              plan.step = 0;
            }
          } else plan = null;
        }
      }

      if (move < 0) {
        let bestS = -Infinity;
        for (const k of [d, (d + 1) % 4, (d + 3) % 4]) {
          const a = x + DX[k],
            b = y + DY[k];
          if (!free(a, b)) continue;
          const dv = dist[idx(a, b)];
          let s = dv < 0 ? -1e5 : -dv * 10;
          s -= risk(a, b);
          if (k === d) s += 3;
          s += rng() * 0.1;
          if (s > bestS) {
            bestS = s;
            move = k;
          }
        }
      }
    } else {
      // On home land: start an expedition if one is worth it, otherwise keep walking home land.
      let bestExp = null;
      for (const k of [d, (d + 1) % 4, (d + 3) % 4]) {
        const a = x + DX[k],
          b = y + DY[k];
        if (!free(a, b) || mine(a, b) || risk(a, b) >= 800) continue;
        const ex = planFrom(k);
        if (ex && (!bestExp || ex.value > bestExp.value)) bestExp = ex;
      }
      if (bestExp && bestExp.value >= MIN_AREA) {
        move = bestExp.o;
        plan = { o: bestExp.o, s: bestExp.s, L: bestExp.L, Wd: bestExp.Wd, leg: 0, step: 1 };
      } else {
        let bestS = -Infinity;
        for (const k of [d, (d + 1) % 4, (d + 3) % 4]) {
          const a = x + DX[k],
            b = y + DY[k];
          if (!free(a, b)) continue;
          let s = mine(a, b) ? 10 : 0;
          if (k === d) s += 2;
          s -= risk(a, b);
          s += rng() * 0.1;
          if (s > bestS) {
            bestS = s;
            move = k;
          }
        }
        if (bestExp && move >= 0 && !mine(x + DX[move], y + DY[move])) {
          // only leaving options remain, take the expedition
          move = bestExp.o;
          plan = { o: bestExp.o, s: bestExp.s, L: bestExp.L, Wd: bestExp.Wd, leg: 0, step: 1 };
        }
      }
    }

    if (move < 0) return d;
    return move;
  };
}

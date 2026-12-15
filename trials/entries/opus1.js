// Loop planner: plans rectangular sorties whose closing time beats every
// rival's BFS distance to the trail, re-checks each tick, retreats on threat,
// and cuts exposed rival trails when adjacent.
export default function factory(rng, { W, H, LIMIT, walls }) {
  const N = W * H,
    DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0],
    INF = 30000;
  const ed = new Int16Array(N),
    hd = new Int16Array(N),
    q = new Int32Array(N),
    stamp = new Int32Array(N),
    pre = new Float32Array((W + 1) * (H + 1));
  let stampId = 1;
  const PLAN_M = 3,
    EXEC_M = 1,
    MAXL1 = 18,
    MAXL2 = 16;
  const LENS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18];
  let plan = null,
    pi = 0;

  const blk = new Uint8Array(N);
  function bfs(dist, seeds, block) {
    dist.fill(INF);
    let h = 0,
      t = 0;
    for (const s of seeds) {
      if (dist[s] !== 0) {
        dist[s] = 0;
        q[t++] = s;
      }
    }
    while (h < t) {
      const i = q[h++],
        x = i % W,
        nd = dist[i] + 1;
      if (x > 0 && dist[i - 1] > nd && !block[i - 1]) {
        dist[i - 1] = nd;
        q[t++] = i - 1;
      }
      if (x < W - 1 && dist[i + 1] > nd && !block[i + 1]) {
        dist[i + 1] = nd;
        q[t++] = i + 1;
      }
      if (i >= W && dist[i - W] > nd && !block[i - W]) {
        dist[i - W] = nd;
        q[t++] = i - W;
      }
      if (i < N - W && dist[i + W] > nd && !block[i + W]) {
        dist[i + W] = nd;
        q[t++] = i + W;
      }
    }
  }

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir;
    const enemies = players.filter((p) => p.alive && p.id !== id);
    bfs(
      ed,
      enemies.map((e) => e.y * W + e.x),
      walls,
    );
    const myTrail = [];
    let trailMin = INF;
    if (me.out)
      for (let i = 0; i < N; i++)
        if (trail[i] === id) {
          myTrail.push(i);
          if (ed[i] < trailMin) trailMin = ed[i];
        }
    if (me.out) {
      const homeSeeds = [];
      for (let i = 0; i < N; i++) if (owner[i] === id) homeSeeds.push(i);
      for (let i = 0; i < N; i++) blk[i] = walls[i] || trail[i] === id ? 1 : 0;
      bfs(hd, homeSeeds, blk);
    }

    const inb = (a, b) => a >= 0 && b >= 0 && a < W && b < H;
    // head-on risk at cell (a,b) next tick
    const headRisk = (a, b) => {
      let r = 0;
      for (const e of enemies) {
        const m = Math.abs(e.x - a) + Math.abs(e.y - b);
        if (m === 1 && !(a === e.x - DX[e.dir] && b === e.y - DY[e.dir])) r++;
      }
      return r;
    };
    const options = [];
    for (const k of [d, (d + 1) % 4, (d + 3) % 4]) {
      const a = x + DX[k],
        b = y + DY[k];
      if (!inb(a, b)) continue;
      const c = b * W + a;
      if (walls[c] || trail[c] === id) continue;
      options.push({ k, a, b, c, risk: headRisk(a, b) });
    }
    if (!options.length) return d;

    // Simulate a direction list from the current head; returns null if invalid.
    function simulate(dirs, from, margin, out0) {
      stampId++;
      let cx = x,
        cy = y,
        out = out0,
        minE = out0 ? trailMin : INF,
        x0 = INF,
        x1 = -1,
        y0 = INF,
        y1 = -1,
        T = 0,
        prev = d;
      for (let j = from; j < dirs.length; j++) {
        const k = dirs[j];
        if (k === (prev + 2) % 4) return null;
        prev = k;
        cx += DX[k];
        cy += DY[k];
        T++;
        if (!inb(cx, cy)) return null;
        const c = cy * W + cx;
        if (walls[c] || trail[c] === id || stamp[c] === stampId) return null;
        if (owner[c] === id) {
          if (out) return { T, minE, x0, x1, y0, y1, closed: true, len: j + 1 };
          continue;
        }
        out = true;
        stamp[c] = stampId;
        if (ed[c] < minE) minE = ed[c];
        if (ed[c] <= T) return null;
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy;
        if (cy > y1) y1 = cy;
      }
      return null;
    }

    const choose = (k) => {
      return k;
    };

    // 1. Cut an adjacent rival trail if it is not suicidal.
    for (const o of options) {
      const v = trail[o.c];
      if (v && v !== id && o.risk === 0) {
        plan = null;
        return choose(o.k);
      }
    }

    // 2. Continue the current plan if still safe.
    if (plan) {
      const r = simulate(plan, pi, EXEC_M, !!me.out);
      if (
        r &&
        r.minE - r.T >= EXEC_M &&
        headRisk(x + DX[plan[pi]], y + DY[plan[pi]]) === 0
      ) {
        return choose(plan[pi++]);
      }
      plan = null;
    }

    if (me.out) {
      // 3. Head home along the distance field.
      let best = null,
        bs = -1e9;
      for (const o of options) {
        const h = owner[o.c] === id ? 0 : hd[o.c];
        let s = -h * 10 + Math.min(ed[o.c], 20) * 0.5 - o.risk * 500;
        if (h >= INF) s -= 10000;
        s += rng() * 0.1;
        if (s > bs) {
          bs = s;
          best = o;
        }
      }
      return choose(best.k);
    }

    // 4. On home land: plan a sortie.
    if (tick < LIMIT - 4) {
      // prefix sums of capture value
      const W1 = W + 1;
      for (let yy = 0; yy < H; yy++) {
        let row = 0;
        for (let xx = 0; xx < W; xx++) {
          const i = yy * W + xx;
          const v = walls[i] ? 0 : owner[i] === id ? 0 : owner[i] ? 1.6 : 1;
          row += v;
          pre[(yy + 1) * W1 + xx + 1] = pre[yy * W1 + xx + 1] + row;
        }
      }
      const rect = (x0, y0, x1, y1) =>
        pre[(y1 + 1) * W1 + x1 + 1] -
        pre[y0 * W1 + x1 + 1] -
        pre[(y1 + 1) * W1 + x0] +
        pre[y0 * W1 + x0];
      let best = null,
        bs = 0;
      const dirs = [];
      for (const o of options) {
        if (o.risk) continue;
        const a = o.k;
        for (const side of [1, 3]) {
          const b = (a + side) % 4;
          for (const L1 of LENS) {
            if (L1 > MAXL1) break;
            let fails = 0;
            for (const L2 of LENS) {
              if (L2 > MAXL2) break;
              dirs.length = 0;
              for (let j = 0; j < L1; j++) dirs.push(a);
              for (let j = 0; j < L2; j++) dirs.push(b);
              for (let j = 0; j < L1 + 25; j++) dirs.push((a + 2) % 4);
              for (let j = 0; j < L2 + 25; j++) dirs.push((b + 2) % 4);
              const r = simulate(dirs, 0, PLAN_M, false);
              if (!r || r.minE - r.T < PLAN_M + (r.T >> 3)) {
                fails++;
                continue;
              }
              if (tick + r.T >= LIMIT - 1) continue;
              const gain = rect(r.x0, r.y0, r.x1, r.y1);
              let s = gain / (r.T + 3);
              if (a === d) s += 0.05;
              s += rng() * 0.01;
              if (s > bs) {
                bs = s;
                best = dirs.slice(0, r.len);
              }
            }
          }
        }
      }
      if (best) {
        plan = best;
        pi = 0;
        return choose(plan[pi++]);
      }
    }
    // 5. Idle inside land, away from rivals.
    let best = null,
      bs = -1e9;
    for (const o of options) {
      let s = (owner[o.c] === id ? 1000 : 0) + Math.min(ed[o.c], 30) - o.risk * 500;
      s += rng() * 0.5;
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    return choose(best.k);
  };
}

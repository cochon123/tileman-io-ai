// Original policy "opus4": committed rectangle sorties chosen by gain/time,
// gated by a wall-aware enemy-reach field; aborts home when the race tightens,
// and takes cheap kills on enemy trails.
export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H,
    DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const MARGIN = 2,
    DYN = 1, HR = 8;
  const home = new Int16Array(N),
    edist = new Int16Array(N),
    mine = new Int16Array(N),
    q = new Int32Array(N),
    W1 = W + 1,
    ps = new Float64Array((W + 1) * (H + 1));
  let plan = null; // array of directions, pointer
  let pi = 0;

  function bfs(dst, srcs, block) {
    dst.fill(-1);
    let h = 0,
      t = 0;
    for (const s of srcs) if (dst[s] < 0) (dst[s] = 0), (q[t++] = s);
    while (h < t) {
      const i = q[h++],
        cx = i % W,
        nd = dst[i] + 1;
      if (cx > 0 && dst[i - 1] < 0 && !block(i - 1)) (dst[i - 1] = nd), (q[t++] = i - 1);
      if (cx < W - 1 && dst[i + 1] < 0 && !block(i + 1)) (dst[i + 1] = nd), (q[t++] = i + 1);
      if (i >= W && dst[i - W] < 0 && !block(i - W)) (dst[i - W] = nd), (q[t++] = i - W);
      if (i < N - W && dst[i + W] < 0 && !block(i + W)) (dst[i + W] = nd), (q[t++] = i + W);
    }
  }
  const step = (i, d) => {
    const x = (i % W) + DX[d],
      y = ((i / W) | 0) + DY[d];
    return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x;
  };
  const ed = (i) => (edist[i] < 0 ? 9999 : edist[i]);

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      pos = me.y * W + me.x,
      d = me.dir;
    const enemies = players.filter((p) => p.alive && p.id !== id);
    const myTrail = [];
    if (me.out) for (let i = 0; i < N; i++) if (trail[i] === id) myTrail.push(i);
    const ownSrc = [];
    for (let i = 0; i < N; i++) if (owner[i] === id) ownSrc.push(i);
    bfs(home, ownSrc, (i) => walls[i] || trail[i] === id);
    bfs(
      edist,
      enemies.map((e) => e.y * W + e.x),
      (i) => walls[i],
    );
    let threat = 9999;
    for (const i of myTrail) threat = Math.min(threat, ed(i));
    if (!me.out) plan = null;

    // candidate moves
    const cands = [];
    for (const dir of [d, (d + 1) % 4, (d + 3) % 4]) {
      const c = step(pos, dir);
      if (c < 0 || walls[c] || trail[c] === id) continue;
      let headon = 0;
      for (const e of enemies)
        if (Math.abs(e.x - (c % W)) + Math.abs(e.y - ((c / W) | 0)) <= 1) headon = 1;
      const kill = trail[c] && trail[c] !== id ? 1 : 0;
      const isHome = owner[c] === id;
      const R = isHome ? 0 : home[c] < 0 ? 9999 : home[c];
      const T = isHome ? 9999 : Math.min(threat, ed(c), me.out ? ed(pos) : 9999);
      cands.push({ dir, c, headon, kill, isHome, R, T, slack: T - R - 1 });
    }
    if (!cands.length) return d;

    // immediate kill if not suicidal
    const killers = cands.filter((k) => k.kill && !k.headon && (k.isHome || k.slack >= 0));
    if (killers.length) return killers[0].dir;

    const safe = cands.filter((k) => !k.headon && (k.isHome || k.slack > DYN));

    {
      let tgt = -1, best = 1e9;
      for (const e of enemies) {
        if (!e.out) continue;
        if (Math.abs(e.x - me.x) + Math.abs(e.y - me.y) > HR + 4) continue;
        for (let i = 0; i < N; i++)
          if (trail[i] === e.id) {
            const dd = Math.abs((i % W) - me.x) + Math.abs(((i / W) | 0) - me.y);
            if (dd < best && dd <= HR) (best = dd), (tgt = i);
          }
      }
      if (tgt >= 0) {
        const tx = tgt % W, ty = (tgt / W) | 0;
        let pick = null, pd = 1e9;
        for (const k of safe) {
          const v = Math.abs((k.c % W) - tx) + Math.abs(((k.c / W) | 0) - ty);
          if (v < best && (k.isHome || k.T > k.R + 2 * v + 2) && v < pd) (pd = v), (pick = k);
        }
        if (pick) { plan = null; return pick.dir; }
      }
    }

    // follow committed plan
    if (plan && pi < plan.length) {
      const pd = plan[pi];
      const k = safe.find((k) => k.dir === pd);
      const remain = plan.length - pi;
      if (k && (k.isHome || k.T > remain + DYN)) {
        pi++;
        return pd;
      }
      plan = null;
    }

    if (me.out) {
      // head home: prefer safe, shortest; tie-break straight
      const pool = safe.length ? safe : cands.filter((k) => !k.headon).length ? cands.filter((k) => !k.headon) : cands;
      pool.sort((a, b) => a.R - b.R || b.slack - a.slack || (b.dir === d) - (a.dir === d));
      return pool[0].dir;
    }

    // at home: plan a sortie
    const left = LIMIT - tick;
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        row += walls[i] || owner[i] === id ? 0 : owner[i] ? 1.6 : 1;
        ps[(y + 1) * W1 + x + 1] = ps[y * W1 + x + 1] + row;
      }
    }
    let best = null,
      bestScore = 0;
    for (let a = 0; a < 4; a++) {
      if (a === (d + 2) % 4) continue;
      // prefix inside own land
      let cur = pos,
        pre = 0;
      const prefix = [];
      let ok = true;
      for (;;) {
        const n = step(cur, a);
        if (n < 0 || walls[n] || pre > 40) {
          ok = false;
          break;
        }
        if (owner[n] !== id) break;
        cur = n;
        prefix.push(a);
        pre++;
      }
      if (!ok) continue;
      const ex = cur; // last own cell before leaving
      for (const b of [(a + 1) % 4, (a + 3) % 4]) {
        for (const n1 of [2, 3, 5, 7, 10, 14, 19, 25]) {
          for (const n2 of [2, 4, 6, 9, 13, 18, 24, 30]) {
            const path = prefix.slice();
            let c = ex,
              valid = true,
              minE = 9999,
              L = 0;
            const legs = [
              [a, n1],
              [b, n2],
            ];
            for (const [dd, n] of legs) {
              for (let s = 0; s < n && valid; s++) {
                c = step(c, dd);
                if (c < 0 || walls[c] || owner[c] === id || trail[c]) valid = false;
                else {
                  path.push(dd);
                  L++;
                  minE = Math.min(minE, ed(c));
                }
              }
            }
            if (!valid) continue;
            // return leg
            const ra = (a + 2) % 4;
            let back = false;
            for (let s = 0; s < n1 + 4; s++) {
              c = step(c, ra);
              if (c < 0 || walls[c] || trail[c] === id) break;
              path.push(ra);
              L++;
              if (owner[c] === id) {
                back = true;
                break;
              }
              minE = Math.min(minE, ed(c));
            }
            if (!back) continue;
            if (L + pre > left - 1) continue;
            if (minE <= L + pre + MARGIN) continue;
            // gain: cells in bbox not own, not wall
            const x0 = ex % W,
              y0 = (ex / W) | 0;
            const xa = x0 + DX[a] * n1 + DX[b] * n2,
              ya = y0 + DY[a] * n1 + DY[b] * n2;
            const lx = Math.min(x0, xa),
              hx = Math.max(x0, xa),
              ly = Math.min(y0, ya),
              hy = Math.max(y0, ya);
            const gain = ps[(hy + 1) * W1 + hx + 1] - ps[ly * W1 + hx + 1] - ps[(hy + 1) * W1 + lx] + ps[ly * W1 + lx];
            const score = gain / Math.pow(L + pre + 3, 1.0) + rng() * 0.05;
            if (score > bestScore) {
              bestScore = score;
              best = path;
            }
          }
        }
      }
    }
    if (best && best.length) {
      const k = cands.find((k) => k.dir === best[0] && !k.headon);
      if (k) {
        plan = best;
        pi = 1;
        return best[0];
      }
    }
    // idle: stay on own land, drift away from enemies and toward interior
    const pool = cands.filter((k) => !k.headon);
    const use = pool.length ? pool : cands;
    use.sort(
      (a, b) =>
        b.isHome - a.isHome ||
        Math.min(ed(b.c), 30) - Math.min(ed(a.c), 30) ||
        rng() - 0.5,
    );
    return use[0].dir;
  };
}

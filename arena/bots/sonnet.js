// Adaptable Tileman policy: safe rectangular excursions from home territory.
// - Inside home: pick the best (direction, side, size) excursion whose perimeter
//   no enemy head can reach before we are back, using Manhattan lower bounds.
// - Outside: follow the excursion plan, but retreat via BFS home path whenever
//   the safety margin against any enemy gets too thin.
// - Opportunistically cut enemy trails when it is safe to do so.
export default function factory(rng, { W, H, LIMIT, count }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const dist = new Int16Array(N);
  const queue = new Int32Array(N);
  const ex = new Int16Array(count + 1),
    ey = new Int16Array(count + 1),
    ed = new Int8Array(count + 1);
  const own = new Int32Array(N),
    mine = new Int32Array(N);
  const SIZES = [
    [3, 3],
    [4, 3],
    [4, 4],
    [5, 4],
    [6, 4],
    [6, 5],
    [6, 6],
    [8, 5],
    [8, 6],
    [8, 8],
    [10, 6],
    [10, 8],
    [12, 8],
    [12, 10],
    [14, 10],
    [16, 12],
    [20, 14],
  ];
  const maxSide = Math.max(8, Math.min(W, H) * 0.45);
  let plan = null;
  let ne = 0;

  const minE = (c) => {
    const cx = c % W,
      cy = (c / W) | 0;
    let m = 9999;
    for (let k = 0; k < ne; k++) {
      const d = Math.abs(cx - ex[k]) + Math.abs(cy - ey[k]);
      if (d < m) m = d;
    }
    return m;
  };

  return function ({ me, players, owner, trail, tick }) {
    const id = me.id,
      x = me.x,
      y = me.y,
      dir = me.dir;
    ne = 0;
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (q.alive && q.id !== id) {
        ex[ne] = q.x;
        ey[ne] = q.y;
        ed[ne] = q.dir;
        ne++;
      }
    }
    const here = y * W + x;
    const left = (dir + 3) % 4,
      right = (dir + 1) % 4;
    const cands = [dir, right, left];
    const inHome = owner[here] === id && me.out === 0;

    // head-on risk: cell an enemy could step into next tick
    const headOn = (c) => {
      const cx = c % W,
        cy = (c / W) | 0;
      for (let k = 0; k < ne; k++)
        if (Math.abs(cx - ex[k]) + Math.abs(cy - ey[k]) === 1) {
          const bx = ex[k] - DX[ed[k]],
            by = ey[k] - DY[ed[k]];
          if (!(bx === cx && by === cy)) return true;
        }
      return false;
    };
    const legal = (d) => {
      const a = x + DX[d],
        b = y + DY[d];
      if (a < 0 || b < 0 || a >= W || b >= H) return false;
      return trail[b * W + a] !== id;
    };

    if (inHome) {
      plan = null;
      // look for the best safe excursion
      let best = null,
        bestV = 0;
      const remain = LIMIT - tick;
      for (let ci = 0; ci < 3; ci++) {
        const d = cands[ci];
        // walk inside home along d to find the exit cell
        let k = 0,
          cx = x,
          cy = y,
          ok = false;
        for (;;) {
          const nx = cx + DX[d],
            ny = cy + DY[d];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) break;
          cx = nx;
          cy = ny;
          if (owner[cy * W + cx] !== id) {
            ok = true;
            break;
          }
          k++;
        }
        if (!ok) continue;
        for (let si = 0; si < 2; si++) {
          const s = si ? (d + 3) % 4 : (d + 1) % 4;
          for (let z = 0; z < SIZES.length; z++) {
            let a = SIZES[z][0],
              b = SIZES[z][1];
            if (a > maxSide) continue;
            const time = k + 2 * a + b + 2;
            if (time > remain - 2) continue;
            // path cells: outbound a cells, then b along s
            const px = cx + DX[d] * (a - 1) + DX[s] * b,
              py = cy + DY[d] * (a - 1) + DY[s] * b;
            if (px < 0 || py < 0 || px >= W || py >= H) continue;
            const ax = cx + DX[d] * (a - 1),
              ay = cy + DY[d] * (a - 1);
            if (ax < 0 || ay < 0 || ax >= W || ay >= H) continue;
            let gain = 0,
              safe = true;
            let minMargin = 9999;
            for (let i = 0; i < a && safe; i++) {
              for (let j = 0; j <= b; j++) {
                const gx = cx + DX[d] * i + DX[s] * j,
                  gy = cy + DY[d] * i + DY[s] * j;
                const gi = gy * W + gx;
                const o = owner[gi];
                if (o !== id) gain += o ? 1.6 : 1;
                if (j === 0 || i === a - 1 || j === b) {
                  const m = minE(gi);
                  if (m - time < minMargin) minMargin = m - time;
                  if (m <= time + 1) {
                    safe = false;
                    break;
                  }
                }
              }
            }
            if (!safe) continue;
            const v = gain / (time + 4) + 0.01 * rng();
            if (v > bestV) {
              bestV = v;
              best = { d, s, a, b };
            }
          }
        }
      }
      if (best && bestV > 0.4) {
        plan = best;
        return best.d;
      }
      // wander inside home
      let opts = [];
      for (let ci = 0; ci < 3; ci++) {
        const d = cands[ci];
        if (!legal(d)) continue;
        const c = (y + DY[d]) * W + x + DX[d];
        if (owner[c] === id && !headOn(c)) opts.push(d);
      }
      if (opts.length) return opts[opts.length > 1 && rng() < 0.15 ? 1 : 0];
      for (let ci = 0; ci < 3; ci++) if (legal(cands[ci])) return cands[ci];
      return dir;
    }

    // ---- outside home ----
    // BFS distance to home through anything except my own trail
    dist.fill(-1);
    let head = 0,
      tail = 0,
      nMine = 0;
    for (let i = 0; i < N; i++) {
      if (owner[i] === id) {
        dist[i] = 0;
        queue[tail++] = i;
      }
      if (trail[i] === id) mine[nMine++] = i;
    }
    const cc = [-1, -1, -1];
    let pending = 0;
    for (let ci = 0; ci < 3; ci++) {
      const d = cands[ci];
      if (legal(d)) {
        cc[ci] = (y + DY[d]) * W + x + DX[d];
        pending++;
      }
    }
    // BFS until all candidate cells are labelled
    while (head < tail && pending > 0) {
      const i = queue[head++];
      const px = i % W,
        py = (i / W) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = px + DX[d],
          ny = py + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (dist[ni] >= 0 || trail[ni] === id) continue;
        dist[ni] = dist[i] + 1;
        queue[tail++] = ni;
        if (ni === cc[0] || ni === cc[1] || ni === cc[2]) pending--;
      }
    }
    // evaluate each legal candidate
    let bestSafe = -1,
      bestSafeT = 9999,
      bestMargin = -9999,
      bestMarginDir = -1;
    const info = [];
    for (let ci = 0; ci < 3; ci++) {
      const c = cc[ci];
      if (c < 0) {
        info.push(null);
        continue;
      }
      const d = cands[ci];
      const T = dist[c] >= 0 ? 1 + dist[c] : 999;
      let margin = 9999;
      if (owner[c] === id) margin = 9999;
      else {
        // existing trail cells + candidate + return path
        for (let k = 0; k < nMine; k++) {
          const m = minE(mine[k]) - T;
          if (m < margin) margin = m;
        }
        let m = minE(c) - T;
        if (m < margin) margin = m;
        if (dist[c] > 0) {
          let cur = c,
            pd = d;
          while (dist[cur] > 0) {
            const cx = cur % W,
              cy = (cur / W) | 0;
            let nxt = -1;
            // prefer straight, then others
            for (let t = 0; t < 4; t++) {
              const dd =
                (pd + (t === 0 ? 0 : t === 1 ? 1 : t === 2 ? 3 : 2)) % 4;
              const nx = cx + DX[dd],
                ny = cy + DY[dd];
              if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
              const ni = ny * W + nx;
              if (dist[ni] === dist[cur] - 1) {
                nxt = ni;
                pd = dd;
                break;
              }
            }
            if (nxt < 0) break;
            cur = nxt;
            if (dist[cur] > 0) {
              const mm = minE(cur) - T;
              if (mm < margin) margin = mm;
            }
          }
        }
      }
      const risk = headOn(c);
      const kill = trail[c] && trail[c] !== id;
      info.push({ d, c, T, margin, risk, kill });
    }
    const MIN_MARGIN = 2;
    const okInfo = info.filter((o) => o && !o.risk);
    const pool = okInfo.length ? okInfo : info.filter(Boolean);
    if (!pool.length) return dir;
    // opportunistic kill when safe
    for (const o of pool) if (o.kill && o.margin >= MIN_MARGIN) return o.d;
    // follow plan
    if (plan) {
      const o2 = me.out;
      let want = -1;
      if (o2 < plan.a) want = plan.d;
      else if (o2 < plan.a + plan.b) want = plan.s;
      if (want >= 0) {
        const o = pool.find((q) => q.d === want);
        if (o && o.margin >= MIN_MARGIN) return o.d;
      }
    }
    // go home: safest/shortest
    let pick = null;
    for (const o of pool) {
      if (o.margin >= MIN_MARGIN) {
        if (!pick || o.T < pick.T || (o.T === pick.T && o.d === dir)) pick = o;
      }
    }
    if (pick) return pick.d;
    for (const o of pool)
      if (
        !pick ||
        o.margin > pick.margin ||
        (o.margin === pick.margin && o.T < pick.T)
      )
        pick = o;
    return pick.d;
  };
}

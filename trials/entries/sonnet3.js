export default function factory(rng, { W, H, LIMIT, count, walls, layout }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const queue = new Int32Array(N),
    seen = new Int32Array(N),
    fd = new Uint8Array(N),
    dd = new Int16Array(N),
    riskSt = new Int32Array(N);
  let st = 0,
    rs = 0;
  let plan = null,
    path = [];
  const SIZES = [2, 3, 4, 6, 8, 11];

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir,
      out = me.out;
    const here = y * W + x;
    rs++;
    const enemies = [];
    for (const q of players) {
      if (q.id === id || !q.alive) continue;
      enemies.push(q);
      for (let k = 0; k < 4; k++) {
        if (k === (q.dir + 2) % 4) continue;
        const a = q.x + DX[k],
          b = q.y + DY[k];
        if (a >= 0 && b >= 0 && a < W && b < H) riskSt[b * W + a] = rs;
      }
    }
    if (out > 0) path.push(here);
    else {
      path.length = 0;
      if (plan && plan.stage > 0) plan = null;
    }

    const blocked = (a, b) =>
      a < 0 || b < 0 || a >= W || b >= H || walls[b * W + a] === 1 || trail[b * W + a] === id;
    const isRisky = (a, b) => riskSt[b * W + a] === rs;

    // BFS: nearest own land (when out) and nearest enemy trail
    let home = null,
      hunt = null;
    function bfs(maxD, wantHome, wantHunt) {
      st++;
      let head = 0,
        end = 0;
      for (let k = 0; k < 4; k++) {
        if (k === (d + 2) % 4) continue;
        const a = x + DX[k],
          b = y + DY[k];
        if (blocked(a, b) || isRisky(a, b)) continue;
        const i = b * W + a;
        seen[i] = st;
        fd[i] = k;
        dd[i] = 1;
        queue[end++] = i;
      }
      while (head < end) {
        const i = queue[head++],
          dist = dd[i];
        if (wantHome && !home && owner[i] === id) {
          home = { d: dist, dir: fd[i] };
          if (!wantHunt || hunt) break;
        }
        const t = trail[i];
        if (wantHunt && !hunt && t && t !== id) {
          hunt = { d: dist, dir: fd[i] };
          if (!wantHome || home) break;
        }
        if (dist >= maxD) continue;
        if (wantHome && home && !wantHunt) break;
        if (owner[i] === id && out > 0) continue;
        const cx = i % W,
          cy = (i / W) | 0;
        for (let k = 0; k < 4; k++) {
          const a = cx + DX[k],
            b = cy + DY[k];
          if (blocked(a, b)) continue;
          const j = b * W + a;
          if (seen[j] === st) continue;
          if (isRisky(a, b) && !(trail[j] && trail[j] !== id)) continue;
          seen[j] = st;
          fd[j] = fd[i];
          dd[j] = dist + 1;
          queue[end++] = j;
        }
      }
    }

    let anyOut = false;
    for (const q of enemies)
      if (q.out > 0 && Math.abs(q.x - x) + Math.abs(q.y - y) < 16) anyOut = true;
    if (out > 0) bfs(60, true, anyOut);
    else if (anyOut) bfs(9, false, true);

    let want = -1;

    if (out > 0) {
      if (!home) {
        // no way home; take any safe move
        want = -2;
      } else {
        let mind = 1e9;
        for (const q of enemies)
          for (let p = 0; p < path.length; p += 1) {
            const c = path[p];
            const m = Math.abs(q.x - (c % W)) + Math.abs(q.y - ((c / W) | 0));
            if (m < mind) mind = m;
          }
        if (mind <= home.d + 1) want = home.dir;
        else if (hunt && hunt.d <= 4 && hunt.d + 2 < mind) want = hunt.dir;
      }
    } else if (hunt && hunt.d <= 8) {
      want = hunt.dir;
      plan = null;
    }

    if (want === -1) {
      if (plan) {
        const o = out;
        if (plan.stage === 0) {
          if (o >= plan.L1) plan.stage = 1;
        }
        if (plan.stage === 1 && o >= plan.L1 + plan.L2) plan.stage = 2;
        if (plan.stage === 0) want = plan.D;
        else if (plan.stage === 1) want = plan.P;
        else want = (plan.D + 2) % 4;
        if (plan.stage === 0 && out === 0 && plan.k0 >= 0 && plan.started && !(owner[here] === id)) {
          plan = null;
        }
        if (plan) plan.started = true;
      } else if (out === 0) {
        plan = makePlan();
        if (plan) want = plan.D;
      }
    }

    function makePlan() {
      let best = null,
        bs = 0;
      for (let D = 0; D < 4; D++) {
        if (D === (d + 2) % 4) continue;
        let cx = x,
          cy = y,
          k = 0;
        while (true) {
          const a = cx + DX[D],
            b = cy + DY[D];
          if (a < 0 || b < 0 || a >= W || b >= H || walls[b * W + a]) {
            k = -1;
            break;
          }
          k++;
          cx = a;
          cy = b;
          if (owner[b * W + a] !== id) break;
          if (k > 60) {
            k = -1;
            break;
          }
        }
        if (k < 0) continue;
        // s = (cx,cy)
        for (const L1 of SIZES) {
          // leg1 validity
          let ok = true;
          for (let j = 0; j < L1 && ok; j++) {
            const a = cx + DX[D] * j,
              b = cy + DY[D] * j;
            if (a < 0 || b < 0 || a >= W || b >= H || walls[b * W + a] || trail[b * W + a] === id)
              ok = false;
          }
          if (!ok) break;
          for (const P of [(D + 1) % 4, (D + 3) % 4]) {
            const ex = cx + DX[D] * (L1 - 1),
              ey = cy + DY[D] * (L1 - 1);
            for (const L2 of SIZES) {
              const fx = ex + DX[P] * L2,
                fy = ey + DY[P] * L2;
              if (fx < 0 || fy < 0 || fx >= W || fy >= H) break;
              // leg2 and leg3 cells clear
              let ok2 = true;
              for (let j = 1; j <= L2 && ok2; j++) {
                const a = ex + DX[P] * j,
                  b = ey + DY[P] * j;
                if (walls[b * W + a]) ok2 = false;
              }
              if (!ok2) break;
              for (let j = 1; j <= L1 && ok2; j++) {
                const a = fx - DX[D] * j,
                  b = fy - DY[D] * j;
                if (a < 0 || b < 0 || a >= W || b >= H || walls[b * W + a]) ok2 = false;
              }
              if (!ok2) continue;
              if (owner[(fy - DY[D] * L1) * W + fx - DX[D] * L1] !== id) continue;
              const T = k + L1 + L2 + L1 + 2;
              if (tick + T + 4 >= LIMIT) continue;
              // gain
              let gain = 0;
              for (let ai = 0; ai < L1; ai++)
                for (let bi = 0; bi <= L2; bi++) {
                  const a = cx + DX[D] * ai + DX[P] * bi,
                    b = cy + DY[D] * ai + DY[P] * bi;
                  const i = b * W + a;
                  if (!walls[i] && owner[i] !== id) gain++;
                }
              // safety
              const x0 = Math.min(cx, fx),
                x1 = Math.max(cx, fx),
                y0 = Math.min(cy, fy),
                y1 = Math.max(cy, fy);
              let bd = 1e9;
              for (const q of enemies) {
                const ddx = Math.max(0, x0 - q.x, q.x - x1),
                  ddy = Math.max(0, y0 - q.y, q.y - y1);
                const m = ddx + ddy;
                if (m < bd) bd = m;
              }
              const safety = Math.min(1, Math.max(0.03, (bd - 2) / (T * 1.2 + 2)));
              const sc = (gain / T) * safety * (1 + 0.1 * rng());
              if (sc > bs) {
                bs = sc;
                best = { D, P, L1, L2, stage: 0, k0: k, started: false };
              }
            }
          }
        }
      }
      return best;
    }

    // validate / fallback
    const ok = (k) => {
      if (k < 0 || k > 3 || k === (d + 2) % 4) return false;
      const a = x + DX[k],
        b = y + DY[k];
      return !blocked(a, b) && !isRisky(a, b);
    };
    if (want >= 0 && ok(want)) return want;
    if (want >= 0) {
      // plan disrupted
      if (plan && out === 0) plan = null;
      if (plan && out > 0) plan.stage = Math.max(plan.stage, 2);
    }
    if (out > 0 && home && ok(home.dir)) return home.dir;
    // generic safe move: prefer own land when idle, else most open
    let bestK = -1,
      bestV = -1e9;
    for (const soft of [true, false]) {
      for (let k = 0; k < 4; k++) {
        if (k === (d + 2) % 4) continue;
        const a = x + DX[k],
          b = y + DY[k];
        if (blocked(a, b)) continue;
        if (soft && isRisky(a, b)) continue;
        let v = rng();
        if (owner[b * W + a] === id) v += 3;
        if (out === 0 && owner[b * W + a] !== id) v -= 2;
        // open space lookahead
        let free = 0;
        for (let s = 1; s <= 6; s++) {
          const aa = x + DX[k] * s,
            bb = y + DY[k] * s;
          if (blocked(aa, bb)) break;
          free++;
        }
        v += free * 0.3;
        if (v > bestV) {
          bestV = v;
          bestK = k;
        }
      }
      if (bestK >= 0) break;
    }
    if (bestK >= 0) return bestK;
    return d;
  };
}

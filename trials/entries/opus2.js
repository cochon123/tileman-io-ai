// Margin-guarded rectangle raider: plans loops scored by area per tick,
// re-checks a time-to-home vs enemy-reach budget every tick, and strikes
// exposed enemy trails it can reach before their owner gets home.
const P = { af: 0.6, amax: 18, sd: 10, sb: 0.8, ew: 5, mg: 1, hr: 14 };
export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H,
    DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0],
    INF = 30000;
  const nb = new Int32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const x = i % W,
      y = (i / W) | 0;
    for (let d = 0; d < 4; d++) {
      const a = x + DX[d],
        b = y + DY[d];
      nb[i * 4 + d] = a < 0 || b < 0 || a >= W || b >= H ? -1 : b * W + a;
    }
  }
  const eDist = new Int16Array(N),
    lDist = new Int16Array(N),
    mDist = new Int16Array(N),
    oDist = new Int16Array(N),
    oSt = new Int32Array(N),
    par = new Int8Array(N),
    q = new Int32Array(N),
    pre = new Int32Array((W + 1) * (H + 1));
  const AMAX = Math.max(8, Math.min(P.amax, Math.round(Math.sqrt(N / count) * P.af))),
    BMAX = AMAX + 4;
  let plan = null,
    pi = 0,
    stamp = 0;

  // q[0..n) seeded with dist 0; cells with block[j] === bv are impassable
  function bfs(dist, n, block, bv) {
    for (let h = 0, t = n; h < t; h++) {
      const i = q[h],
        nd = dist[i] + 1,
        b4 = i * 4;
      for (let d = 0; d < 4; d++) {
        const j = nb[b4 + d];
        if (j >= 0 && dist[j] > nd && !walls[j] && block[j] !== bv) {
          dist[j] = nd;
          q[t++] = j;
        }
      }
    }
  }

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      pos = me.y * W + me.x,
      dir = me.dir,
      rev = (dir + 2) % 4,
      left = LIMIT - tick;
    const alive = players.filter((p) => p.alive && p.id !== id);
    const margin = alive.length > 6 ? P.mg + 1 : P.mg;
    // enemy reach
    eDist.fill(INF);
    let n = 0;
    for (const p of alive) {
      const i = p.y * W + p.x;
      eDist[i] = 0;
      q[n++] = i;
    }
    bfs(eDist, n, walls, 1);
    // land distance (own trail blocks), my trail threat
    lDist.fill(INF);
    n = 0;
    let threat = INF;
    for (let i = 0; i < N; i++) {
      if (owner[i] === id) {
        lDist[i] = 0;
        q[n++] = i;
      } else if (trail[i] === id && eDist[i] < threat) threat = eDist[i];
    }
    bfs(lDist, n, trail, id);
    const home = owner[pos] === id;

    const lethal = (c) => c < 0 || walls[c] || trail[c] === id;
    // can I step to c and still get home before anyone reaches my trail?
    function safeAfter(c) {
      if (eDist[c] <= 1 && !(trail[c] && trail[c] !== id)) return false;
      if (owner[c] === id) return true;
      const ld = lDist[c];
      if (ld >= INF || ld + 1 > left) return false;
      const T = 1 + ld + margin;
      if (threat <= T || eDist[c] <= T) return false;
      let cur = c;
      while (lDist[cur] > 1) {
        let nx = -1,
          be = -1;
        for (let d = 0; d < 4; d++) {
          const j = nb[cur * 4 + d];
          if (j >= 0 && lDist[j] === lDist[cur] - 1 && eDist[j] > be) {
            be = eDist[j];
            nx = j;
          }
        }
        if (nx < 0 || be <= T) return false;
        cur = nx;
      }
      return true;
    }

    const cands = [];
    for (let d = 0; d < 4; d++) {
      if (d === rev) continue;
      const c = nb[pos * 4 + d];
      if (!lethal(c)) cands.push({ d, c });
    }
    if (!cands.length) return dir;

    // 1. immediate kill
    for (const { d, c } of cands)
      if (trail[c] && trail[c] !== id && (home || safeAfter(c) || threat > 2)) {
        plan = null;
        return d;
      }

    // 2. chase exposed enemy trails
    mDist.fill(INF);
    mDist[pos] = 0;
    n = 0;
    for (const { d, c } of cands) {
      mDist[c] = 1;
      par[c] = d;
      q[n++] = c;
    }
    for (let h = 0, t = n; h < t; h++) {
      const i = q[h],
        nd = mDist[i] + 1;
      if (nd > P.hr) break;
      for (let d = 0; d < 4; d++) {
        const j = nb[i * 4 + d];
        if (j >= 0 && mDist[j] > nd && !walls[j] && trail[j] !== id) {
          mDist[j] = nd;
          par[j] = par[i];
          q[t++] = j;
        }
      }
    }
    let target = -1,
      tBest = INF;
    const outs = alive.filter((p) => p.out > 0);
    if (outs.length) {
      const near = new Map();
      for (let i = 0; i < N; i++) {
        const t = trail[i];
        if (t && t !== id && mDist[i] < INF) {
          const v = near.get(t);
          if (v === undefined || mDist[i] < mDist[v]) near.set(t, i);
        }
      }
      for (const [tid, cell] of near) {
        const md = mDist[cell];
        if (md >= tBest) continue;
        const p = players[tid - 1];
        // their time home
        stamp++;
        const s = p.y * W + p.x;
        oSt[s] = stamp;
        oDist[s] = 0;
        q[0] = s;
        let eh = INF;
        for (let h = 0, t = 1; h < t && eh === INF; h++) {
          const i = q[h],
            nd = oDist[i] + 1;
          if (nd > md + 1) break;
          for (let d = 0; d < 4; d++) {
            const j = nb[i * 4 + d];
            if (j >= 0 && oSt[j] !== stamp && !walls[j] && trail[j] !== tid) {
              oSt[j] = stamp;
              oDist[j] = nd;
              if (owner[j] === tid) {
                eh = nd;
                break;
              }
              q[t++] = j;
            }
          }
        }
        if (md <= eh) {
          tBest = md;
          target = cell;
        }
      }
    }
    if (target >= 0) {
      const d = par[target];
      const c = nb[pos * 4 + d];
      if (home ? eDist[c] > 1 : safeAfter(c)) {
        plan = null;
        return d;
      }
    }

    // 3. plan following / planning
    if (home && plan && pi >= plan.length) plan = null;
    if (home && !plan) makePlan();
    if (plan && pi < plan.length) {
      const d = plan[pi];
      const c = nb[pos * 4 + d];
      if (d !== rev && !lethal(c) && safeAfter(c)) {
        pi++;
        if (owner[c] === id && !home) plan = null; // excursion closed
        return d;
      }
      plan = null;
    }
    // home with no plan: walk toward the safest nearby frontier
    if (home) {
      mDist.fill(INF);
      n = 0;
      for (const { d, c } of cands)
        if (owner[c] === id && eDist[c] > 1) {
          mDist[c] = 1;
          par[c] = d;
          q[n++] = c;
        }
      let fb = -1,
        fs = -Infinity;
      for (let h = 0, t = n; h < t; h++) {
        const i = q[h],
          nd = mDist[i] + 1;
        let open = false;
        for (let d = 0; d < 4; d++) {
          const j = nb[i * 4 + d];
          if (j < 0 || walls[j]) continue;
          if (owner[j] !== id) open = true;
          else if (mDist[j] > nd) {
            mDist[j] = nd;
            par[j] = par[i];
            q[t++] = j;
          }
        }
        if (open) {
          const s = Math.min(eDist[i], 12) - mDist[i] * 0.5;
          if (s > fs) {
            fs = s;
            fb = i;
          }
        }
        if (mDist[i] > 40) break;
      }
      if (fb >= 0 && mDist[fb] > 1) return par[fb];
    }
    // fallback: go home / stay home
    let best = cands[0],
      bs = -Infinity;
    for (const o of cands) {
      const c = o.c;
      let s;
      if (home) s = (owner[c] === id ? 1000 : 0) + Math.min(eDist[c], 20) + rng();
      else s = -lDist[c] * 10 + (safeAfter(c) ? 50 : 0) + Math.min(eDist[c], 20) * 0.1 + rng();
      if (eDist[c] <= 1) s -= 500;
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    return best.d;

    function makePlan() {
      // prefix sums of gain weights
      for (let y = 0; y < H; y++) {
        let row = 0;
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          row += walls[i] || owner[i] === id ? 0 : owner[i] ? P.ew : 2;
          pre[(y + 1) * (W + 1) + x + 1] = pre[y * (W + 1) + x + 1] + row;
        }
      }
      const rect = (x0, y0, x1, y1) => {
        if (x0 > x1) [x0, x1] = [x1, x0];
        if (y0 > y1) [y0, y1] = [y1, y0];
        return (
          pre[(y1 + 1) * (W + 1) + x1 + 1] -
          pre[y0 * (W + 1) + x1 + 1] -
          pre[(y1 + 1) * (W + 1) + x0] +
          pre[y0 * (W + 1) + x0]
        );
      };
      const x0 = me.x,
        y0 = me.y;
      let bestP = null,
        bestS = 0;
      for (let d = 0; d < 4; d++) {
        if (d === rev) continue;
        let c1 = pos,
          m1 = INF,
          s1 = 0; // steps outside along seg1
        for (let a = 1; a <= AMAX + 6; a++) {
          c1 = nb[c1 * 4 + d];
          if (c1 < 0 || walls[c1]) break;
          if (owner[c1] !== id) {
            s1++;
            if (eDist[c1] < m1) m1 = eDist[c1];
          } else if (s1) break; // re-entered own land; not a loop
          if (!s1 || s1 > AMAX) continue;
          for (const sgn of [1, 3]) {
            const d2 = (d + sgn) % 4,
              d3 = (d + 2) % 4;
            let c2 = c1,
              m2 = m1;
            for (let b = 1; b <= BMAX; b++) {
              c2 = nb[c2 * 4 + d2];
              if (c2 < 0 || walls[c2] || owner[c2] === id) break;
              if (eDist[c2] < m2) m2 = eDist[c2];
              // seg3 back
              let c3 = c2,
                m3 = m2,
                k = 0,
                ok = true;
              while (k < a) {
                const nx = nb[c3 * 4 + d3];
                if (nx < 0 || walls[nx]) {
                  ok = false;
                  break;
                }
                c3 = nx;
                k++;
                if (owner[c3] === id) break;
                if (eDist[c3] < m3) m3 = eDist[c3];
              }
              if (!ok) continue;
              const rest = owner[c3] === id ? 0 : lDist[c3];
              if (rest >= INF) continue;
              const L = s1 + b + k + rest;
              if (L + 1 > left) continue;
              if (m3 <= L + margin + 1) continue;
              const cx = x0 + DX[d] * a + DX[d2] * b,
                cy = y0 + DY[d] * a + DY[d2] * b;
              const g = rect(x0 + DX[d2], y0 + DY[d2], cx, cy) / 2;
              const slack = m3 - L;
              const sc = (g / (L + 4)) * Math.min(1, P.sb + slack / P.sd) + rng() * 0.01;
              if (sc > bestS) {
                bestS = sc;
                bestP = [d, a, d2, b, d3, k];
              }
            }
          }
        }
      }
      if (!bestP) return;
      const [d, a, d2, b, d3, k] = bestP;
      plan = [];
      for (let i = 0; i < a; i++) plan.push(d);
      for (let i = 0; i < b; i++) plan.push(d2);
      for (let i = 0; i < k; i++) plan.push(d3);
      pi = 0;
    }
  };
}

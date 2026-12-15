// opus5 "surveyor": loop-planning territory grabber with true BFS threat fields.
export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const eD = new Int16Array(N), // steps for nearest enemy head to reach cell
    hD = new Int16Array(N), // steps from cell to my land avoiding my trail
    Q = new Int32Array(N),
    own = new Int32Array((W + 1) * (H + 1)), // prefix sums of my land
    wal = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      wal[(y + 1) * (W + 1) + x + 1] =
        walls[y * W + x] +
        wal[y * (W + 1) + x + 1] +
        wal[(y + 1) * (W + 1) + x] -
        wal[y * (W + 1) + x];
  const BIG = 30000;
  const CFG = { LMAX: 16, WMAX: 16, SAFE0: 2, CROWD: 1, STEAL: 1.5};
  const LS = [3, 4, 6, 8, 10, 13, 16, 20, 25].filter((v) => v <= CFG.LMAX),
    WS = [2, 4, 6, 9, 12, 16, 20, 25].filter((v) => v <= CFG.WMAX);
  const enl = new Int32Array((W + 1) * (H + 1));
  let plan = null; // {legs:[[dir,n],...], i, left}

  const blk = new Uint8Array(N),
    mD = new Int16Array(N),
    fD = new Uint8Array(N);
  const colx = new Int16Array(N);
  for (let i = 0; i < N; i++) colx[i] = i % W;
  function bfs(dist, n, block) {
    let h = 0;
    const NW = N - W,
      W1 = W - 1;
    while (h < n) {
      const i = Q[h++],
        x = colx[i],
        nd = dist[i] + 1;
      let j = i - 1;
      if (x !== 0 && dist[j] === BIG && !block[j]) {
        dist[j] = nd;
        Q[n++] = j;
      }
      j = i + 1;
      if (x !== W1 && dist[j] === BIG && !block[j]) {
        dist[j] = nd;
        Q[n++] = j;
      }
      j = i - W;
      if (i >= W && dist[j] === BIG && !block[j]) {
        dist[j] = nd;
        Q[n++] = j;
      }
      j = i + W;
      if (i < NW && dist[j] === BIG && !block[j]) {
        dist[j] = nd;
        Q[n++] = j;
      }
    }
  }
  const rectSum = (P, x0, y0, x1, y1) =>
    P[(y1 + 1) * (W + 1) + x1 + 1] -
    P[y0 * (W + 1) + x1 + 1] -
    P[(y1 + 1) * (W + 1) + x0] +
    P[y0 * (W + 1) + x0];

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir,
      left = LIMIT - tick;
    // scans
    const myTrail = [];
    let enemyTrail = [],
      landCount = 0;
    for (let i = 0; i < N; i++) {
      const t = trail[i];
      if (t) {
        if (t === id) myTrail.push(i);
        else enemyTrail.push(i);
      }
    }
    if (!me.out) for (let yy = 0; yy < H; yy++) {
      let row = 0, er = 0;
      const b = yy * W,
        pr = (yy + 1) * (W + 1),
        pp = yy * (W + 1);
      for (let xx = 0; xx < W; xx++) {
        const o = owner[b + xx];
        if (o === id) row++;
        else if (o) er++;
        own[pr + xx + 1] = own[pp + xx + 1] + row;
        enl[pr + xx + 1] = enl[pp + xx + 1] + er;
      }
    }
    // enemy reach field
    eD.fill(BIG);
    let n = 0;
    const foes = [];
    for (const p of players)
      if (p.alive && p.id !== id) {
        foes.push(p);
        const i = p.y * W + p.x;
        if (eD[i]) {
          eD[i] = 0;
          Q[n++] = i;
        }
      }
    bfs(eD, n, walls);
    // home field
    hD.fill(BIG);
    n = 0;
    for (let i = 0; i < N; i++)
      if (owner[i] === id) {
        hD[i] = 0;
        Q[n++] = i;
      }
    blk.set(walls);
    for (const i of myTrail) blk[i] = 1;
    bfs(hD, n, blk);
    let trailThreat = BIG;
    for (const i of myTrail) if (eD[i] < trailThreat) trailThreat = eD[i];
    const out = me.out > 0;
    if (!out) plan = null;

    const valid = (a, b) =>
      a >= 0 && b >= 0 && a < W && b < H && !walls[b * W + a];

    // margin of a single next cell c: (min enemy arrival on my trail+return path) - (time I need)
    function margin(a, b, dir) {
      const c = b * W + a;
      if (owner[c] === id) return out ? trailThreat - 1 : BIG;
      const R = hD[c];
      if (R >= BIG) return -BIG;
      let T = Math.min(trailThreat, eD[c]);
      // walk return path greedily (no immediate reversal)
      let pa = a,
        pb = b,
        back = (dir + 2) % 4;
      for (let g = 0; g < R - 1; g++) {
        let bk = -1,
          bv = BIG;
        for (let k = 0; k < 4; k++) {
          if (k === back) continue;
          const na = pa + DX[k],
            nb = pb + DY[k];
          if (na < 0 || nb < 0 || na >= W || nb >= H) continue;
          const j = nb * W + na;
          if (j === c) continue;
          const v = hD[j];
          if (v < bv || (v === bv && bk >= 0 && eD[j] > eD[nb * W + na])) {
            bv = v;
            bk = k;
          }
        }
        if (bk < 0) break;
        pa += DX[bk];
        pb += DY[bk];
        back = -1;
        const j = pb * W + pa;
        if (eD[j] < T) T = eD[j];
      }
      return T - (R + 1);
    }

    // best loop expedition starting at off-land cell (a,b) heading dir, k steps already spent
    function bestLoop(a, b, dir, k) {
      let best = null;
      for (const side of [(dir + 1) % 4, (dir + 3) % 4]) {
        for (const L of LS) {
          // leg1 cells: (a + i*DX, b + i*DY) i=0..L-1
          const ea = a + DX[dir] * (L - 1),
            eb = b + DY[dir] * (L - 1);
          if (!valid(ea, eb)) break;
          let ok = true,
            minE = BIG;
          for (let i = 0; i < L; i++) {
            const j = (b + DY[dir] * i) * W + a + DX[dir] * i;
            if (walls[j] || trail[j] === id) {
              ok = false;
              break;
            }
            if (eD[j] < minE) minE = eD[j];
          }
          if (!ok) break;
          for (const Wd of WS) {
            const fa = ea + DX[side] * Wd,
              fb = eb + DY[side] * Wd;
            if (!valid(fa, fb)) break;
            let m2 = minE,
              bad = false;
            for (let s = 1; s <= Wd; s++) {
              const j = (eb + DY[side] * s) * W + ea + DX[side] * s;
              if (walls[j]) {
                bad = true;
                break;
              }
              if (eD[j] < m2) m2 = eD[j];
            }
            if (bad) break;
            // return leg: straight back against dir until my land
            const rd = (dir + 2) % 4;
            let ra = fa,
              rb = fb,
              ret = 0;
            while (ret < L + 6) {
              ra += DX[rd];
              rb += DY[rd];
              ret++;
              if (!valid(ra, rb)) {
                ret = BIG;
                break;
              }
              const j = rb * W + ra;
              if (owner[j] === id) break;
              if (eD[j] < m2) m2 = eD[j];
            }
            if (ret >= BIG || ret >= L + 6) continue;
            const P = L + Wd + ret;
            if (P + k + 2 > left) continue;
            const x0 = Math.min(a, fa),
              x1 = Math.max(a, fa),
              y0 = Math.min(b, fb),
              y1 = Math.max(b, fb);
            const area = (x1 - x0 + 1) * (y1 - y0 + 1);
            const gain =
              area - rectSum(own, x0, y0, x1, y1) - rectSum(wal, x0, y0, x1, y1) + CFG.STEAL * rectSum(enl, x0, y0, x1, y1);
            const slack = m2 - k - P - 1;
            if (slack < SAFE) continue;
            const val = gain / (k + P + 3) - (slack < SAFE + 3 ? 0.3 : 0);
            if (!best || val > best.val)
              best = { val, L, Wd, side, dir, slack };
          }
        }
      }
      return best;
    }
    const SAFE = CFG.SAFE0 + (foes.length > 6 ? CFG.CROWD : 0);

    // kill seeking: reachable enemy trail cell before its owner can get home
    let killDir = -1,
      killD = BIG;
    if (enemyTrail.length) {
      const eh = new Int32Array(count + 1).fill(BIG);
      for (let i = 0; i < N; i++) {
        const o = owner[i];
        if (o && o !== id) {
          const p = players[o - 1];
          if (p.out) {
            const v = Math.abs(colx[i] - p.x) + Math.abs(((i / W) | 0) - p.y);
            if (v < eh[o]) eh[o] = v;
          }
        }
      }
      mD.fill(BIG);
      let m = 0;
      for (const dir of [d, (d + 1) % 4, (d + 3) % 4]) {
        const a = x + DX[dir],
          b = y + DY[dir];
        if (!valid(a, b)) continue;
        const c = b * W + a;
        if (blk[c]) continue;
        mD[c] = 1;
        fD[c] = dir;
        Q[m++] = c;
      }
      let h = 0;
      while (h < m) {
        const i = Q[h++],
          nd = mD[i] + 1;
        if (nd > 24) break;
        const t = trail[i];
        if (t && t !== id && mD[i] <= eh[t]) {
          killD = mD[i];
          killDir = fD[i];
          break;
        }
        const xx = colx[i];
        for (let k = 0; k < 4; k++) {
          if ((k === 1 && xx === W - 1) || (k === 3 && xx === 0)) continue;
          const j = i + (k === 0 ? -W : k === 1 ? 1 : k === 2 ? W : -1);
          if (j < 0 || j >= N || mD[j] !== BIG || blk[j]) continue;
          mD[j] = nd;
          fD[j] = fD[i];
          Q[m++] = j;
        }
      }
    }

    const planDir = plan ? currentPlanDir() : -1;
    function currentPlanDir() {
      while (plan.i < plan.legs.length && plan.legs[plan.i][1] <= 0) plan.i++;
      return plan.i < plan.legs.length ? plan.legs[plan.i][0] : -1;
    }

    let planSafe = false;
    if (planDir >= 0) {
      const pa = x + DX[planDir], pb = y + DY[planDir];
      planSafe = valid(pa, pb) && trail[pb * W + pa] !== id && owner[pb * W + pa] !== id && margin(pa, pb, planDir) >= SAFE;
    }
    let best = -1,
      bestS = -Infinity,
      bestLoopPick = null;
    for (const dir of [d, (d + 1) % 4, (d + 3) % 4]) {
      const a = x + DX[dir],
        b = y + DY[dir];
      if (!valid(a, b)) continue;
      const c = b * W + a;
      if (trail[c] === id) continue;
      let s = 0;
      // head-on danger
      for (const p of foes) {
        const md = Math.abs(p.x - a) + Math.abs(p.y - b);
        if (md === 0) s -= 6000;
        else if (md === 1) {
          const ahead = p.x + DX[p.dir] === a && p.y + DY[p.dir] === b;
          const behind = p.x - DX[p.dir] === a && p.y - DY[p.dir] === b;
          if (!behind) s -= ahead ? 5000 : 2500;
        }
      }
      const victim = trail[c] && trail[c] !== id;
      const m = margin(a, b, dir);
      const home = owner[c] === id;
      if (victim) s += 4000;
      if (m < 1) s -= 8000 - Math.max(m, -50) * 50;
      else s += Math.min(m, 6) * 8;
      if (out) {
        if (home) s += planDir >= 0 && planSafe ? -100 : 300; // bank unless the plan is still safe
        if (planDir >= 0 && dir === planDir && m >= SAFE) s += 200;
        else if (!home) s -= (hD[c] >= BIG ? 500 : hD[c]) * 15;
      } else if (home) {
        // walk across own land to an exit, evaluate loop there
        let k = 1,
          ca = a,
          cb = b;
        while (valid(ca, cb) && owner[cb * W + ca] === id && k < 40) {
          ca += DX[dir];
          cb += DY[dir];
          k++;
        }
        if (valid(ca, cb) && trail[cb * W + ca] !== id) {
          const lp = bestLoop(ca, cb, dir, k);
          s += lp ? lp.val * 60 : -40;
        } else s -= 60 + k;
        s -= k * 0.5;
      } else {
        const lp = bestLoop(a, b, dir, 0);
        if (lp) {
          s += lp.val * 60 + 10;
          if (!victim) s += 0;
        } else s -= 400; // stepping out without a safe plan
      }
      if (dir === killDir && m >= 1) s += killD <= 2 ? 3000 : 1200 - killD * 20;
      if (left < 3 && !home && !out) s -= 300;
      s += rng() * 2 + (dir === d ? 1 : 0);
      if (s > bestS) {
        bestS = s;
        best = dir;
        if (!out && !home) bestLoopPick = bestLoop(a, b, dir, 0);
      }
    }
    if (best < 0) return d;
    if (!out) {
      const a = x + DX[best],
        b = y + DY[best];
      if (owner[b * W + a] !== id) {
        const lp = bestLoopPick;
        plan = lp
          ? { legs: [[lp.dir, lp.L - 1], [lp.side, lp.Wd]], i: 0 }
          : { legs: [], i: 0 };
      }
    } else if (plan) {
      if (best === planDir) plan.legs[plan.i][1]--;
      else plan.legs.length = 0; // deviated: head home
    }
    return best;
  };
}

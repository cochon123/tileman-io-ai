// Adaptive safe-loop expander for blind Tileman.
// Design: grow territory with planned rectangular excursions whose whole trail
// is provably out of reach of every enemy head before the loop closes.
export default function factory(rng, cfg) {
  const { W, H, LIMIT, count, walls } = cfg;
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const INF = 30000;
  const MARGIN = 1;
  const WK = 1.8;
  const MAXS = 48;
  const AW = 0.0005;
  
  const th = new Int32Array(N);
  const q = new Int32Array(N);
  const walkField = new Int32Array(N);
  const homeField = new Int32Array(N);
  const meField = new Int32Array(N);
  const blockArr = new Uint8Array(N);
  const seenArr = new Uint8Array(N);

  function exactGain(owner, id, cells, R) {
    blockArr.fill(0);
    seenArr.fill(0);
    for (let j = 0; j < R; j++) blockArr[cells[j]] = 1;
    let h = 0,
      t = 0;
    for (let x = 0; x < W; x++) {
      let i = x;
      if (!seenArr[i] && !blockArr[i] && owner[i] !== id) {
        seenArr[i] = 1;
        q[t++] = i;
      }
      i = N - W + x;
      if (!seenArr[i] && !blockArr[i] && owner[i] !== id) {
        seenArr[i] = 1;
        q[t++] = i;
      }
    }
    for (let i = 0; i < N; i += W) {
      if (!seenArr[i] && !blockArr[i] && owner[i] !== id) {
        seenArr[i] = 1;
        q[t++] = i;
      }
      const j = i + W - 1;
      if (!seenArr[j] && !blockArr[j] && owner[j] !== id) {
        seenArr[j] = 1;
        q[t++] = j;
      }
    }
    while (h < t) {
      const i = q[h++],
        x = i % W;
      if (x > 0 && !seenArr[i - 1] && !blockArr[i - 1] && owner[i - 1] !== id) {
        seenArr[i - 1] = 1;
        q[t++] = i - 1;
      }
      if (
        x < W - 1 &&
        !seenArr[i + 1] &&
        !blockArr[i + 1] &&
        owner[i + 1] !== id
      ) {
        seenArr[i + 1] = 1;
        q[t++] = i + 1;
      }
      if (
        i >= W &&
        !seenArr[i - W] &&
        !blockArr[i - W] &&
        owner[i - W] !== id
      ) {
        seenArr[i - W] = 1;
        q[t++] = i - W;
      }
      if (
        i < N - W &&
        !seenArr[i + W] &&
        !blockArr[i + W] &&
        owner[i + W] !== id
      ) {
        seenArr[i + W] = 1;
        q[t++] = i + W;
      }
    }
    let g = 0;
    for (let i = 0; i < N; i++)
      if (!seenArr[i] && !blockArr[i] && !walls[i] && owner[i] !== id) g++;
    return g;
  }

  let mode = 0; // 0 plan, 1 walk to launch, 2 follow loop, 3 return home, 4 wander
  let plan = null;
  let launchFails = 0;
  let myDir = 0;
  let rev = 0;

  function bfsThreat(players, id) {
    th.fill(INF);
    let h = 0,
      t = 0;
    for (let k = 0; k < players.length; k++) {
      const p = players[k];
      if (!p.alive || p.id === id) continue;
      const i = p.y * W + p.x;
      if (th[i] > 0) {
        th[i] = 0;
        q[t++] = i;
      }
    }
    while (h < t) {
      const i = q[h++],
        nd = th[i] + 1,
        x = i % W;
      if (x > 0 && !walls[i - 1] && th[i - 1] > nd) {
        th[i - 1] = nd;
        q[t++] = i - 1;
      }
      if (x < W - 1 && !walls[i + 1] && th[i + 1] > nd) {
        th[i + 1] = nd;
        q[t++] = i + 1;
      }
      if (i >= W && !walls[i - W] && th[i - W] > nd) {
        th[i - W] = nd;
        q[t++] = i - W;
      }
      if (i < N - W && !walls[i + W] && th[i + W] > nd) {
        th[i + W] = nd;
        q[t++] = i + W;
      }
    }
  }

  function bfsLand(owner, id, target, field) {
    field.fill(-1);
    field[target] = 0;
    let h = 0,
      t = 0;
    q[t++] = target;
    while (h < t) {
      const i = q[h++],
        nd = field[i] + 1,
        x = i % W;
      if (x > 0 && owner[i - 1] === id && field[i - 1] < 0) {
        field[i - 1] = nd;
        q[t++] = i - 1;
      }
      if (x < W - 1 && owner[i + 1] === id && field[i + 1] < 0) {
        field[i + 1] = nd;
        q[t++] = i + 1;
      }
      if (i >= W && owner[i - W] === id && field[i - W] < 0) {
        field[i - W] = nd;
        q[t++] = i - W;
      }
      if (i < N - W && owner[i + W] === id && field[i + W] < 0) {
        field[i + W] = nd;
        q[t++] = i + W;
      }
    }
  }

  function bfsHome(owner, trail, id, field) {
    field.fill(-1);
    let h = 0,
      t = 0;
    for (let i = 0; i < N; i++)
      if (owner[i] === id) {
        field[i] = 0;
        q[t++] = i;
      }
    while (h < t) {
      const i = q[h++],
        nd = field[i] + 1,
        x = i % W;
      if (x > 0 && field[i - 1] < 0 && !walls[i - 1] && trail[i - 1] !== id) {
        field[i - 1] = nd;
        q[t++] = i - 1;
      }
      if (
        x < W - 1 &&
        field[i + 1] < 0 &&
        !walls[i + 1] &&
        trail[i + 1] !== id
      ) {
        field[i + 1] = nd;
        q[t++] = i + 1;
      }
      if (
        i >= W &&
        field[i - W] < 0 &&
        !walls[i - W] &&
        trail[i - W] !== id
      ) {
        field[i - W] = nd;
        q[t++] = i - W;
      }
      if (
        i < N - W &&
        field[i + W] < 0 &&
        !walls[i + W] &&
        trail[i + W] !== id
      ) {
        field[i + W] = nd;
        q[t++] = i + W;
      }
    }
  }

  function collideAt(cx, cy, players, id) {
    for (let k = 0; k < players.length; k++) {
      const p = players[k];
      if (!p.alive || p.id === id) continue;
      if (p.x === cx && p.y === cy) return true;
      if (p.x + DX[p.dir] === cx && p.y + DY[p.dir] === cy) return true;
    }
    return false;
  }

  function dirBetween(a, b) {
    const ax = a % W,
      ay = (a / W) | 0,
      bx = b % W,
      by = (b / W) | 0;
    if (bx === ax && by === ay - 1) return 0;
    if (bx === ax + 1 && by === ay) return 1;
    if (bx === ax && by === ay + 1) return 2;
    if (bx === ax - 1 && by === ay) return 3;
    return -1;
  }

  function planLoop(me, players, owner, id, tick, mx, my) {
    bfsThreat(players, id);
    bfsLand(owner, id, my * W + mx, meField);
    const cands = [];
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        if (owner[i] !== id) continue;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d],
            ny = y + DY[d];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = ny * W + nx;
          if (walls[n] || owner[n] === id) continue;
          let K = 0,
            m = INF,
            cx = nx,
            cy = ny;
          for (let step = 0; step < 72; step++) {
            if (cx < 0 || cy < 0 || cx >= W || cy >= H) break;
            const c = cy * W + cx;
            if (walls[c] || owner[c] === id) break;
            const tv = th[c];
            if (tv < m) m = tv;
            K++;
            cx += DX[d];
            cy += DY[d];
          }
          if (K < 1) continue;
          const wd = meField[i];
          if (wd < 0) continue;
          cands.push({ i, d, x, y, K, m, wd, sc: Math.min(K, m) + K * 0.02 - wd * 0.4 });
        }
      }
    }
    if (!cands.length) return null;
    cands.sort((a, b) => b.sc - a.sc);
    const sel = [];
    for (let k = 0; k < cands.length && sel.length < 40; k++) {
      const c = cands[k];
      let ok = true;
      for (let j = 0; j < sel.length; j++) {
        const s = sel[j];
        if (s.i === c.i) {
          ok = false;
          break;
        }
        if (s.d === c.d && Math.abs(s.x - c.x) + Math.abs(s.y - c.y) <= 2) {
          ok = false;
          break;
        }
      }
      if (ok) sel.push(c);
    }

    const pool = [];
    for (let ei = 0; ei < sel.length; ei++) {
      const e = sel[ei],
        d = e.d,
        sdx = DX[d],
        sdy = DY[d];
      for (let si = 0; si < 2; si++) {
        const sd = si === 0 ? (d + 1) & 3 : (d + 3) & 3;
        const sxv = DX[sd],
          syv = DY[sd];
        let ox = e.x,
          oy = e.y,
          mOut = INF;
        for (let L = 1; L <= MAXS; L++) {
          ox += sdx;
          oy += sdy;
          if (ox < 0 || oy < 0 || ox >= W || oy >= H) break;
          const oc = oy * W + ox;
          if (walls[oc] || owner[oc] === id) break;
          const tv = th[oc];
          if (tv < mOut) mOut = tv;
          if (mOut <= L + 2 + MARGIN) break;
          let px = ox,
            py = oy,
            mSide = mOut;
          for (let Wd = 1; Wd <= MAXS; Wd++) {
            px += sxv;
            py += syv;
            if (px < 0 || py < 0 || px >= W || py >= H) break;
            const pc = py * W + px;
            if (walls[pc] || owner[pc] === id) break;
            const tp = th[pc];
            if (tp < mSide) mSide = tp;
            if (mSide <= L + Wd + 1 + MARGIN) break;
            let bx = px,
              by = py,
              mBack = mSide;
            for (let kk = 1; kk <= MAXS; kk++) {
              bx -= sdx;
              by -= sdy;
              if (bx < 0 || by < 0 || bx >= W || by >= H) break;
              const bc = by * W + bx;
              if (walls[bc]) break;
              const tb = th[bc];
              if (tb < mBack) mBack = tb;
              const R = L + Wd + kk;
              if (mBack <= R + MARGIN) break;
              if (tick + e.wd + R > LIMIT) break;
              if (owner[bc] === id) {
                const area = Wd * (L + kk) * 0.5;
                const score = area / (R + e.wd * WK + 1) + area * AW + rng() * 0.002;
                if (pool.length < 24 || score > pool[pool.length - 1].sc0) {
                  pool.push({ h: e.i, d, sd, L, Wd, k: kk, R, wd: e.wd, sc0: score });
                  pool.sort((a, b) => b.sc0 - a.sc0);
                  if (pool.length > 24) pool.pop();
                }
                break;
              }
            }
          }
        }
      }
    }
    if (!pool.length) {
      return null;
    }
    let best = null,
      bestScore = -1e9;
    const tmp = new Int32Array(256);
    const lim = Math.min(pool.length, 12);
    for (let pi = 0; pi < lim; pi++) {
      const c = pool[pi];
      let idx0 = 0,
        kx = c.h % W,
        ky = (c.h / W) | 0;
      for (let j = 0; j < c.L; j++) {
        kx += DX[c.d];
        ky += DY[c.d];
        tmp[idx0++] = ky * W + kx;
      }
      for (let j = 0; j < c.Wd; j++) {
        kx += DX[c.sd];
        ky += DY[c.sd];
        tmp[idx0++] = ky * W + kx;
      }
      for (let j = 0; j < c.k; j++) {
        kx -= DX[c.d];
        ky -= DY[c.d];
        tmp[idx0++] = ky * W + kx;
      }
      const gain = exactGain(owner, id, tmp, idx0);
      const score = gain / (c.R + c.wd * WK + 1) + rng() * 0.002;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) return null;
    const cells = new Int32Array(best.R);
    let idx = 0,
      cx = best.h % W,
      cy = (best.h / W) | 0;
    for (let j = 0; j < best.L; j++) {
      cx += DX[best.d];
      cy += DY[best.d];
      cells[idx++] = cy * W + cx;
    }
    for (let j = 0; j < best.Wd; j++) {
      cx += DX[best.sd];
      cy += DY[best.sd];
      cells[idx++] = cy * W + cx;
    }
    for (let j = 0; j < best.k; j++) {
      cx -= DX[best.d];
      cy -= DY[best.d];
      cells[idx++] = cy * W + cx;
    }
    return { h: best.h, R: best.R, cells, idx: 0 };
  }

  function walkToward(owner, id, x, y, players) {
    const cur = y * W + x,
      f = walkField[cur];
    if (f <= 0) return -1;
    let bestDir = -1,
      bestS = -1e9;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d],
        ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nc = ny * W + nx;
      if (owner[nc] !== id || walkField[nc] < 0) continue;
      if (d === rev) continue;
      let s = -walkField[nc] * 10 + rng() * 0.2;
      if (collideAt(nx, ny, players, id)) s -= 1000;
      if (s > bestS) {
        bestS = s;
        bestDir = d;
      }
    }
    return bestDir;
  }

  function wander(players, owner, trail, id, x, y) {
    let bestDir = -1,
      bestS = -1e9;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d],
        ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nc = ny * W + nx;
      if (walls[nc] || trail[nc] === id) continue;
      let s = rng() * 0.5;
      if (owner[nc] === id) s += 5;
      if (d === rev) s -= 1e6;
      if (collideAt(nx, ny, players, id)) s -= 1000;
      if (s > bestS) {
        bestS = s;
        bestDir = d;
      }
    }
    return bestDir < 0 ? 0 : bestDir;
  }

  function returnHome(players, owner, trail, id, x, y) {
    bfsHome(owner, trail, id, homeField);
    bfsThreat(players, id);
    let bestDir = -1,
      bestS = -1e9;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d],
        ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nc = ny * W + nx;
      if (walls[nc] || trail[nc] === id) continue;
      const f = homeField[nc];
      let s = f < 0 ? -20000 : -f * 10;
      if (d === rev) s -= 1e6;
      if (collideAt(nx, ny, players, id)) s -= 5000;
      s += Math.min(th[nc], 20) * 0.5 + rng() * 0.1;
      if (s > bestS) {
        bestS = s;
        bestDir = d;
      }
    }
    return bestDir < 0 ? wander(players, owner, trail, id, x, y) : bestDir;
  }

  return function decide(obs) {
    const me = obs.me,
      players = obs.players,
      owner = obs.owner,
      trail = obs.trail;
    const id = me.id,
      x = me.x,
      y = me.y,
      cur = y * W + x;
    myDir = me.dir;
    rev = (me.dir + 2) & 3;

    if (me.out > 0) {
      if (mode === 2 && plan) {
        const idx = plan.idx;
        if (idx === 0 || idx >= plan.R || plan.cells[idx - 1] !== cur) {
          mode = 3;
          plan = null;
        } else {
          bfsThreat(players, id);
          const rem = plan.R - idx;
          let unsafe = false;
          const cells = plan.cells;
          for (let j = 0; j < plan.R; j++) {
            if (th[cells[j]] <= rem + MARGIN) {
              unsafe = true;
              break;
            }
          }
          if (!unsafe) {
            const nc = cells[idx],
              nx = nc % W,
              ny = (nc / W) | 0,
              dd = dirBetween(cur, nc);
            if (dd >= 0 && dd !== rev && !walls[nc] && !collideAt(nx, ny, players, id)) {
              plan.idx = idx + 1;
              if (plan.idx >= plan.R) {
                plan = null;
                mode = 0;
              }
              return dirBetween(cur, nc);
            }
          }
          mode = 3;
          plan = null;
        }
      } else {
        mode = 3;
        plan = null;
      }
      return returnHome(players, owner, trail, id, x, y);
    }

    // On own land
    if (mode === 2 || mode === 3) {
      launchFails = 0;
      mode = 0;
      plan = null;
    }
    if (mode === 1 && cur !== plan.h) {
      const ws = walkToward(owner, id, x, y, players);
      if (ws >= 0) return ws;
      mode = 0;
      plan = null;
    }
    if (mode === 0 || mode === 4) {
      plan = planLoop(me, players, owner, id, obs.tick, x, y);
      if (!plan) {
        mode = 4;
        return wander(players, owner, trail, id, x, y);
      }
      bfsLand(owner, id, plan.h, walkField);
      mode = 1;
      launchFails = 0;
      if (cur !== plan.h) {
        const ws = walkToward(owner, id, x, y, players);
        if (ws >= 0) return ws;
        mode = 0;
        plan = null;
        return wander(players, owner, trail, id, x, y);
      }
    }
    // At the launch cell: verify the whole loop is still out of reach, then go.
    bfsThreat(players, id);
    let ok = true;
    for (let j = 0; j < plan.R; j++)
      if (th[plan.cells[j]] <= plan.R + MARGIN) {
        ok = false;
        break;
      }
    const fc = plan.cells[0],
      fx = fc % W,
      fy = (fc / W) | 0;
    if (ok && !walls[fc] && !trail[fc] && !collideAt(fx, fy, players, id)) {
      const d = dirBetween(cur, fc);
      if (d >= 0 && d !== rev) {
        plan.idx = 1;
        mode = 2;
        launchFails = 0;
        return d;
      }
    }
    launchFails++;
    if (launchFails >= 2) {
      launchFails = 0;
      plan = null;
      mode = 0;
    }
    return wander(players, owner, trail, id, x, y);
  };
}




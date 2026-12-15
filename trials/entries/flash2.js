// flash2 - strip-sweep expansion policy.
// My land is permanent, my trail only kills me while I am out. So expand by
// sweeping shallow strips of depth L across the full width of my own land:
// exit at one end of a land run, travel parallel to the edge, come back down.
// Return time is exactly L, so safety is a small bounded radius around enemies.
export default function factory(rng, { W, H, LIMIT, count, walls, layout }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const distE = new Int16Array(N); // enemy distance field (bounded)
  const distB = new Int32Array(N * 4); // backward state-distance to exit
  const distG = new Int32Array(N); // scratch: distance from own head
  const qb = new Int32Array(N);
  const qs = new Int32Array(N * 4);
  const MARGIN = 4;
  const MAXL = 12;
  const MAXRUNS = 5;

  let plan = null;
  let planTick = -1000;

  function enemyField(players, meId, maxD) {
    distE.fill(-1);
    let h = 0,
      t = 0;
    for (let k = 0; k < players.length; k++) {
      const p = players[k];
      if (!p.alive || p.id === meId) continue;
      const i = p.y * W + p.x;
      if (i < 0 || i >= N) continue;
      if (distE[i] < 0) {
        distE[i] = 0;
        qb[t++] = i;
      }
    }
    while (h < t) {
      const i = qb[h++],
        dd = distE[i];
      if (dd >= maxD) continue;
      const x = i % W,
        nd = dd + 1;
      let n;
      if (x > 0) {
        n = i - 1;
        if (distE[n] < 0 && !walls[n]) {
          distE[n] = nd;
          qb[t++] = n;
        }
      }
      if (x < W - 1) {
        n = i + 1;
        if (distE[n] < 0 && !walls[n]) {
          distE[n] = nd;
          qb[t++] = n;
        }
      }
      if (i >= W) {
        n = i - W;
        if (distE[n] < 0 && !walls[n]) {
          distE[n] = nd;
          qb[t++] = n;
        }
      }
      if (i < N - W) {
        n = i + W;
        if (distE[n] < 0 && !walls[n]) {
          distE[n] = nd;
          qb[t++] = n;
        }
      }
    }
  }

  // Backward BFS over (cell, facing) states restricted to my land.
  function backBFS(tx, ty, dExit, id, owner) {
    distB.fill(-1);
    const base = (ty * W + tx) * 4;
    let h = 0,
      t = 0;
    for (let dir = 0; dir < 4; dir++) {
      if (dExit === ((dir + 2) & 3)) continue;
      distB[base + dir] = 0;
      qs[t++] = base + dir;
    }
    while (h < t) {
      const st = qs[h++],
        cell = st >> 2,
        dir = st & 3,
        nd = distB[st] + 1;
      const pc = cell - DX[dir] - DY[dir] * W;
      if (pc < 0 || pc >= N) continue;
      if (owner[pc] !== id) continue;
      if (cell % W !== (pc % W) + DX[dir]) continue;
      for (let dp = 0; dp < 4; dp++) {
        if (dp === ((dir + 2) & 3)) continue;
        const pst = pc * 4 + dp;
        if (distB[pst] < 0) {
          distB[pst] = nd;
          qs[t++] = pst;
        }
      }
    }
  }

  function runsFor(d, id, owner) {
    const vert = d === 0 || d === 2;
    const ax = DX[d],
      ay = DY[d];
    const out = [];
    const nLines = vert ? H : W;
    const len = vert ? W : H;
    for (let ln = 0; ln < nLines; ln++) {
      let s0 = -1;
      for (let u = 0; u <= len; u++) {
        let good = false;
        if (u < len) {
          const x = vert ? u : ln,
            y = vert ? ln : u;
          const i = y * W + x;
          if (owner[i] === id) {
            const ox = x + ax,
              oy = y + ay;
            if (ox >= 0 && oy >= 0 && ox < W && oy < H) {
              const o = oy * W + ox;
              if (!walls[o] && owner[o] !== id) good = true;
            }
          }
        }
        if (good && s0 < 0) s0 = u;
        else if (!good && s0 >= 0) {
          out.push({ ln, a: s0, b: u - 1, vert });
          s0 = -1;
        }
      }
    }
    out.sort((p, q) => q.b - q.a - (p.b - p.a));
    return out.slice(0, MAXRUNS);
  }

  function depthFor(x0, y0, sx, sy, ax, ay, runLen, id, owner) {
    let L = 0;
    for (let k = 1; k <= MAXL; k++) {
      let ok = true;
      for (let j = 0; j < runLen; j++) {
        const x = x0 + sx * j + ax * k,
          y = y0 + sy * j + ay * k;
        if (x < 0 || y < 0 || x >= W || y >= H) {
          ok = false;
          break;
        }
        const i = y * W + x;
        if (walls[i] || owner[i] === id) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
      const cx = x0 + ax * k,
        cy = y0 + ay * k;
      const ev = distE[cy * W + cx];
      if (ev >= 0 && ev < k + MARGIN + 2) break;
      L = k;
    }
    return L;
  }

  function makePlan(obs) {
    const { me, players, owner, tick } = obs;
    const id = me.id;
    enemyField(players, id, MAXL + 8);
    const cands = [];
    const remaining = LIMIT - tick;
    for (let d = 0; d < 4; d++) {
      const ax = DX[d],
        ay = DY[d];
      const runs = runsFor(d, id, owner);
      for (const r of runs) {
        const runLen = r.b - r.a + 1;
        if (runLen < 2) continue;
        for (let e = 0; e < 2; e++) {
          let x0, y0, s;
          if (r.vert) {
            x0 = e === 0 ? r.a : r.b;
            y0 = r.ln;
            s = e === 0 ? 1 : 3;
          } else {
            x0 = r.ln;
            y0 = e === 0 ? r.a : r.b;
            s = e === 0 ? 2 : 0;
          }
          const sx = DX[s],
            sy = DY[s];
          const L = depthFor(x0, y0, sx, sy, ax, ay, runLen, id, owner);
          if (L < 1) continue;
          const walk = Math.abs(me.x - x0) + Math.abs(me.y - y0);
          const cost = runLen + 2 * L + walk * 0.7;
          let sc = (L * runLen) / cost;
          if (plan && plan.d === d && plan.s === s) sc *= 1.08;
          if (d === (me.dir + 2) % 4) sc *= 0.85;
          if (remaining < cost + 6) sc *= 0.4;
          cands.push({ d, s, L, x0, y0, runLen, sc });
        }
      }
    }
    cands.sort((a, b) => b.sc - a.sc);
    const st0 = (me.y * W + me.x) * 4 + me.dir;
    for (const c of cands) {
      if (!c) continue;
      backBFS(c.x0, c.y0, c.d, id, owner);
      if (distB[st0] < 0) continue;
      return { ...c, phase: "walk", k: 0, back: 0, trail: [] };
    }
    return null;
  }

  function safeIdle(obs) {
    const { me, owner } = obs;
    const id = me.id;
    let bestDir = me.dir,
      bestV = -1;
    for (let k = 0; k < 4; k++) {
      if (k === (me.dir + 2) % 4) continue;
      const nx = me.x + DX[k],
        ny = me.y + DY[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (owner[ny * W + nx] !== id) continue;
      let v = 0;
      for (let q = 0; q < 4; q++) {
        const mx = nx + DX[q],
          my = ny + DY[q];
        if (mx < 0 || my < 0 || mx >= W || my >= H) continue;
        if (owner[my * W + mx] === id) v++;
      }
      if (k === me.dir) v += 0.5;
      if (v > bestV) {
        bestV = v;
        bestDir = k;
      }
    }
    return bestDir;
  }

  function decideHome(obs) {
    const { me, owner, tick } = obs;
    const id = me.id;
    const remaining = LIMIT - tick;
    if (remaining < 3) return safeIdle(obs);
    if (!plan || plan.phase !== "walk") {
      const p = makePlan(obs);
      if (!p) {
        plan = null;
        return safeIdle(obs);
      }
      plan = p;
      planTick = tick;
    }
    const st0 = (me.y * W + me.x) * 4 + me.dir;
    const dB = distB[st0];
    if (dB === 0) {
      plan.phase = "out";
      plan.k = 1;
      plan.trail = [];
      const i = (me.y + DY[plan.d]) * W + me.x + DX[plan.d];
      plan.trail.push(i);
      return plan.d;
    }
    if (dB > 0) {
      const want = dB - 1;
      const rev = (me.dir + 2) & 3;
      for (let k = 0; k < 4; k++) {
        if (k === rev) continue;
        const nx = me.x + DX[k],
          ny = me.y + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (owner[n] !== id || distB[n * 4 + k] !== want) continue;
        return k;
      }
    }
    // stale plan: drop and retry next tick
    plan = null;
    return safeIdle(obs);
  }

  function goHome(obs) {
    const { me, owner, trail } = obs;
    const id = me.id;
    distG.fill(-1);
    const start = me.y * W + me.x;
    distG[start] = 0;
    let h = 0,
      t = 0;
    qb[t++] = start;
    let found = -1;
    while (h < t) {
      const i = qb[h++],
        x = i % W,
        nd = distG[i] + 1;
      const tryn = (nn) => {
        if (nn < 0 || nn >= N) return;
        if (i % W === 0 && nn === i - 1) return;
        if (i % W === W - 1 && nn === i + 1) return;
        if (distG[nn] >= 0 || walls[nn] || trail[nn] === id) return;
        distG[nn] = nd;
        qb[t++] = nn;
        if (owner[nn] === id) {
          if (found < 0) found = nn;
        }
      };
      tryn(i - 1);
      tryn(i + 1);
      tryn(i - W);
      tryn(i + W);
      if (found >= 0) break;
    }
    let cd = 1e9,
      pick = -1;
    const rev = (me.dir + 2) & 3;
    for (let k = 0; k < 4; k++) {
      if (k === rev) continue;
      const nx = me.x + DX[k],
        ny = me.y + DY[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (distG[n] < 0 || distG[n] >= cd) continue;
      if (walls[n] || trail[n] === id) continue;
      cd = distG[n];
      pick = k;
    }
    return pick >= 0 ? pick : me.dir;
  }

  function decideOut(obs) {
    const { me, players, owner, trail } = obs;
    const id = me.id;
    const x = me.x,
      y = me.y,
      d = me.dir;
    if (!plan || plan.phase === "walk") return goHome(obs);

    let R;
    if (plan.phase === "out") R = plan.k;
    else if (plan.phase === "sweep") R = plan.L;
    else R = plan.back;
    if (R < 1) R = 1;

    const NEED = MARGIN + 1;
    enemyField(players, id, R + NEED + 2);

    function em(i) {
      if (i < 0 || i >= N) return 99;
      const e = distE[i];
      return e < 0 ? 99 : e;
    }
    function dminWith(extra) {
      let m = 99;
      for (let j = 0; j < plan.trail.length; j++) {
        const v = em(plan.trail[j]);
        if (v < m) m = v;
      }
      if (extra >= 0) {
        const v = em(extra);
        if (v < m) m = v;
      }
      return m;
    }
    function free(nx, ny) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) return -1;
      const i = ny * W + nx;
      if (walls[i] || trail[i] === id) return -1;
      return i;
    }

    if (globalThis.__LOG) globalThis.__LOG(obs, { phase: plan.phase, R, L: plan.L, dmin: dminWith(-1), x: me.x, y: me.y, k: plan.k, back: plan.back });

    if (plan.phase === "out") {
      if (plan.k >= plan.L) {
        plan.phase = "sweep";
      } else {
        const nx = x + DX[plan.d],
          ny = y + DY[plan.d];
        const n = free(nx, ny);
        const k2 = plan.k + 1;
        if (n >= 0 && owner[n] !== id && dminWith(n) >= k2 + NEED) {
          plan.k = k2;
          plan.trail.push(n);
          return plan.d;
        }
        if (n >= 0 && owner[n] === id) {
          // stepping home captures immediately
          plan.k = k2;
          plan.trail.push(n);
          return plan.d;
        }
        // abort: turn sideways at current height
        plan.L = plan.k;
        plan.phase = "sweep";
      }
    }

    if (plan.phase === "sweep") {
      const pd = plan.d;
      const perpA = (pd + 1) & 3,
        perpB = (pd + 3) & 3;
      const opts = [];
      for (const s of [plan.s, plan.s === perpA ? perpB : perpA]) {
        if (s !== perpA && s !== perpB) continue;
        if (opts.length && opts[0].s === s) continue;
        const nx = x + DX[s],
          ny = y + DY[s];
        const n = free(nx, ny);
        if (n < 0) continue;
        if (owner[n] === id) {
          opts.push({ s, n, home: true, v: 99 });
          continue;
        }
        // entire column back to the anchor must be clear and end on my land
        let ok = true;
        for (let t = 1; t <= plan.L; t++) {
          const cx = nx - t * DX[pd],
            cy = ny - t * DY[pd];
          if (cx < 0 || cy < 0 || cx >= W || cy >= H) {
            ok = false;
            break;
          }
          const ci = cy * W + cx;
          if (walls[ci] || trail[ci] === id) {
            ok = false;
            break;
          }
          if (t === plan.L && owner[ci] !== id) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        opts.push({ s, n, home: false, v: dminWith(n) });
      }
      opts.sort((a, b) => b.v - a.v);
      const best = opts[0];
      const facingPerp = d === perpA || d === perpB;
      if (globalThis.__LOG2) globalThis.__LOG2(obs, { L: plan.L, NEED, best, opts: opts.map((o) => o.s + ":" + o.v), facingPerp, d, pd, trailLen: plan.trail.length });
      if (best && (best.home || best.v >= plan.L + NEED)) {
        plan.s = best.s;
        if (best.home) {
          plan.back = 0;
          plan.phase = "back";
          return best.s;
        }
        plan.trail.push(best.n);
        return best.s;
      }
      if (facingPerp) {
        plan.back = plan.L;
        plan.phase = "back";
      } else {
        // just turned: must step sideways before we may reverse
        if (best && best.home) {
          plan.back = 0;
          plan.phase = "back";
          return best.s;
        }
        if (best) {
          plan.s = best.s;
          plan.trail.push(best.n);
          return best.s;
        }
        // no anchored lateral: take any free lateral, then head home generically
        let bs = -1,
          bv = -1;
        for (const s of [plan.s === perpA ? perpB : perpA, perpA, perpB]) {
          const n = free(x + DX[s], y + DY[s]);
          if (n < 0) continue;
          const v = em(n);
          if (v > bv) {
            bv = v;
            bs = s;
          }
        }
        if (bs < 0) return goHome(obs);
        plan.s = bs;
        plan.L = 1;
        const nn = free(x + DX[bs], y + DY[bs]);
        if (owner[nn] === id) {
          plan.phase = "walk";
          return bs;
        }
        plan.trail.push(nn);
        return bs;
      }
    }

    if (plan.phase === "back") {
      if (plan.back <= 0) {
        plan.phase = "walk";
        return goHome(obs);
      }
      const nx = x - DX[plan.d],
        ny = y - DY[plan.d];
      const bn = free(nx, ny);
      if (bn < 0) {
        plan.phase = "walk";
        return goHome(obs);
      }
      plan.back--;
      return (plan.d + 2) & 3;
    }

    return goHome(obs);
  }

  return function decide(obs) {
    const { me } = obs;
    if (!me.alive) return me.dir;
    if (me.out === 0) {
      if (plan && plan.phase !== "walk") plan = null;
      return decideHome(obs);
    }
    return decideOut(obs);
  };
}

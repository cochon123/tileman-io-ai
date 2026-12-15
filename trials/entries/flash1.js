// Adaptive safe-loop territory bot.
// Grows land with U-shaped excursions whose trail cannot be reached by any enemy
// head before the closing move, relocating on own land when the local exits are
// poor, and turtling otherwise.
export default function factory(rng, cfg) {
  const W = cfg.W, H = cfg.H, LIMIT = cfg.LIMIT, walls = cfg.walls;
  const N = W * H;
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  const FAR = 20000;
  const edist = new Int16Array(N); // steps for nearest enemy head to reach a cell
  const ldist = new Int16Array(N); // steps from own land (own trail blocked)
  const Q = new Int32Array(N);
  let plan = null;   // {dirs, cells, k, end}
  let curMargin = 2;
  let walk = null;   // {dirs, k, end} path over own land to a better exit

  const MARGIN = 2;  // enemy distance beyond the closing tick required when planning
  const SLACK = 0;   // runtime abort threshold
  const MAXL = 18, MAXW = 18;
  const PROBE = 16;   // relocation radius over own land

  function threat(players, id) {
    edist.fill(FAR);
    let h = 0, t = 0;
    for (let k = 0; k < players.length; k++) {
      const p = players[k];
      if (!p.alive || p.id === id) continue;
      const i = p.y * W + p.x;
      if (edist[i] === FAR) { edist[i] = 0; Q[t++] = i; }
    }
    while (h < t) {
      const i = Q[h++], nd = edist[i] + 1;
      if (nd > 44) continue;
      const cx = i % W;
      if (cx > 0) { const j = i - 1; if (!walls[j] && edist[j] === FAR) { edist[j] = nd; Q[t++] = j; } }
      if (cx < W - 1) { const j = i + 1; if (!walls[j] && edist[j] === FAR) { edist[j] = nd; Q[t++] = j; } }
      if (i >= W) { const j = i - W; if (!walls[j] && edist[j] === FAR) { edist[j] = nd; Q[t++] = j; } }
      if (i < N - W) { const j = i + W; if (!walls[j] && edist[j] === FAR) { edist[j] = nd; Q[t++] = j; } }
    }
  }

  function landDist(owner, trail, id) {
    ldist.fill(-1);
    let h = 0, t = 0;
    for (let i = 0; i < N; i++) if (owner[i] === id) { ldist[i] = 0; Q[t++] = i; }
    while (h < t) {
      const i = Q[h++], nd = ldist[i] + 1;
      const cx = i % W;
      if (cx > 0) { const j = i - 1; if (ldist[j] < 0 && !walls[j] && trail[j] !== id) { ldist[j] = nd; Q[t++] = j; } }
      if (cx < W - 1) { const j = i + 1; if (ldist[j] < 0 && !walls[j] && trail[j] !== id) { ldist[j] = nd; Q[t++] = j; } }
      if (i >= W) { const j = i - W; if (ldist[j] < 0 && !walls[j] && trail[j] !== id) { ldist[j] = nd; Q[t++] = j; } }
      if (i < N - W) { const j = i + W; if (ldist[j] < 0 && !walls[j] && trail[j] !== id) { ldist[j] = nd; Q[t++] = j; } }
    }
  }

  function legal(x, y, d, id, trail) {
    const cx = x + DX[d], cy = y + DY[d];
    if (cx < 0 || cy < 0 || cx >= W || cy >= H) return -1;
    const c = cy * W + cx;
    if (walls[c] || trail[c] === id) return -1;
    return c;
  }

  // Best safe U-loop starting at (x,y) on own land. Returns {dirs,cells,gain}.
  function findPlan(x, y, d, owner, trail, timeLeft, opposite, id, maxL, maxW, margin) {
    let best = null, bestScore = -1e18;
    for (let dd = 0; dd < 4; dd++) {
      if (dd === opposite) continue;
      let Lmax = 0;
      const outCells = [], outE = [];
      for (let k = 1; k <= maxL; k++) {
        const cx = x + k * DX[dd], cy = y + k * DY[dd];
        if (cx < 0 || cy < 0 || cx >= W || cy >= H) break;
        const c = cy * W + cx;
        if (walls[c] || owner[c] === id) break;
        outCells.push(c);
        outE.push(edist[c]);
        Lmax = k;
      }
      if (!Lmax) continue;
      for (let si = 0; si < 2; si++) {
        const s = (dd + 1 + 2 * si) & 3;
        let runMax = 0;
        for (let k = 1; k <= maxW; k++) {
          const lx = x + k * DX[s], ly = y + k * DY[s];
          if (lx < 0 || ly < 0 || lx >= W || ly >= H) break;
          if (owner[ly * W + lx] !== id) break;
          runMax = k;
        }
        if (!runMax) continue;
        for (let L = 1; L <= Lmax; L++) {
          const bx = x + L * DX[dd], by = y + L * DY[dd];
          let outMin = FAR;
          for (let k = 0; k < L; k++) if (outE[k] < outMin) outMin = outE[k];
          let sideMin = FAR;
          for (let Wd = 1; Wd <= runMax; Wd++) {
            const sx = bx + Wd * DX[s], sy = by + Wd * DY[s];
            const sc = sy * W + sx;
            if (walls[sc] || owner[sc] === id) break;
            if (edist[sc] < sideMin) sideMin = edist[sc];
            const steps = 2 * L + Wd;
            if (steps + 2 > timeLeft) break;
            let retMin = FAR, ok = true;
            for (let k = 1; k <= L; k++) {
              const rx = sx - k * DX[dd], ry = sy - k * DY[dd];
              if (rx < 0 || ry < 0 || rx >= W || ry >= H) { ok = false; break; }
              const rc = ry * W + rx;
              if (k === L) {
                if (owner[rc] !== id) ok = false;
                break;
              }
              if (walls[rc] || owner[rc] === id) { ok = false; break; }
              if (edist[rc] < retMin) retMin = edist[rc];
            }
            if (!ok) continue;
            let minE = outMin < sideMin ? outMin : sideMin;
            if (retMin < minE) minE = retMin;
            const remaining = steps - 1;
            const safeMargin = minE - remaining;
            if (safeMargin < margin) continue;
            const gain = L * (Wd + 1);
            const score = gain * 100 + (safeMargin > 12 ? 12 : safeMargin);
            if (score > bestScore) {
              bestScore = score;
              const dirs = new Uint8Array(steps);
              let p = 0;
              for (let k = 0; k < L; k++) dirs[p++] = dd;
              for (let k = 0; k < Wd; k++) dirs[p++] = s;
              const back = (dd + 2) & 3;
              for (let k = 0; k < L; k++) dirs[p++] = back;
              const cells = [];
              for (let k = 0; k < L; k++) cells.push(outCells[k]);
              for (let k = 1; k <= Wd; k++) cells.push((by + k * DY[s]) * W + bx + k * DX[s]);
              for (let k = 1; k < L; k++) cells.push((sy - k * DY[dd]) * W + sx - k * DX[dd]);
              best = { dirs, cells, gain, margin: safeMargin };
            }
          }
        }
      }
    }
    return best;
  }

  // Walk over own land toward a spot whose exits are better. Returns direction or -1.
  function relocate(owner, trail, id, x, y, d, timeLeft) {
    const pos = y * W + x;
    // BFS over own land
    ldist.fill(-1);
    let h = 0, t = 0;
    ldist[pos] = 0;
    Q[t++] = pos;
    const cand = [];
    while (h < t) {
      const i = Q[h++], di = ldist[i];
      if (di >= PROBE) continue;
      const cx = i % W, cy = (i / W) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = cx + DX[k], ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (ldist[j] >= 0 || owner[j] !== id) continue;
        ldist[j] = di + 1;
        Q[t++] = j;
      }
      // cheap exit proxy: open room out of this cell
      let proxy = 0;
      for (let k = 0; k < 4; k++) {
        const nx = cx + DX[k], ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (walls[j] || owner[j] === id) continue;
        proxy += 1;
      }
      const threatHere = edist[i] > 20 ? 20 : edist[i];
      if (proxy) cand.push({ i, di, proxy, threatHere });
    }
    if (!cand.length) return null;
    // probe the most promising few
    cand.sort((a, b) => b.threatHere * 2 + b.proxy - (a.threatHere * 2 + a.proxy) || a.di - b.di);
    let bestDirs = null, bestScore = -1e18;
    const lim = Math.min(cand.length, 7);
    for (let c = 0; c < lim; c++) {
      const cell = cand[c];
      const cx = cell.i % W, cy = (cell.i / W) | 0;
      const p = findPlan(cx, cy, d, owner, trail, timeLeft, (d + 2) & 3, id, MAXL, MAXW, curMargin);
      if (!p) continue;
      const sc = p.gain * 100 + (p.margin > 8 ? 8 : p.margin) * 10 - cell.di * 220;
      if (sc > bestScore) { bestScore = sc; bestDirs = { cell, p }; }
    }
    if (!bestDirs) return null;
    // path from pos to target: greedy descent of ldist recomputed from the target
    const target = bestDirs.cell.i;
    ldist.fill(-1);
    h = 0; t = 0;
    ldist[target] = 0;
    Q[t++] = target;
    while (h < t) {
      const i = Q[h++], di = ldist[i];
      const cx = i % W, cy = (i / W) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = cx + DX[k], ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (ldist[j] >= 0 || owner[j] !== id) continue;
        ldist[j] = di + 1;
        Q[t++] = j;
      }
    }
    if (ldist[pos] < 0) return null;
    const dirs = [];
    let cur = pos;
    for (let guard = 0; guard < 40; guard++) {
      if (ldist[cur] === 0) break;
      const cx = cur % W, cy = (cur / W) | 0;
      let bj = -1, bd = 0;
      for (let k = 0; k < 4; k++) {
        const nx = cx + DX[k], ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (ldist[j] < 0 || ldist[j] >= ldist[cur]) continue;
        bj = j; bd = k; break;
      }
      if (bj < 0) break;
      dirs.push(bd);
      cur = bj;
    }
    if (!dirs.length) return null;
    // no immediate reversal inside the walk
    const clean = [];
    let prev = d;
    for (const dd of dirs) {
      if (dd === ((prev + 2) & 3)) break;
      clean.push(dd);
      prev = dd;
    }
    if (!clean.length) return null;
    walk = { dirs: new Uint8Array(clean), k: 1 };
    return { dir: clean[0], score: bestScore };
  }

  return function move(obs) {
    const { me, players, owner, trail, tick } = obs;
    const id = me.id, x = me.x, y = me.y, d = me.dir;
    if (!me.alive) return d;
    const opposite = (d + 2) & 3;
    const timeLeft = LIMIT - tick;

    if (me.out === 0) {
      threat(players, id);
      // descent mode: not the area leader late in the match, so take more risk
      let leader = 0;
      for (let k = 0; k < players.length; k++) {
        const q = players[k];
        if (!q.alive || q.id === id) continue;
        if (q.area > leader) leader = q.area;
      }
      const aggr = false && leader > me.area && tick > LIMIT * 0.55 && leader > me.area * 1.25;
      curMargin = aggr ? 0 : MARGIN;
      if (walk) {
        const wd = walk.dirs[walk.k - 1];
        const c = legal(x, y, wd, id, trail);
        if (c >= 0 && owner[c] === id) {
          walk.k++;
          if (walk.k > walk.dirs.length) walk = null;
          return wd;
        }
        walk = null;
      }
      const p = findPlan(x, y, d, owner, trail, timeLeft, opposite, id, MAXL, MAXW, curMargin);
      const headScore = p ? p.gain * 100 + (p.margin > 8 ? 8 : p.margin) * 10 : -1e9;
      if ((!p || p.margin < 6 || p.gain < 14) && timeLeft > 6) {
        const alt = relocate(owner, trail, id, x, y, d, timeLeft);
        if (alt && alt.score > headScore + 150) return alt.dir;
      }
      if (p) {
        plan = { dirs: p.dirs, cells: p.cells, k: 1, end: p.dirs.length };
        if (plan.k >= plan.end) plan = null;
        return p.dirs[0];
      }
      // nothing safe: take the least risky tiny nibble rather than idling
      const nib = findPlan(x, y, d, owner, trail, timeLeft, opposite, id, 3, 3, curMargin - 1);
      if (nib) {
        plan = { dirs: nib.dirs, cells: nib.cells, k: 1, end: nib.dirs.length };
        if (plan.k >= plan.end) plan = null;
        return nib.dirs[0];
      }
      plan = null;
      let bd = d, bs = -1e18;
      for (let s = 0; s < 3; s++) {
        const dd = s === 0 ? d : s === 1 ? (d + 1) & 3 : (d + 3) & 3;
        const c = legal(x, y, dd, id, trail);
        if (c < 0) continue;
        let sc = owner[c] === id ? 100 : 0;
        const e = edist[c];
        if (e === 0) sc -= 400;
        else if (e === 1) sc -= 60;
        else if (e === 2) sc -= 8;
        if (dd === d) sc += 3;
        sc += rng() * 0.5;
        if (sc > bs) { bs = sc; bd = dd; }
      }
      return bd;
    }

    threat(players, id);
    walk = null;
    if (plan) {
      const remaining = plan.end - 1 - plan.k;
      let minE = FAR;
      const cs = plan.cells;
      for (let i = 0; i < cs.length; i++) { const e = edist[cs[i]]; if (e < minE) minE = e; }
      if (minE - remaining >= SLACK) {
        const dir = plan.dirs[plan.k];
        const c = legal(x, y, dir, id, trail);
        if (c >= 0) {
          plan.k++;
          if (plan.k >= plan.end) plan = null;
          return dir;
        }
      }
      plan = null;
    }
    landDist(owner, trail, id);
    let bd = d, bs = -1e18;
    for (let s = 0; s < 3; s++) {
      const dd = s === 0 ? d : s === 1 ? (d + 1) & 3 : (d + 3) & 3;
      const c = legal(x, y, dd, id, trail);
      if (c < 0) continue;
      let sc;
      if (ldist[c] >= 0) sc = -ldist[c] * 10;
      else sc = -1e6;
      const t2 = trail[c];
      if (t2 && t2 !== id) sc += 20;
      const e = edist[c];
      if (e === 0) sc -= 1e5;
      else if (e === 1) sc -= 200;
      else if (e === 2) sc -= 40;
      else if (e === 3) sc -= 8;
      if (dd === d) sc += 1;
      sc += rng() * 0.5;
      if (sc > bs) { bs = sc; bd = dd; }
    }
    return bd;
  };
}

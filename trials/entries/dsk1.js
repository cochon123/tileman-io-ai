// Original arena policy: clearance-certified rectangular territory loops with
// adaptive boundary relocation, safe walking plans and reactive escape handling.
export default function factory(rng, { W, H, LIMIT, count, walls, layout }) {
  const N = W * H;
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  const INF = 30000;
  const MAXR = 56;
  const WMAX = 9;
  const WALK_COST = 0.4;
  const REWARD_SLOPE = 0.12;

  const ed = new Int16Array(N);          // shortest distance to any living enemy head
  const bfsq = new Int32Array(N);
  const pref = new Int32Array((W + 1) * (H + 1)); // prefix sums of capturable cells
  const wdist = new Int16Array(N);       // walking BFS distances on own land
  const wpar = new Int32Array(N);
  const wface = new Int8Array(N);
  const wq = new Int32Array(N);

  let plan = null;

  function buildEnemyDist(players, id) {
    ed.fill(INF);
    let head = 0, tail = 0;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.alive && p.id !== id) {
        const q = p.y * W + p.x;
        if (ed[q] !== 0) { ed[q] = 0; bfsq[tail++] = q; }
      }
    }
    while (head < tail) {
      const i = bfsq[head++];
      const nd = ed[i] + 1;
      const cx = i % W, cy = (i / W) | 0;
      if (cx > 0) { const j = i - 1; if (ed[j] === INF && !walls[j]) { ed[j] = nd; bfsq[tail++] = j; } }
      if (cx < W - 1) { const j = i + 1; if (ed[j] === INF && !walls[j]) { ed[j] = nd; bfsq[tail++] = j; } }
      if (cy > 0) { const j = i - W; if (ed[j] === INF && !walls[j]) { ed[j] = nd; bfsq[tail++] = j; } }
      if (cy < H - 1) { const j = i + W; if (ed[j] === INF && !walls[j]) { ed[j] = nd; bfsq[tail++] = j; } }
    }
  }

  function buildPrefix(owner, id) {
    const pw = W + 1;
    pref.fill(0);
    for (let y = 0; y < H; y++) {
      let run = 0;
      const src = y * W;
      const dst = (y + 1) * pw;
      const prev = y * pw;
      for (let x = 0; x < W; x++) {
        const i = src + x;
        if (!walls[i] && owner[i] !== id) run++;
        pref[dst + x + 1] = pref[prev + x + 1] + run;
      }
    }
  }

  function rectCapturable(x0, y0, x1, y1) {
    const pw = W + 1;
    return pref[(y1 + 1) * pw + x1 + 1] - pref[y0 * pw + x1 + 1] -
      pref[(y1 + 1) * pw + x0] + pref[y0 * pw + x0];
  }

  // Best certified rectangular loop exiting from own cell (x,y) in direction e,
  // after w walking ticks. All loop cells must stay out of every enemy's w+R reach.
  function evalExit(x, y, e, w, id, owner, bestScoreRef) {
    const ex = DX[e], ey = DY[e];
    const p1x = x + ex, p1y = y + ey;
    if (p1x < 0 || p1y < 0 || p1x >= W || p1y >= H) return null;
    const p1 = p1y * W + p1x;
    if (walls[p1] || owner[p1] === id) return null;
    const D1 = ed[p1];
    if (D1 <= 1) return null;
    const maxR = Math.min(MAXR, D1 - 1 - w);
    if (maxR < 3) return null;
    const maxA = Math.min((maxR - 1) >> 1, 24);
    let best = null, bestScore = -1e9;
    for (let si = 1; si <= 3; si += 2) {
      const s = (e + si) & 3;
      const sx = DX[s], sy = DY[s];
      for (let a = 1; a <= maxA; a++) {
        const fx = x + ex * a, fy = y + ey * a;
        if (fx < 0 || fy < 0 || fx >= W || fy >= H) break;
        const fi = fy * W + fx;
        if (walls[fi] || owner[fi] === id) break;
        const maxB = maxR - 2 * a;
        for (let b = 1; b <= maxB; b++) {
          const R = 2 * a + b;
          const total = w + R;
          const tx = x + ex * a + sx * b, ty = y + ey * a + sy * b;
          if (tx < 0 || ty < 0 || tx >= W || ty >= H) break;
          const ti = ty * W + tx;
          if (walls[ti] || owner[ti] === id) break;
          const lx = x + sx * b, ly = y + sy * b;
          if (lx < 0 || ly < 0 || lx >= W || ly >= H) break;
          const li = ly * W + lx;
          if (owner[li] !== id) continue;
          let ok = true;
          for (let k = 1; k <= a; k++) {
            const cx = x + ex * k, cy = y + ey * k;
            if (ed[cy * W + cx] <= total) { ok = false; break; }
          }
          if (!ok) continue;
          for (let j = 1; j <= b && ok; j++) {
            const cx = x + ex * a + sx * j, cy = y + ey * a + sy * j;
            if (ed[cy * W + cx] <= total) ok = false;
          }
          if (!ok) continue;
          for (let k = 1; k < a; k++) {
            const cx = x + ex * k + sx * b, cy = y + ey * k + sy * b;
            if (cx < 0 || cy < 0 || cx >= W || cy >= H) { ok = false; break; }
            const ci = cy * W + cx;
            if (walls[ci] || owner[ci] === id) { ok = false; break; }
            if (ed[ci] <= total) { ok = false; break; }
          }
          if (!ok || ed[li] <= total) continue;
          const ax = x + ex, ay = y + ey;
          const rminx = Math.min(ax, fx, tx, lx), rmaxx = Math.max(ax, fx, tx, lx);
          const rminy = Math.min(ay, fy, ty, ly), rmaxy = Math.max(ay, fy, ty, ly);
          const gain = rectCapturable(rminx, rminy, rmaxx, rmaxy);
          if (gain <= 0) continue;
          const score = gain - R * REWARD_SLOPE - w * WALK_COST;
          if (score > bestScore) {
            bestScore = score;
            best = { e, s, a, b, R, gain, score, x, y, w };
          }
        }
      }
    }
    return best;
  }

  // Search safe walking plans on own territory to any nearby exit, plus local loops.
  function findLandPlan(me, owner) {
    const id = me.id, x = me.x, y = me.y, pos = y * W + x;
    let best = null, bestScore = -1e9;
    wdist.fill(-1);
    let qh = 0, qt = 0;
    wdist[pos] = 0;
    wface[pos] = me.dir;
    wq[qt++] = pos;
    while (qh < qt) {
      const ci = wq[qh++];
      const w = wdist[ci];
      const cx = ci % W, cy = (ci / W) | 0;
      const face = wface[ci];
      for (let q = 0; q < 4; q++) {
        if (q === ((face + 2) & 3)) continue;
        const nx = cx + DX[q], ny = cy + DY[q];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (walls[ni] || owner[ni] === id) continue;
        const cand = evalExit(cx, cy, q, w, id, owner);
        if (cand && cand.score > bestScore) { bestScore = cand.score; best = cand; }
      }
      if (w >= WMAX) continue;
      const nw = w + 1;
      for (let nd = 0; nd < 4; nd++) {
        if (ci === pos && nd === ((me.dir + 2) & 3)) continue;
        const nx = cx + DX[nd], ny = cy + DY[nd];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (wdist[j] >= 0 || walls[j] || owner[j] !== id) continue;
        if (ed[j] <= nw) continue; // walking cell would be collidable on arrival
        wdist[j] = nw;
        wpar[j] = ci;
        wface[j] = nd;
        wq[qt++] = j;
      }
    }
    return best;
  }

  function makePlan(startPos, loop, walkDirs, walkCells) {
    const { x, y, e, s, a, b } = loop;
    const ex = DX[e], ey = DY[e], sx = DX[s], sy = DY[s];
    const cells = walkCells.slice();
    const dirs = walkDirs.slice();
    for (let k = 1; k <= a; k++) {
      cells.push((y + ey * k) * W + x + ex * k);
      dirs.push(e);
    }
    for (let j = 1; j <= b; j++) {
      cells.push((y + ey * a + sy * j) * W + x + ex * a + sx * j);
      dirs.push(s);
    }
    for (let k = a - 1; k >= 0; k--) {
      cells.push((y + ey * k + sy * b) * W + x + ex * k + sx * b);
      dirs.push((e + 2) & 3);
    }
    return { cells, dirs, idx: 0, walkCount: walkCells.length, startPos };
  }

  function buildLandPlan(me, owner) {
    const best = findLandPlan(me, owner);
    if (!best) return null;
    const startPos = me.y * W + me.x;
    let cur = best.y * W + best.x;
    const walkCells = [], walkDirs = [];
    if (cur !== startPos) {
      while (cur !== startPos) {
        walkCells.push(cur);
        walkDirs.push(wface[cur]);
        cur = wpar[cur];
      }
      walkCells.reverse();
      walkDirs.reverse();
    }
    return makePlan(startPos, best, walkDirs, walkCells);
  }

  function nextPossible(enemy, x, y) {
    const ex = enemy.x, ey = enemy.y, d = enemy.dir;
    for (let i = 0; i < 4; i++) {
      if (i === ((d + 2) & 3)) continue;
      if (ex + DX[i] === x && ey + DY[i] === y) return true;
    }
    return false;
  }

  // Fallback walk when no certified loop is available nearby.
  function chooseFallbackMove(me, players, owner, trail) {
    const x = me.x, y = me.y, d = me.dir, id = me.id;
    const dirs = [d, (d + 1) & 3, (d + 3) & 3];
    let bestDir = -1, bestScore = -1e9;
    for (let di = 0; di < 3; di++) {
      const nd = dirs[di];
      const nx = x + DX[nd], ny = y + DY[nd];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (walls[ni] || trail[ni] === id) continue;
      let score = 0;
      let coll = false;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.alive && p.id !== id && nextPossible(p, nx, ny)) { coll = true; break; }
      }
      if (coll) score -= 5000;
      score += Math.min(ed[ni], 40) * 2.0;
      if (owner[ni] === id) score += 4;
      else score -= 30;
      // prefer open adjacent cells with high clearance
      if (owner[ni] === id) {
        for (let q = 0; q < 4; q++) {
          const ux = nx + DX[q], uy = ny + DY[q];
          if (ux < 0 || uy < 0 || ux >= W || uy >= H) continue;
          const ui = uy * W + ux;
          if (!walls[ui] && owner[ui] !== id) score += Math.min(ed[ui], 30) * 0.15;
        }
      }
      if (nd === d) score += 0.5;
      score += rng() * 1e-3;
      if (score > bestScore) { bestScore = score; bestDir = nd; }
    }
    if (bestDir < 0) {
      for (let di = 0; di < 3; di++) {
        const nd = dirs[di];
        const nx = x + DX[nd], ny = y + DY[nd];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (!walls[ni] && trail[ni] !== id) return nd;
      }
      return d;
    }
    return bestDir;
  }

  // Emergency handling while outside with active trail and no valid plan.
  function emergencyMove(me, players, owner, trail) {
    const x = me.x, y = me.y, d = me.dir, id = me.id;
    buildEnemyDist(players, id);
    const dirs = [d, (d + 1) & 3, (d + 3) & 3];
    const dist = new Int16Array(N);
    dist.fill(-1);
    const q = new Int32Array(N);
    let qh = 0, qt = 0;
    for (let i = 0; i < N; i++) if (owner[i] === id) { dist[i] = 0; q[qt++] = i; }
    while (qh < qt) {
      const i = q[qh++];
      if (dist[i] >= 60) continue;
      const cx = i % W, cy = (i / W) | 0, nd = dist[i] + 1;
      if (cx > 0) { const j = i - 1; if (dist[j] < 0 && !walls[j] && trail[j] !== id) { dist[j] = nd; q[qt++] = j; } }
      if (cx < W - 1) { const j = i + 1; if (dist[j] < 0 && !walls[j] && trail[j] !== id) { dist[j] = nd; q[qt++] = j; } }
      if (cy > 0) { const j = i - W; if (dist[j] < 0 && !walls[j] && trail[j] !== id) { dist[j] = nd; q[qt++] = j; } }
      if (cy < H - 1) { const j = i + W; if (dist[j] < 0 && !walls[j] && trail[j] !== id) { dist[j] = nd; q[qt++] = j; } }
    }
    let bestDir = -1, bestScore = -1e9;
    for (let di = 0; di < 3; di++) {
      const nd = dirs[di];
      const nx = x + DX[nd], ny = y + DY[nd];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (walls[ni] || trail[ni] === id) continue;
      let score = 0;
      if (owner[ni] === id) score += 200;
      else if (dist[ni] >= 0) score -= dist[ni] * 12;
      else score -= 400;
      score += Math.min(ed[ni], 20) * 4;
      let coll = false;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.alive && p.id !== id && nextPossible(p, nx, ny)) { coll = true; break; }
      }
      if (coll) score -= 300;
      if (trail[ni] && trail[ni] !== id) score += 120;
      score += rng() * 1e-3;
      if (score > bestScore) { bestScore = score; bestDir = nd; }
    }
    return bestDir >= 0 ? bestDir : d;
  }

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id, x = me.x, y = me.y, pos = y * W + x;

    if (plan) {
      const idx = plan.idx;
      if (idx >= 0 && idx < plan.cells.length) {
        const prev = idx === 0 ? plan.startPos : plan.cells[idx - 1];
        if (prev === pos) {
          const nx = plan.cells[idx];
          const tx = nx % W, ty = (nx / W) | 0;
          if (tx >= 0 && ty >= 0 && tx < W && ty < H && !walls[nx]) {
            const dir = plan.dirs[idx];
            if (idx < plan.walkCount) {
              if (owner[nx] === id) {
                plan.idx++;
                return dir;
              }
              plan = null;
            } else {
              const isOwn = owner[nx] === id;
              const last = idx === plan.cells.length - 1;
              if (trail[nx] === id) {
                plan = null;
              } else if (idx === plan.walkCount) {
                // first step of the loop, leaving own territory
                if (isOwn || last) plan = null;
                else {
                  plan.idx++;
                  return dir;
                }
                if (isOwn) return dir;
              } else if (isOwn) {
                // closure, planned or earlier own land
                plan = null;
                return dir;
              } else if (!last) {
                plan.idx++;
                return dir;
              } else {
                // planned landing is no longer ours
                plan = null;
              }
            }
          } else plan = null;
        } else plan = null;
      } else plan = null;
    }

    if (me.out > 0) return emergencyMove(me, players, owner, trail);

    // On own land without an active plan.
    buildEnemyDist(players, id);
    buildPrefix(owner, id);
    plan = buildLandPlan(me, owner);
    if (plan) {
      const dir = plan.dirs[0];
      plan.idx = 1;
      if (plan.idx >= plan.cells.length) plan = null;
      return dir;
    }
    return chooseFallbackMove(me, players, owner, trail);
  };
}

// Loop-planner policy: evaluates rectangular excursions from border cells of own land,
// filters them by enemy-reach timing, hunts exposed enemy trails, and retreats when threatened.
export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const K = 0; // slack for enemy reach filter
  const queue = new Int32Array(N);
  const dist = new Int16Array(N);
  const par = new Int8Array(N); // direction used to arrive (own-walk) / first step (bfsFirst)
  const dE = new Int16Array(N);
  const hd = new Uint8Array(N);
  const eq = new Int32Array(N);
  const stamp = new Int32Array(N);
  let stampId = 0;
  let plan = null,
    pi = 0,
    ex = -1,
    ey = -1;
  let mine = [];

  function inb(x, y) {
    return x >= 0 && y >= 0 && x < W && y < H;
  }

  // BFS from (sx,sy) to nearest target; returns {dir, d} or null. blocked: my trail, walls, hd marks.
  function bfsFirst(sx, sy, id, trail, owner, mode, maxD, useHd) {
    stampId++;
    let qh = 0,
      qt = 0;
    const s = sy * W + sx;
    stamp[s] = stampId;
    dist[s] = 0;
    queue[qt++] = s;
    while (qh < qt) {
      const c = queue[qh++];
      const cx = c % W,
        cy = (c / W) | 0,
        d = dist[c];
      if (d >= maxD) continue;
      for (let k = 0; k < 4; k++) {
        const nx = cx + DX[k],
          ny = cy + DY[k];
        if (!inb(nx, ny)) continue;
        const n = ny * W + nx;
        if (stamp[n] === stampId || walls[n] || trail[n] === id) continue;
        if (useHd && hd[n]) continue;
        stamp[n] = stampId;
        dist[n] = d + 1;
        par[n] = c === s ? k : par[c];
        const hit = mode === 0 ? owner[n] === id : trail[n] !== 0 && trail[n] !== id;
        if (hit) return { dir: par[n], d: d + 1 };
        queue[qt++] = n;
      }
    }
    return null;
  }

  return function decide({ me, players, owner, trail, tick }) {
    const id = me.id,
      x = me.x,
      y = me.y,
      dir = me.dir;
    const c0 = y * W + x;
    if (me.out > 0) {
      if (mine.length === 0 || mine[mine.length - 1] !== c0) mine.push(c0);
    } else mine.length = 0;
    if (plan && (x !== ex || y !== ey)) plan = null;

    // enemy heads
    const heads = [];
    for (const q of players)
      if (q.alive && q.id !== id) heads.push(q);
    // head-on danger marks
    const marked = [];
    for (const q of heads)
      for (let k = 0; k < 4; k++) {
        const nx = q.x + DX[k],
          ny = q.y + DY[k];
        if (inb(nx, ny)) {
          const n = ny * W + nx;
          if (!hd[n]) {
            hd[n] = 1;
            marked.push(n);
          }
        }
      }
    const clear = () => {
      for (const n of marked) hd[n] = 0;
    };
    const finish = (d) => {
      clear();
      ex = x + DX[d];
      ey = y + DY[d];
      return d;
    };

    // valid moves
    const moves = [];
    for (const d of [dir, (dir + 1) % 4, (dir + 3) % 4]) {
      const nx = x + DX[d],
        ny = y + DY[d];
      if (!inb(nx, ny)) continue;
      const n = ny * W + nx;
      if (walls[n] || trail[n] === id) continue;
      moves.push(d);
    }
    if (!moves.length) {
      plan = null;
      return finish(dir);
    }
    const nOf = (d) => (y + DY[d]) * W + x + DX[d];
    const ok = (d) => moves.includes(d);
    // immediate kills
    for (const d of moves) {
      const t = trail[nOf(d)];
      if (t && t !== id && !hd[nOf(d)] ) {
        plan = null;
        return finish(d);
      }
    }
    for (const d of moves) {
      const t = trail[nOf(d)];
      if (t && t !== id) {
        plan = null;
        return finish(d);
      }
    }

    const notReverse = (d) => d !== (dir + 2) % 4;

    function goHome() {
      let r = bfsFirst(x, y, id, trail, owner, 0, 400, true);
      if (!r) r = bfsFirst(x, y, id, trail, owner, 0, 400, false);
      if (r && ok(r.dir)) return r.dir;
      const safe = moves.filter((d) => !hd[nOf(d)]);
      return (safe.length ? safe : moves)[0];
    }

    if (me.out > 0) {
      // remaining plan length
      let R = plan ? plan.length - pi : -1;
      if (R < 0) {
        const r = bfsFirst(x, y, id, trail, owner, 0, 400, false);
        R = r ? r.d : 999;
      }
      let dmin = 999;
      for (const q of heads)
        for (const m of mine) {
          const dd = Math.abs(q.x - (m % W)) + Math.abs(q.y - ((m / W) | 0));
          if (dd < dmin) dmin = dd;
        }
      const danger = dmin <= R - 0;
      if (plan && !danger) {
        const d = plan[pi];
        if (ok(d) && notReverse(d) && !hd[nOf(d)]) {
          pi++;
          if (pi >= plan.length) plan = null;
          return finish(d);
        }
      }
      plan = null;
      return finish(goHome());
    }

    // at home
    // hunting
    let anyOut = false;
    for (const q of heads) if (q.out > 0) anyOut = true;
    if (anyOut && tick < LIMIT - 20) {
      const r = bfsFirst(x, y, id, trail, owner, 1, 4, true);
      if (r && ok(r.dir) && notReverse(r.dir)) {
        plan = null;
        return finish(r.dir);
      }
    }
    if (plan) {
      const d = plan[pi];
      if (ok(d) && notReverse(d) && !hd[nOf(d)]) {
        pi++;
        if (pi >= plan.length) plan = null;
        return finish(d);
      }
      plan = null;
    }
    // plan a new excursion
    if (tick < LIMIT - 12) {
      const p = planLoop();
      if (p) {
        plan = p;
        pi = 0;
        const d = plan[pi];
        if (ok(d) && notReverse(d) && !hd[nOf(d)]) {
          pi++;
          if (pi >= plan.length) plan = null;
          return finish(d);
        }
        plan = null;
      }
    }
    // idle inside own land
    const inHome = moves.filter((d) => owner[nOf(d)] === id && !hd[nOf(d)]);
    if (inHome.length) return finish(inHome.includes(dir) && rng() < 0.9 ? dir : inHome[(rng() * inHome.length) | 0]);
    const safe = moves.filter((d) => !hd[nOf(d)]);
    return finish((safe.length ? safe : moves)[0]);

    function planLoop() {
      // own-walk BFS
      stampId++;
      let qh = 0,
        qt = 0;
      stamp[c0] = stampId;
      dist[c0] = 0;
      par[c0] = -1;
      queue[qt++] = c0;
      while (qh < qt) {
        const c = queue[qh++];
        if (dist[c] >= 22) continue;
        const cx = c % W,
          cy = (c / W) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = cx + DX[k],
            ny = cy + DY[k];
          if (!inb(nx, ny)) continue;
          const n = ny * W + nx;
          if (stamp[n] === stampId || owner[n] !== id || walls[n]) continue;
          stamp[n] = stampId;
          dist[n] = dist[c] + 1;
          par[n] = k;
          queue[qt++] = n;
        }
      }
      const ownCount = qt;
      // enemy reach map
      dE.fill(999);
      let eh = 0,
        et = 0;
      
      for (const q of heads) {
        const c = q.y * W + q.x;
        dE[c] = 0;
        eq[et++] = c;
      }
      while (eh < et) {
        const c = eq[eh++];
        const dd = dE[c];
        if (dd >= 70) continue;
        const cx = c % W,
          cy = (c / W) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = cx + DX[k],
            ny = cy + DY[k];
          if (!inb(nx, ny)) continue;
          const n = ny * W + nx;
          if (dE[n] !== 999 || walls[n]) continue;
          dE[n] = dd + 1;
          eq[et++] = n;
        }
      }
      // collect border pairs
      const pairs = [];
      for (let j = 0; j < ownCount; j++) {
        const c = queue[j];
        const cx = c % W,
          cy = (c / W) | 0;
        for (let o = 0; o < 4; o++) {
          const nx = cx + DX[o],
            ny = cy + DY[o];
          if (!inb(nx, ny)) continue;
          const n = ny * W + nx;
          if (owner[n] === id || walls[n]) continue;
          pairs.push(c * 4 + o);
        }
      }
      if (!pairs.length) return null;
      const stride = Math.max(1, Math.ceil(pairs.length / 70));
      let best = null,
        bestScore = 0;
      const AS = [2, 3, 4, 6, 8, 10, 13, 17, 22],
        BS = [2, 3, 5, 7, 9, 12, 15, 19, 24];
      const left = LIMIT - tick - 1;
      for (let pj = (rng() * stride) | 0; pj < pairs.length; pj += stride) {
        const s = (pairs[pj] / 4) | 0,
          o = pairs[pj] & 3;
        const sx = s % W,
          sy = (s / W) | 0;
        const walk = dist[s];
        for (let sd = 1; sd <= 3; sd += 2) {
          const side = (o + sd) % 4;
          for (const a of AS)
            for (const b of BS) {
              const len = 2 * a + b;
              const tEnd = walk + len;
              if (tEnd > left) continue;
              // bounds & walls & path check
              const ex2 = sx + DX[o] * a + DX[side] * b,
                ey2 = sy + DY[o] * a + DY[side] * b;
              const sex = sx + DX[side] * b,
                sey = sy + DY[side] * b;
              if (!inb(ex2, ey2) || !inb(sex, sey)) continue;
              if (owner[sey * W + sex] !== id) continue;
              let bad = false,
                danger = false;
              let t = walk;
              let cx = sx,
                cy = sy;
              const legs = [
                [o, a],
                [side, b],
                [(o + 2) % 4, a],
              ];
              for (const [d, n] of legs) {
                for (let k = 0; k < n; k++) {
                  cx += DX[d];
                  cy += DY[d];
                  t++;
                  const c = cy * W + cx;
                  if (walls[c] || trail[c] === id) {
                    bad = true;
                    break;
                  }
                  if (owner[c] !== id && dE[c] + K <= tEnd) {
                    danger = true;
                  }
                }
                if (bad) break;
              }
              if (bad || danger) continue;
              // gain
              let gain = 0;
              for (let k = 1; k <= a; k++)
                for (let j = 0; j <= b; j++) {
                  const gx = sx + DX[o] * k + DX[side] * j,
                    gy = sy + DY[o] * k + DY[side] * j;
                  const g = gy * W + gx;
                  if (owner[g] !== id && !walls[g]) gain++;
                }
              const score = gain / (walk * 1.5 + len + 1);
              if (score > bestScore) {
                bestScore = score;
                best = { s, o, side, a, b, walk };
              }
            }
        }
      }
      if (!best) return null;
      // build plan
      const walkDirs = [];
      let c = best.s;
      while (c !== c0) {
        const k = par[c];
        walkDirs.push(k);
        c = c - DX[k] - DY[k] * W;
      }
      walkDirs.reverse();
      const out = walkDirs;
      for (let k = 0; k < best.a; k++) out.push(best.o);
      for (let k = 0; k < best.b; k++) out.push(best.side);
      for (let k = 0; k < best.a; k++) out.push((best.o + 2) % 4);
      return out;
    }
  };
}

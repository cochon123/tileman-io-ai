// Loop-planner policy: rectangular excursions from own land, scored by gain/length,
// vetted against enemy reach-time (multi-source BFS), with abort-to-home fallback.
export default function factory(rng, { W, H, LIMIT, count, walls, layout }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const dE = new Int16Array(N);
  const q = new Int32Array(N);
  const seen = new Int32Array(N); // BFS stamps for home search
  const first = new Int8Array(N);
  const dist = new Int16Array(N);
  let stamp = 0;
  let plan = null;
  const ALPHA0 = 0.9, MARGIN = 1, OV = 20, LM = 24; const LADDER = [0.9];
  const CAP = 70;

  function enemyReach(me, players) {
    dE.fill(999);
    let h = 0,
      t = 0;
    for (const p of players) {
      if (!p.alive || p.id === me.id) continue;
      const c = p.y * W + p.x;
      dE[c] = 0;
      q[t++] = c;
    }
    while (h < t) {
      const c = q[h++];
      const d = dE[c];
      if (d >= CAP) continue;
      const x = c % W;
      let n;
      if (x > 0 && dE[(n = c - 1)] === 999 && !walls[n]) {
        dE[n] = d + 1;
        q[t++] = n;
      }
      if (x < W - 1 && dE[(n = c + 1)] === 999 && !walls[n]) {
        dE[n] = d + 1;
        q[t++] = n;
      }
      if (c >= W && dE[(n = c - W)] === 999 && !walls[n]) {
        dE[n] = d + 1;
        q[t++] = n;
      }
      if (c < N - W && dE[(n = c + W)] === 999 && !walls[n]) {
        dE[n] = d + 1;
        q[t++] = n;
      }
    }
  }

  function free(x, y, me, trail) {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const c = y * W + x;
    return !walls[c] && trail[c] !== me.id;
  }

  // BFS to nearest own cell; returns first direction or -1
  function homeStep(me, owner, trail, useDanger) {
    stamp++;
    let h = 0,
      t = 0;
    const rev = (me.dir + 2) % 4;
    for (let d = 0; d < 4; d++) {
      if (d === rev) continue;
      const x = me.x + DX[d],
        y = me.y + DY[d];
      if (!free(x, y, me, trail)) continue;
      const c = y * W + x;
      if (useDanger && dE[c] <= 1) continue;
      if (seen[c] === stamp) continue;
      seen[c] = stamp;
      first[c] = d;
      dist[c] = 1;
      q[t++] = c;
    }
    while (h < t) {
      const c = q[h++];
      if (owner[c] === me.id) return first[c];
      const dd = dist[c];
      if (dd > 80) continue;
      const x = c % W,
        y = (c / W) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d],
          ny = y + DY[d];
        if (!free(nx, ny, me, trail)) continue;
        const n = ny * W + nx;
        if (seen[n] === stamp) continue;
        if (useDanger && dE[n] <= dd + 1) continue;
        seen[n] = stamp;
        first[n] = first[c];
        dist[n] = dd + 1;
        q[t++] = n;
      }
    }
    return -1;
  }

  // simulate a list of segments from (x,y); returns {cells, ok}
  // cells: array of cell idx visited; stops once on own land after having left it
  function simulate(me, owner, trail, segs, maxLen) {
    let x = me.x,
      y = me.y;
    const cells = [];
    let left = me.out > 0;
    for (const [d, n] of segs) {
      for (let s = 0; s < n; s++) {
        x += DX[d];
        y += DY[d];
        if (!free(x, y, me, trail)) return null;
        const c = y * W + x;
        cells.push(c);
        if (owner[c] === me.id) {
          if (left) return cells;
        } else {
          left = true;
        }
        if (cells.length > maxLen) return null;
      }
    }
    return left ? null : cells; // incomplete if left and not back home
  }

  function danger(cells, me, owner, ALPHA = ALPHA0) {
    // cells with index i (time i+1). Exposed from first off-land cell until home.
    const P = cells.length;
    let firstOff = -1;
    for (let i = 0; i < P; i++) if (owner[cells[i]] !== me.id) { firstOff = i; break; }
    if (firstOff < 0) {
      for (let i = 0; i < Math.min(P, 2); i++) if (dE[cells[i]] <= i + 1) return true;
      return false;
    }
    for (let i = 0; i < P; i++) {
      const c = cells[i];
      const de = dE[c];
      if (de <= i + 1) return true;
      if (i >= firstOff && owner[c] !== me.id && de <= P * ALPHA + MARGIN) return true;
    }
    return false;
  }

  function choosePlan(me, owner, trail, tick, players, AL) {
    const budget = LIMIT - tick - 3;
    let best = null,
      bestScore = 0;
    for (let d = 0; d < 4; d++) {
      if (d === (me.dir + 2) % 4) continue;
      // ray within own land
      let x = me.x,
        y = me.y,
        k = 0;
      let ok = true;
      while (true) {
        const nx = x + DX[d],
          ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) { ok = false; break; }
        const c = ny * W + nx;
        if (walls[c] || trail[c] === me.id) { ok = false; break; }
        if (owner[c] !== me.id) break;
        x = nx;
        y = ny;
        k++;
        if (k > 25) { ok = false; break; }
      }
      if (!ok) continue;
      for (let si = 0; si < 2; si++) {
        const s = si ? (d + 1) % 4 : (d + 3) % 4;
        for (let L = 2; L <= LM; L += (L < 8 ? 2 : 4)) {
          for (let Wd = 2; Wd <= LM; Wd += (Wd < 8 ? 2 : 4)) {
            if (k + L + Wd + L + 2 > budget) continue;
           for (let v = 0; v < 2; v++) {
            const segs = v ? [[d, k + L], [s, Wd], [(d + 2) % 4, L], [(s + 2) % 4, Wd + 1]] : [[d, k + L], [s, Wd], [(d + 2) % 4, L + k + 6]];
            const cells = simulate(me, owner, trail, segs, 110);
            if (!cells) continue;
            const P = cells.length;
            if (P + 1 > budget) continue;
            if (danger(cells, me, owner, AL)) continue;
            // gain over bounding box
            let gain = 0;
            const ex = x,
              ey = y;
            for (let a = 1; a <= L; a++) {
              for (let b = 0; b <= Wd; b++) {
                const gx = ex + DX[d] * a + DX[s] * b,
                  gy = ey + DY[d] * a + DY[s] * b;
                if (gx < 0 || gy < 0 || gx >= W || gy >= H) continue;
                const c = gy * W + gx;
                if (walls[c] || owner[c] === me.id) continue;
                gain += owner[c] ? 1.6 : 1;
              }
            }
            const score = gain / (P + OV);
            if (score > bestScore) {
              bestScore = score;
              best = { segs, i: 0, used: 0, left: false };
            }
           }
          }
        }
      }
    }
    return best;
  }

  function legal(me, d, trail) {
    if (d === (me.dir + 2) % 4) return false;
    return free(me.x + DX[d], me.y + DY[d], me, trail);
  }

  function wander(me, owner, trail) {
    // stay on own land if possible; else any free move
    const order = [me.dir, (me.dir + 1) % 4, (me.dir + 3) % 4];
    if (rng() < 0.3) order.push(order.shift());
    let best = -1,
      bs = -1e9;
    for (const d of order) {
      if (!legal(me, d, trail)) continue;
      const c = (me.y + DY[d]) * W + me.x + DX[d];
      let s = owner[c] === me.id ? 10 : 0;
      s -= dE[c] <= 2 ? 50 : 0;
      s += rng();
      if (s > bs) { bs = s; best = d; }
    }
    return best;
  }

  return ({ me, players, owner, trail, tick }) => {
    const myTrail = me.out > 0;
    enemyReach(me, players);

    if (plan && plan.left && !myTrail) plan = null;
    if (plan) {
      // advance segment pointer
      while (plan.i < plan.segs.length && plan.used >= plan.segs[plan.i][1]) {
        plan.i++;
        plan.used = 0;
      }
      if (plan.i >= plan.segs.length) plan = null;
    }
    if (plan) {
      const rest = [[plan.segs[plan.i][0], plan.segs[plan.i][1] - plan.used], ...plan.segs.slice(plan.i + 1)];
      const cells = simulate(me, owner, trail, rest, 120);
      const d = plan.segs[plan.i][0];
      if (cells && !(d === (me.dir + 2) % 4) && !danger(cells, me, owner)) {
        plan.used++;
        if (myTrail || owner[(me.y + DY[d]) * W + me.x + DX[d]] !== me.id) plan.left = true;
        return d;
      }
      plan = null;
    }
    if (myTrail) {
      let d = homeStep(me, owner, trail, true);
      if (d < 0) d = homeStep(me, owner, trail, false);
      if (d >= 0) return d;
      const w = wander(me, owner, trail);
      return w >= 0 ? w : me.dir;
    }
    let np = null; for (const AL of LADDER) { np = choosePlan(me, owner, trail, tick, players, AL); if (np) break; }
    if (np) {
      plan = np;
      const d = plan.segs[0][0];
      plan.used = 1;
      if (owner[(me.y + DY[d]) * W + me.x + DX[d]] !== me.id) plan.left = true;
      return d;
    }
    const w = wander(me, owner, trail);
    return w >= 0 ? w : me.dir;
  };
}

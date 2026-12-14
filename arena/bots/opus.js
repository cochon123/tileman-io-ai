// Opus: safety-bounded rectangle raider.
// Leaves home only on loops whose every trail cell stays farther (in enemy
// moves) than the loop's finish time, re-checks that bound every tick, and
// retreats along the shortest trail-free path home the moment it breaks.
export default function factory(rng, { W, H, LIMIT }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const INF = 30000;
  const MARGIN = 1; // extra enemy moves of slack demanded on every trail cell
  const KIN = Math.max(8, Math.round(Math.min(W, H) / 4)); // max walk inside home before exit
  const LMAX = Math.max(6, Math.round(Math.min(W, H) * 0.4));
  const MMAX = LMAX;
  const ENEMY_W = 1.35; // value of stealing an enemy cell vs claiming an empty one
  const HUNT = 16; // max distance to chase an enemy trail

  const D = new Int16Array(N); // return distance, my trail blocks
  const E = new Int16Array(N); // min enemy moves (plan-time field)
  const Q = new Int32Array(N);
  const PW = W + 1;
  const P = new Float32Array(PW * (H + 1)); // prefix sums of capture value

  let plan = null,
    pi = 0,
    px = -1,
    py = -1;
  let foes = [],
    nf = 0;

  // Manhattan reach of the nearest enemy head, +2 if the cell is straight behind it.
  function eAt(x, y) {
    let best = INF;
    for (let k = 0; k < nf; k++) {
      const q = foes[k],
        ax = x - q.x,
        ay = y - q.y;
      let d = (ax < 0 ? -ax : ax) + (ay < 0 ? -ay : ay);
      if (
        d > 0 &&
        ((ax === 0 && ay * DY[q.dir] < 0) || (ay === 0 && ax * DX[q.dir] < 0))
      )
        d += 2;
      if (d < best) best = d;
    }
    return best;
  }

  function bfsReturn(owner, trail, id) {
    let end = 0;
    for (let i = 0; i < N; i++) {
      if (owner[i] === id && trail[i] !== id) {
        D[i] = 0;
        Q[end++] = i;
      } else D[i] = INF;
    }
    for (let h = 0; h < end; h++) {
      const i = Q[h],
        x = i % W,
        nd = D[i] + 1;
      if (x > 0 && D[i - 1] === INF && trail[i - 1] !== id)
        ((D[i - 1] = nd), (Q[end++] = i - 1));
      if (x < W - 1 && D[i + 1] === INF && trail[i + 1] !== id)
        ((D[i + 1] = nd), (Q[end++] = i + 1));
      if (i >= W && D[i - W] === INF && trail[i - W] !== id)
        ((D[i - W] = nd), (Q[end++] = i - W));
      if (i < N - W && D[i + W] === INF && trail[i + W] !== id)
        ((D[i + W] = nd), (Q[end++] = i + W));
    }
  }

  function bfsEnemy() {
    E.fill(INF);
    let end = 0;
    for (let k = 0; k < nf; k++) {
      const i = foes[k].y * W + foes[k].x;
      if (E[i]) ((E[i] = 0), (Q[end++] = i));
    }
    for (let h = 0; h < end; h++) {
      const i = Q[h],
        x = i % W,
        nd = E[i] + 1;
      if (x > 0 && E[i - 1] === INF) ((E[i - 1] = nd), (Q[end++] = i - 1));
      if (x < W - 1 && E[i + 1] === INF) ((E[i + 1] = nd), (Q[end++] = i + 1));
      if (i >= W && E[i - W] === INF) ((E[i - W] = nd), (Q[end++] = i - W));
      if (i < N - W && E[i + W] === INF) ((E[i + W] = nd), (Q[end++] = i + W));
    }
  }

  function buildPrefix(owner, id) {
    for (let y = 0; y < H; y++) {
      let row = 0;
      const o = y * W,
        po = (y + 1) * PW,
        pp = y * PW;
      for (let x = 0; x < W; x++) {
        const v = owner[o + x];
        row += v === id ? 0 : v ? ENEMY_W : 1;
        P[po + x + 1] = P[pp + x + 1] + row;
      }
    }
  }
  function rectSum(x0, y0, x1, y1) {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 >= W) x1 = W - 1;
    if (y1 >= H) y1 = H - 1;
    return (
      P[(y1 + 1) * PW + x1 + 1] -
      P[y0 * PW + x1 + 1] -
      P[(y1 + 1) * PW + x0] +
      P[y0 * PW + x0]
    );
  }

  // Choose the best safe rectangle loop starting from the head while at home.
  function makePlan(me, owner, id, tick) {
    bfsEnemy();
    buildPrefix(owner, id);
    const left = LIMIT - tick;
    let best = 0,
      bestPlan = null;
    for (const d of [me.dir, (me.dir + 1) % 4, (me.dir + 3) % 4]) {
      const dx = DX[d],
        dy = DY[d];
      let x = me.x,
        y = me.y,
        k = 0;
      while (true) {
        x += dx;
        y += dy;
        k++;
        if (x < 0 || y < 0 || x >= W || y >= H || k > KIN) break;
        if (owner[y * W + x] !== id) break;
      }
      if (x < 0 || y < 0 || x >= W || y >= H || k > KIN) continue;
      // (x,y) = exit cell reached after k moves.
      const ex = x,
        ey = y;
      let leg1Min = INF;
      for (let L = 1; L <= LMAX; L++) {
        const cx = ex + dx * (L - 1),
          cy = ey + dy * (L - 1);
        if (cx < 0 || cy < 0 || cx >= W || cy >= H) break;
        const ci = cy * W + cx;
        if (owner[ci] === id) break;
        if (E[ci] < leg1Min) leg1Min = E[ci];
        const base = k + L - 1;
        if (leg1Min <= base + 2 + MARGIN) break;
        for (const s of [(d + 1) % 4, (d + 3) % 4]) {
          const sx = DX[s],
            sy = DY[s];
          let m2 = leg1Min;
          for (let M = 1; M <= MMAX; M++) {
            const ax = cx + sx * M,
              ay = cy + sy * M;
            if (ax < 0 || ay < 0 || ax >= W || ay >= H) break;
            const ai = ay * W + ax;
            let F, threat;
            if (owner[ai] === id) {
              F = base + M;
              if (m2 > F + MARGIN && F <= left) {
                const g =
                  rectSum(ex, ey, cx + sx * (M - 1), cy + sy * (M - 1)) /
                  (F + 2);
                if (g > best) ((best = g), (bestPlan = [d, k + L - 1, s, M]));
              }
              break;
            }
            if (E[ai] < m2) m2 = E[ai];
            if (m2 <= base + M + 1 + MARGIN) break;
            // straight return against d
            let rx = ax,
              ry = ay,
              R = 0;
            threat = m2;
            let ok = false;
            while (R <= L + 6) {
              rx -= dx;
              ry -= dy;
              R++;
              if (rx < 0 || ry < 0 || rx >= W || ry >= H) break;
              const ri = ry * W + rx;
              if (owner[ri] === id) {
                ok = true;
                break;
              }
              if (E[ri] < threat) threat = E[ri];
            }
            if (!ok) continue;
            F = base + M + R;
            if (threat <= F + MARGIN || F > left) continue;
            const g = rectSum(ex, ey, ax, ay) / (F + 2);
            if (g > best) ((best = g), (bestPlan = [d, k + L - 1, s, M]));
          }
        }
      }
    }
    if (!bestPlan) return null;
    const [d, n1, s, M] = bestPlan,
      steps = [];
    for (let i = 0; i < n1; i++) steps.push(d);
    for (let i = 0; i < M; i++) steps.push(s);
    return steps;
  }

  return function move({ me, players, owner, trail, tick }) {
    const id = me.id;
    foes = [];
    for (const q of players) if (q.alive && q.id !== id) foes.push(q);
    nf = foes.length;
    const head = me.y * W + me.x;
    const out = me.out > 0 || owner[head] !== id;

    // Trail threat: nearest enemy reach to any of my trail cells.
    let trailMin = INF,
      haveD = false;
    if (out) {
      haveD = true;
      for (let i = 0; i < N; i++)
        if (trail[i] === id) {
          const e = eAt(i % W, (i / W) | 0);
          if (e < trailMin) trailMin = e;
        }
      bfsReturn(owner, trail, id);
    }

    // Evaluate the three legal moves.
    const cand = [];
    for (const d of [me.dir, (me.dir + 1) % 4, (me.dir + 3) % 4]) {
      const x = me.x + DX[d],
        y = me.y + DY[d];
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (trail[i] === id) continue;
      const ec = eAt(x, y);
      const c = {
        d,
        x,
        y,
        i,
        home: owner[i] === id,
        kill: trail[i] !== 0,
        ec,
        F: 1,
        slack: INF,
      };
      if (!c.home) {
        if (!haveD) (bfsReturn(owner, trail, id), (haveD = true));
        const r = D[i];
        if (r >= INF) c.slack = -INF;
        else {
          c.F = 1 + r;
          // walk the return path, keeping the enemy-farthest descent
          let threat = Math.min(trailMin, ec),
            j = i;
          while (D[j] > 1) {
            const jx = j % W;
            let nb = -1,
              nbE = -1;
            const opts = [
              jx > 0 ? j - 1 : -1,
              jx < W - 1 ? j + 1 : -1,
              j >= W ? j - W : -1,
              j < N - W ? j + W : -1,
            ];
            for (const o of opts)
              if (o >= 0 && D[o] === D[j] - 1) {
                const e = eAt(o % W, (o / W) | 0);
                if (e > nbE) ((nbE = e), (nb = o));
              }
            if (nb < 0) break;
            if (nbE < threat) threat = nbE;
            j = nb;
          }
          c.slack = threat - c.F;
        }
      }
      if (c.ec <= 1) c.slack = Math.min(c.slack, -1); // possible head-on
      cand.push(c);
    }
    if (!cand.length) return me.dir;
    const safe = (c) => c.slack > MARGIN;

    // Free kills.
    for (const c of cand)
      if (c.kill && c.slack > 0) return ((plan = null), c.d);

    // Hunt: chase a nearby enemy trail cell we can reach before its owner gets home.
    if (HUNT > 0) {
      let tx = -1,
        ty = -1,
        tf = 0,
        td = HUNT + 1;
      for (let i = 0; i < N; i++) {
        const f = trail[i];
        if (f && f !== id) {
          const x = i % W,
            y = (i / W) | 0,
            dd = Math.abs(x - me.x) + Math.abs(y - me.y);
          if (dd < td) ((td = dd), (tx = x), (ty = y), (tf = f));
        }
      }
      if (tf) {
        const q = players[tf - 1];
        let rf = INF;
        for (let i = 0; i < N; i++)
          if (owner[i] === tf) {
            const dd = Math.abs((i % W) - q.x) + Math.abs(((i / W) | 0) - q.y);
            if (dd < rf) rf = dd;
          }
        if (td <= rf) {
          let best = null,
            bd = td;
          for (const c of cand) {
            const dd = Math.abs(c.x - tx) + Math.abs(c.y - ty);
            if (dd < bd && (c.home ? c.ec > 1 : safe(c)))
              ((bd = dd), (best = c));
          }
          if (best) return ((plan = null), best.d);
        }
      }
    }

    // Follow the current plan if it is still ours and safe.
    if (plan && (me.x !== px || me.y !== py || pi >= plan.length)) plan = null;
    if (!plan && !out) {
      plan = makePlan(me, owner, id, tick);
      pi = 0;
    }
    if (plan) {
      const d = plan[pi],
        c = cand.find((c) => c.d === d);
      if (c && safe(c)) {
        pi++;
        px = c.x;
        py = c.y;
        return d;
      }
      plan = null;
    }

    if (out) {
      // Retreat: shortest safe path home, straight preferred.
      let best = null,
        bs = -Infinity;
      for (const c of cand) {
        const s =
          (safe(c) ? 1e6 : 0) -
          c.F * 1000 +
          (c.d === me.dir ? 10 : 0) +
          Math.min(c.slack, 50);
        if (s > bs) ((bs = s), (best = c));
      }
      return best.d;
    }

    // Home with nothing worth doing: drift inside, away from enemies.
    let best = null,
      bs = -Infinity;
    for (const c of cand) {
      const s =
        (c.home ? 1e6 : 0) +
        (c.slack > 0 ? 1e5 : 0) +
        Math.min(c.ec, 40) * 10 +
        rng();
      if (s > bs) ((bs = s), (best = c));
    }
    return best.d;
  };
}

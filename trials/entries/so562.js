// Territory planner: exact worst-case enemy distance fields decide which loops
// can be closed before anybody can touch the trail; loops are ranked by land
// gained per step, and enemy trails are cut whenever they cannot escape.
export default function factory(rng, { W, H, LIMIT, count, walls }, params) {
  const P = Object.assign(
    { C: 18, margin: 1, enemy: 1.25, lead: 1.3, hide: 90, chase: 2, top: 4, leader: 0, free: 0, lens: [1, 2, 3, 4, 6, 8, 11, 15, 20, 26] },
    params,
  );
  const N = W * H;
  const nb = new Int32Array(N * 4).fill(-1);
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  for (let i = 0; i < N; i++) {
    const x = i % W,
      y = (i / W) | 0;
    for (let d = 0; d < 4; d++) {
      const a = x + DX[d],
        b = y + DY[d];
      if (a >= 0 && b >= 0 && a < W && b < H && !walls[b * W + a])
        nb[i * 4 + d] = b * W + a;
    }
  }
  const LENS = P.lens;

  const ed = new Int16Array(N), // steps until any enemy can stand on a cell
    ed2 = new Int16Array(N), // same, ignoring one victim
    hd = new Int16Array(N), // steps to own land
    md = new Int16Array(N), // steps from me
    par = new Int32Array(N),
    queue = new Int32Array(N + 64),
    mark = new Int32Array(N), // cells of the candidate path
    seen = new Int32Array(N),
    flood = new Int32Array(N),
    pre = new Float64Array((W + 1) * (H + 1)),
    path = new Int32Array(1024),
    mine = [];
  let stamp = 0,
    seenStamp = 0,
    floodStamp = 0;
  let plan = []; // cells still to visit
  let id = 0,
    owner = null,
    trail = null;

  function enemyField(out, enemies, skip) {
    out.fill(999);
    let t = 0;
    for (const e of enemies) {
      if (e.id === skip) continue;
      const c = e.y * W + e.x;
      out[c] = 0;
    }
    // first step cannot reverse
    for (const e of enemies) {
      if (e.id === skip) continue;
      const c = e.y * W + e.x,
        back = (e.dir + 2) & 3;
      for (let d = 0; d < 4; d++) {
        const n = nb[c * 4 + d];
        if (d !== back && n >= 0 && out[n] > 1 && trail[n] !== e.id) {
          out[n] = 1;
          queue[t++] = n;
        }
      }
    }
    for (let h = 0; h < t; h++) {
      const i = queue[h],
        v = out[i] + 1;
      for (let k = i * 4, end = k + 4; k < end; k++) {
        const n = nb[k];
        if (n >= 0 && out[n] > v) {
          out[n] = v;
          queue[t++] = n;
        }
      }
    }
  }

  // how soon enemy e can be home
  function escapeTime(e) {
    const s = ++seenStamp;
    let t = 0,
      h = 0,
      depth = 0;
    const c = e.y * W + e.x;
    seen[c] = s;
    queue[t++] = c;
    while (h < t) {
      const levelEnd = t;
      depth++;
      for (; h < levelEnd; h++) {
        const i = queue[h];
        for (let d = 0; d < 4; d++) {
          if (depth === 1 && d === ((e.dir + 2) & 3)) continue;
          const n = nb[i * 4 + d];
          if (n < 0 || seen[n] === s || trail[n] === e.id) continue;
          if (owner[n] === e.id) return depth;
          seen[n] = s;
          queue[t++] = n;
        }
      }
    }
    return 999;
  }

  // Walk home down the distance field from path[len-1]; returns new length or -1.
  function goHome(len, s, firstBack) {
    let c = path[len - 1];
    for (let guard = 0; guard < 300; guard++) {
      let best = -1,
        bv = 9999,
        be = -1;
      for (let d = 0; d < 4; d++) {
        if (guard === 0 && d === firstBack) continue;
        const n = nb[c * 4 + d];
        if (n < 0 || trail[n] === id || mark[n] === s) continue;
        const v = hd[n];
        if (v < bv || (v === bv && ed[n] > be)) {
          bv = v;
          best = n;
          be = ed[n];
        }
      }
      if (best < 0 || len >= 1000 || bv >= 999) return -1;
      c = best;
      path[len++] = c;
      if (owner[c] === id) return len;
      mark[c] = s;
    }
    return -1;
  }

  // Land captured if the path (ending on own land) is closed, weighted.
  function exactGain(cells) {
    const s = ++stamp;
    let x0 = W,
      x1 = 0,
      y0 = H,
      y1 = 0;
    for (const c of cells) {
      const x = c % W,
        y = (c / W) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      mark[c] = s;
    }
    for (const c of mine) {
      const x = c % W,
        y = (c / W) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      mark[c] = s;
    }
    x0 = Math.max(0, x0 - 1);
    y0 = Math.max(0, y0 - 1);
    x1 = Math.min(W - 1, x1 + 1);
    y1 = Math.min(H - 1, y1 + 1);
    const f = ++floodStamp;
    let t = 0;
    const push = (i) => {
      if (flood[i] !== f && owner[i] !== id && mark[i] !== s) {
        flood[i] = f;
        queue[t++] = i;
      }
    };
    for (let x = x0; x <= x1; x++) {
      push(y0 * W + x);
      push(y1 * W + x);
    }
    for (let y = y0; y <= y1; y++) {
      push(y * W + x0);
      push(y * W + x1);
    }
    for (let h = 0; h < t; h++) {
      const i = queue[h],
        x = i % W,
        y = (i / W) | 0;
      if (x > x0) push(i - 1);
      if (x < x1) push(i + 1);
      if (y > y0) push(i - W);
      if (y < y1) push(i + W);
    }
    let g = 0;
    for (let y = y0; y <= y1; y++)
      for (let i = y * W + x0, e = y * W + x1; i <= e; i++)
        if (flood[i] !== f && owner[i] !== id && !walls[i])
          g += weight[owner[i]];
    return g;
  }

  let top = [],
  fallback = null,
  fallbackScore = 0,
  out = false,
  margin = 1,
  left = 0;

  function consider(len, minE, area2, sx, sy, x0, x1, y0, y1, lastHome) {
    // path[0..len-1] ends on own land
    const R = len;
    const slack = minE - R;
    const first = path[0];
    const risky = ed[first] <= 1;
    if (out) {
      const fs = Math.min(slack, 6) * 100 - R - (risky ? 400 : 0);
      if (fs > fallbackScore) {
        fallbackScore = fs;
        fallback = path.slice(0, len);
      }
    }
    if (slack < margin || risky || R > left) return;
    const end = path[len - 1],
      ex = end % W,
      ey = (end / W) | 0;
    const area = Math.abs(area2 + ex * sy - sx * ey) / 2;
    const boxCells = (x1 - x0 + 1) * (y1 - y0 + 1);
    const free =
      pre[(y1 + 1) * (W + 1) + x1 + 1] -
      pre[y0 * (W + 1) + x1 + 1] -
      pre[(y1 + 1) * (W + 1) + x0] +
      pre[y0 * (W + 1) + x0];
    const trailed = len - 1 - lastHome + mine.length;
    if (trailed <= 0) return;
    const est = Math.min(free, trailed + (area * free) / boxCells);
    let v = est / (R + P.C);
    if (slack < 3) v *= 0.93;
    if (top.length < P.top || v > top[top.length - 1].v) {
      let k = top.length;
      while (k > 0 && top[k - 1].v < v) k--;
      top.splice(k, 0, { v, cells: path.slice(0, len), R });
      if (top.length > P.top) top.pop();
    }
  }

  // walk state
  let c,
    len,
    minE,
    area2,
    sx,
    sy,
    x0,
    x1,
    y0,
    y1,
    lastHome,
    exited,
    s;
  // advance one cell; 0 = blocked/hopeless, 1 = continue, 2 = loop closed
  function step(d) {
    const n = nb[c * 4 + d];
    if (n < 0 || trail[n] === id || mark[n] === s) return 0;
    const px = c % W,
      py = (c / W) | 0,
      qx = n % W,
      qy = (n / W) | 0;
    const home = owner[n] === id;
    path[len++] = n;
    mark[n] = s;
    c = n;
    if (!exited) {
      if (home) {
        lastHome = len - 1;
        sx = qx;
        sy = qy;
        x0 = x1 = qx;
        y0 = y1 = qy;
        return 1;
      }
      exited = true;
    }
    area2 += px * qy - qx * py;
    if (qx < x0) x0 = qx;
    if (qx > x1) x1 = qx;
    if (qy < y0) y0 = qy;
    if (qy > y1) y1 = qy;
    if (home) return 2;
    if (ed[n] < minE) minE = ed[n];
    if (minE <= len && (!out || len > 3)) return 0;
    return 1;
  }
  function done() {
    consider(len, minE, area2, sx, sy, x0, x1, y0, y1, lastHome);
  }

  // evaluate a path completed by goHome (cells len..n-1 appended)
  function finish(n) {
    let m = minE,
      a = area2,
      X0 = x0,
      X1 = x1,
      Y0 = y0,
      Y1 = y1,
      p = path[len - 1];
    for (let i = len; i < n; i++) {
      const q = path[i];
      const px = p % W,
        py = (p / W) | 0,
        qx = q % W,
        qy = (q / W) | 0;
      a += px * qy - qx * py;
      if (qx < X0) X0 = qx;
      if (qx > X1) X1 = qx;
      if (qy < Y0) Y0 = qy;
      if (qy > Y1) Y1 = qy;
      if (i < n - 1 && ed[q] < m) m = ed[q];
      p = q;
    }
    consider(n, m, a, sx, sy, X0, X1, Y0, Y1, lastHome);
  }

  const weight = new Float64Array(17);

  return ({ me, players, owner: ow, trail: tr, tick }) => {
    owner = ow;
    trail = tr;
    id = me.id;
    const x = me.x,
      y = me.y,
      here = y * W + x,
      back = (me.dir + 2) & 3;
    const enemies = players.filter((p) => p.alive && p.id !== id);
    left = LIMIT - tick;
    mine.length = 0;
    enemyField(ed, enemies, 0);

    let bestOther = 0,
      leaderId = 0;
    for (const e of enemies)
      if (e.area > bestOther) {
        bestOther = e.area;
        leaderId = e.id;
      }
    weight.fill(P.enemy);
    weight[0] = 1;
    if (leaderId) weight[leaderId] = P.enemy + P.leader;

    // own-land distance, land prefix sums
    let t = 0;
    hd.fill(999);
    for (let i = 0; i < N; i++) {
      if (owner[i] === id) {
        hd[i] = 0;
        queue[t++] = i;
      } else if (trail[i] === id) mine.push(i);
    }
    for (let h = 0; h < t; h++) {
      const i = queue[h],
        v = hd[i] + 1;
      for (let k = i * 4, end = k + 4; k < end; k++) {
        const n = nb[k];
        if (n >= 0 && hd[n] > v && trail[n] !== id) {
          hd[n] = v;
          queue[t++] = n;
        }
      }
    }
    for (let b = 0; b < H; b++) {
      let row = 0;
      for (let a = 0; a < W; a++) {
        const i = b * W + a,
          o = owner[i];
        if (o !== id && !walls[i]) row += weight[o];
        pre[(b + 1) * (W + 1) + a + 1] = pre[b * (W + 1) + a + 1] + row;
      }
    }

    const leading = me.area > bestOther * P.lead + 20;
    margin = leading ? P.margin + 2 : P.margin;
    const hiding = leading && left < P.hide;

    let trailMin = 999;
    for (const c of mine) if (ed[c] < trailMin) trailMin = ed[c];

    // ---------- candidate loops ----------
    top = []; // {v, cells, R}
    fallback = null;
    fallbackScore = -1e18;
    out = me.out > 0;

    if (!hiding) {
      // bounding box of the existing trail (+ anchor) for estimates
      let bx0 = x,
        bx1 = x,
        by0 = y,
        by1 = y;
      for (const m of mine) {
        const a = m % W,
          b = (m / W) | 0;
        if (a < bx0) bx0 = a;
        if (a > bx1) bx1 = a;
        if (b < by0) by0 = b;
        if (b > by1) by1 = b;
      }
      // approximate anchor: trail cell farthest from the head
      let ax = x,
        ay = y,
        far = -1;
      for (const m of mine) {
        if (hd[m] > 1) continue;
        const u = Math.abs((m % W) - x) + Math.abs(((m / W) | 0) - y);
        if (u > far) {
          far = u;
          ax = m % W;
          ay = (m / W) | 0;
        }
      }
      const baseArea2 = ax * y - x * ay;
      for (let d0 = 0; d0 < 4; d0++) {
        if (d0 === back || nb[here * 4 + d0] < 0) continue;
        s = ++stamp;
        mark[here] = s;
        c = here;
        len = 0;
        minE = trailMin;
        area2 = baseArea2;
        sx = ax;
        sy = ay;
        x0 = bx0;
        x1 = bx1;
        y0 = by0;
        y1 = by1;
        lastHome = -1;
        exited = out;
        let walked = 0;
        for (let li = 0; li < LENS.length; li++) {
          let r = 1;
          while (walked < LENS[li] && r === 1) {
            r = step(d0);
            walked++;
          }
          if (r === 2) done();
          if (r !== 1) break;
          const c1 = c,
            l1 = len,
            m1 = minE,
            a1 = area2,
            sx1 = sx,
            sy1 = sy,
            X0 = x0,
            X1 = x1,
            Y0 = y0,
            Y1 = y1,
            lh1 = lastHome,
            ex1 = exited,
            s1 = s;
          // straight out and back the short way
          if (exited) {
            s = ++stamp;
            mark[here] = s;
            for (let i = 0; i < len; i++) mark[path[i]] = s;
            const n = goHome(len, s, (d0 + 2) & 3);
            if (n > 0) finish(n);
            s = s1;
            for (let i = 0; i < len; i++) mark[path[i]] = s;
            mark[here] = s;
          }
          for (let turn = 1; turn <= 3; turn += 2) {
            const d1 = (d0 + turn) & 3,
              d2 = (d0 + 2) & 3;
            s = ++stamp;
            mark[here] = s;
            for (let i = 0; i < l1; i++) mark[path[i]] = s;
            c = c1;
            len = l1;
            minE = m1;
            area2 = a1;
            sx = sx1;
            sy = sy1;
            x0 = X0;
            x1 = X1;
            y0 = Y0;
            y1 = Y1;
            lastHome = lh1;
            exited = ex1;
            let w2 = 0;
            for (let lj = 0; lj < LENS.length; lj++) {
              let q = 1;
              while (w2 < LENS[lj] && q === 1) {
                q = step(d1);
                w2++;
              }
              if (q === 2) done();
              if (q !== 1) break;
              if (!exited) continue;
              // third leg: straight back toward the start side
              const c2 = c,
                l2 = len,
                m2 = minE,
                a2 = area2,
                A0 = x0,
                A1 = x1,
                B0 = y0,
                B1 = y1;
              let z = 1,
                k = 0;
              while (z === 1 && k++ < 40) z = step(d2);
              if (z === 2) done();
              for (let i = l2; i < len; i++) mark[path[i]] = 0;
              c = c2;
              len = l2;
              minE = m2;
              area2 = a2;
              x0 = A0;
              x1 = A1;
              y0 = B0;
              y1 = B1;
              if (z !== 2 && hd[c] < 999) {
                const ss = ++stamp;
                mark[here] = ss;
                for (let i = 0; i < len; i++) mark[path[i]] = ss;
                const n = goHome(len, ss, (d1 + 2) & 3);
                if (n > 0) finish(n);
                s = ++stamp;
                mark[here] = s;
                for (let i = 0; i < len; i++) mark[path[i]] = s;
              }
            }
          }
          // restore first leg
          s = ++stamp;
          mark[here] = s;
          for (let i = 0; i < l1; i++) mark[path[i]] = s;
          c = c1;
          len = l1;
          minE = m1;
          area2 = a1;
          sx = sx1;
          sy = sy1;
          x0 = X0;
          x1 = X1;
          y0 = Y0;
          y1 = Y1;
          lastHome = lh1;
          exited = ex1;
        }
      }
    }
    // direct way home is always a candidate while outside
    if (out) {
      for (let d0 = 0; d0 < 4; d0++) {
        const n = nb[here * 4 + d0];
        if (d0 === back || n < 0 || trail[n] === id) continue;
        s = ++stamp;
        mark[here] = s;
        mark[n] = s;
        path[0] = n;
        const l = owner[n] === id ? 1 : goHome(1, s, (d0 + 2) & 3);
        if (l < 0) continue;
        let m = trailMin;
        for (let i = 0; i < l - 1; i++) if (ed[path[i]] < m) m = ed[path[i]];
        consider(l, m, 0, x, y, x, x, y, y, -1);
      }
    }

    // keep yesterday's plan in the running
    let kept = null;
    if (plan.length && !hiding) {
      let p = here,
        ok = true,
        m = trailMin,
        lh = -1,
        ex = out;
      const s0 = ++stamp;
      mark[here] = s0;
      for (let i = 0; i < plan.length; i++) {
        const q = plan[i];
        const adj = Math.abs((p % W) - (q % W)) + Math.abs(((p / W) | 0) - ((q / W) | 0));
        if (adj !== 1 || trail[q] === id || mark[q] === s0) ok = false;
        const home = owner[q] === id;
        if (i < plan.length - 1) {
          if (home && ex) ok = false;
          if (!home) {
            ex = true;
            if (ed[q] < m) m = ed[q];
          } else lh = i;
        } else if (!home) ok = false;
        mark[q] = s0;
        p = q;
      }
      if (ok && m - plan.length >= margin && ed[plan[0]] > 1 && plan.length <= left)
        kept = { cells: plan, R: plan.length, lh };
    }

    // exact re-ranking of the best few
    let choice = null,
      cv = 0;
    for (const o of top) {
      const g = exactGain(o.cells);
      const v = g / (o.R + P.C);
      if (v > cv) {
        cv = v;
        choice = o;
      }
    }
    if (kept) {
      const v = exactGain(kept.cells) / (kept.R + P.C);
      if (v * 1.08 >= cv && v > 0) {
        cv = v;
        choice = kept;
      }
    }

    // ---------- cut enemy trails ----------
    let attack = null,
      av = 0;
    if (enemies.some((e) => e.out)) {
      md.fill(999);
      md[here] = 0;
      let h = 0;
      t = 0;
      queue[t++] = here;
      const found = new Map();
      while (h < t) {
        const i = queue[h++],
          v = md[i] + 1;
        if (v > 16) break;
        for (let d = 0; d < 4; d++) {
          if (i === here && d === back) continue;
          const n = nb[i * 4 + d];
          if (n < 0 || md[n] <= v || trail[n] === id) continue;
          md[n] = v;
          par[n] = i;
          queue[t++] = n;
          const o = trail[n];
          if (o && !found.has(o)) found.set(o, n);
        }
      }
      for (const [victim, cell] of found) {
        const e = players[victim - 1];
        if (!e.alive) continue;
        const a = md[cell];
        const esc = escapeTime(e);
        if (a > esc + (a <= 5 ? P.chase : 0)) continue;
        const cells = [];
        for (let i = cell; i !== here; i = par[i]) cells.push(i);
        cells.reverse();
        // the victim is harmless only if the cut is certain
        const sure = a <= esc;
        enemyField(ed2, enemies, sure ? victim : 0);
        const vx = e.x,
          vy = e.y;
        // exposure: the victim has a steps, everyone else until we are home
        let ok = ed2[cells[0]] > 1,
          exposed = out || cells.some((q) => owner[q] !== id);
        const s0 = ++stamp;
        mark[here] = s0;
        for (let i = 0; i < a; i++) {
          path[i] = cells[i];
          mark[cells[i]] = s0;
        }
        let R = a;
        if (owner[cell] !== id) {
          R = goHome(a, s0, -1);
          if (R < 0) continue;
        }
        if (exposed) {
          for (const q of mine) if (ed2[q] <= R) ok = false;
          for (let i = 0; i < R; i++) {
            const q = path[i];
            if (owner[q] === id) continue;
            if (ed2[q] <= R) ok = false;
          }
          // the victim itself must not reach our trail first
          const reaches = (q) =>
            Math.abs((q % W) - vx) + Math.abs(((q / W) | 0) - vy) <= a;
          if (mine.some(reaches) || cells.slice(0, -1).some((q) => owner[q] !== id && reaches(q)))
            ok = false;
        }
        const cq = cells[0];
        if (Math.abs((cq % W) - vx) + Math.abs(((cq / W) | 0) - vy) === 1) {
          const dx = (cq % W) - vx,
            dy = ((cq / W) | 0) - vy,
            eb = (e.dir + 2) & 3;
          if (!(dx === DX[eb] && dy === DY[eb])) ok = false;
        }
        if (!ok) continue;
        const v = (a <= esc ? 1000 : 500) - a * 10 + e.area / N;
        if (v > av) {
          av = v;
          attack = cells;
        }
      }
    }

    const dirTo = (q) => {
      for (let d = 0; d < 4; d++) if (nb[here * 4 + d] === q) return d;
      return -1;
    };
    let route = null;
    if (attack) route = attack;
    else if (choice) route = choice.cells;
    else if (out && fallback) route = fallback;
    if (route) {
      const d = dirTo(route[0]);
      if (d >= 0 && d !== back) {
        plan = route.slice(1);
        return d;
      }
    }
    plan = [];

    // ---------- reposition inside own land ----------
    // Head toward a quiet frontier; otherwise stay as far from enemies as possible.
    const freeAround = (n) => {
      const a = Math.max(0, (n % W) - 6),
        b = Math.min(W, (n % W) + 7),
        c = Math.max(0, ((n / W) | 0) - 6),
        d = Math.min(H, ((n / W) | 0) + 7);
      return (
        pre[d * (W + 1) + b] -
        pre[c * (W + 1) + b] -
        pre[d * (W + 1) + a] +
        pre[c * (W + 1) + a]
      );
    };
    const s0 = ++stamp;
    let goal = -1,
      gv = -1e18;
    if (!out && !hiding) {
      let h = 0;
      t = 0;
      queue[t++] = here;
      mark[here] = s0;
      md[here] = 0;
      while (h < t) {
        const i = queue[h++];
        for (let d = 0; d < 4; d++) {
          if (i === here && d === back) continue;
          const n = nb[i * 4 + d];
          if (n < 0 || mark[n] === s0) continue;
          mark[n] = s0;
          md[n] = md[i] + 1;
          par[n] = i;
          if (owner[n] === id) {
            if (ed[n] > 1) queue[t++] = n;
          } else {
            const v = Math.min(ed[n], 14) * 3 - md[n] * 2 + (owner[n] ? 2 : 0) + rng() + (P.free ? P.free * freeAround(n) : 0);
            if (v > gv) {
              gv = v;
              goal = n;
            }
          }
        }
      }
      if (goal >= 0 && ed[goal] > 4) {
        let i = goal;
        while (par[i] !== here) i = par[i];
        const d = dirTo(i);
        if (d >= 0) return d;
      }
    }
    // with no way home, keep to the largest open region
    const space = (from) => {
      const s = ++stamp;
      let t = 1;
      queue[0] = from;
      mark[from] = s;
      for (let h = 0; h < t && t < 300; h++)
        for (let k = queue[h] * 4, e = k + 4; k < e; k++) {
          const n = nb[k];
          if (n >= 0 && mark[n] !== s && trail[n] !== id) {
            mark[n] = s;
            queue[t++] = n;
          }
        }
      return t;
    };
    let bd = me.dir,
      bv = -1e18;
    for (let d = 0; d < 4; d++) {
      if (d === back) continue;
      const n = nb[here * 4 + d];
      if (n < 0 || trail[n] === id) continue;
      let room = 0;
      for (let k = 0; k < 4; k++) {
        const m = nb[n * 4 + k];
        if (m >= 0 && trail[m] !== id) room++;
      }
      let v = Math.min(ed[n], 12) * 10 + room * 3 + rng();
      if (hd[n] >= 999 && owner[n] !== id) v += space(n);
      if (owner[n] === id) v += 200 + (ed[n] > 1 ? 100 : 0);
      else v += (ed[n] > 2 ? 40 : 0) - (hd[n] < 999 ? hd[n] * 5 : 100);
      if (trail[n] && ed[n] > 1) v += 1000;
      if (v > bv) {
        bv = v;
        bd = d;
      }
    }
    return bd;
  };
}

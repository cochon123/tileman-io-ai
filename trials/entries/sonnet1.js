export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const dist = new Int16Array(N);
  const queue = new Int32Array(N);
  const ownedList = new Int32Array(N);
  const W1 = W + 1;
  const pw = new Int32Array(W1 * (H + 1)),
    po = new Int32Array(W1 * (H + 1)),
    pg = new Int32Array(W1 * (H + 1));
  for (let yy = 0; yy < H; yy++)
    for (let xx = 0; xx < W; xx++)
      pw[(yy + 1) * W1 + xx + 1] = walls[yy * W + xx] + pw[yy * W1 + xx + 1] + pw[(yy + 1) * W1 + xx] - pw[yy * W1 + xx];
  const P = { ns: 100, mg: 4 }; const SIZES = P.sizes || [6, 11, 17, 25, 36];
  let tr = []; // own trail cells
  let mode = 0; // 0 choose, 1 travel, 2 loop, 3 homing
  let tx = 0,
    ty = 0;
  let legs = [],
    li = 0,
    lrem = 0;

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir;
    const rev = (d + 2) % 4;
    const cur = y * W + x;
    const inOwn = owner[cur] === id;
    const enemies = [];
    for (const p of players) if (p.alive && p.id !== id) enemies.push(p);
    const wasOut = tr.length > 0;
    if (inOwn) {
      tr.length = 0;
      if (wasOut) mode = 0;
    } else if (tr[tr.length - 1] !== cur) tr.push(cur);

    function valid(a, b) {
      if (a < 0 || b < 0 || a >= W || b >= H) return false;
      const i = b * W + a;
      return !walls[i] && trail[i] !== id;
    }
    function headon(a, b) {
      for (const e of enemies)
        if (Math.abs(e.x - a) + Math.abs(e.y - b) <= 1) return true;
      return false;
    }
    function enemyThreat(a, b) {
      let m = 999;
      for (const e of enemies) {
        let v = Math.abs(e.x - a) + Math.abs(e.y - b);
        if (v < m) m = v;
        for (let k = 0; k < tr.length; k++) {
          const t = tr[k];
          v = Math.abs(e.x - (t % W)) + Math.abs(e.y - ((t / W) | 0));
          if (v < m) m = v;
        }
      }
      return m;
    }

    // ---------- OUTSIDE: executing a loop or heading home ----------
    if (!inOwn) {
      dist.fill(-1);
      let qe = 0;
      for (let i = 0; i < N; i++)
        if (owner[i] === id) {
          dist[i] = 0;
          queue[qe++] = i;
        }
      const cands = [];
      for (const dd of [d, (d + 1) % 4, (d + 3) % 4]) {
        const a = x + DX[dd],
          b = y + DY[dd];
        if (valid(a, b)) cands.push({ dir: dd, a, b, c: b * W + a });
      }
      if (!cands.length) return d;
      let need = cands.length;
      for (let j = 0; j < qe && need > 0; j++) {
        const i = queue[j],
          ix = i % W,
          dv = dist[i] + 1;
        if (dv > 150) break;
        const nb = [
          ix > 0 ? i - 1 : -1,
          ix < W - 1 ? i + 1 : -1,
          i >= W ? i - W : -1,
          i < N - W ? i + W : -1,
        ];
        for (const n of nb)
          if (n >= 0 && dist[n] < 0 && !walls[n] && trail[n] !== id) {
            dist[n] = dv;
            queue[qe++] = n;
            for (const c of cands) if (c.c === n) need--;
          }
      }
      let kill = null;
      for (const c of cands) {
        c.dh = dist[c.c];
        const t = trail[c.c];
        c.kill = t !== 0 && t !== id;
        c.m = enemyThreat(c.a, c.b);
        c.safe = c.dh >= 0 && c.m >= c.dh + (P.mg || 3);
        c.ho = headon(c.a, c.b);
        if (c.kill && c.dh >= 0 && !c.ho && !kill) kill = c;
      }
      let pick = null;
      // desired leg direction
      let desired = -1;
      if (mode === 2 && lrem > 0) desired = legs[li][0];
      if (kill) pick = kill;
      else if (P.hunt !== 0) {
        // chase a nearby enemy trail cell
        const R = P.hr || 6;
        let bm = 999,
          bx = -1,
          by = -1;
        for (let yy = Math.max(0, y - R); yy <= Math.min(H - 1, y + R); yy++)
          for (let xx = Math.max(0, x - R); xx <= Math.min(W - 1, x + R); xx++) {
            const t = trail[yy * W + xx];
            if (t && t !== id) {
              const m = Math.abs(xx - x) + Math.abs(yy - y);
              if (m < bm) {
                bm = m;
                bx = xx;
                by = yy;
              }
            }
          }
        if (bm <= R) {
          let bs = 1e9;
          for (const c of cands) {
            if (!c.safe || c.ho) continue;
            const v = Math.abs(c.a - bx) + Math.abs(c.b - by);
            if (v < bs) {
              bs = v;
              pick = c;
            }
          }
          if (pick && mode === 2) mode = 3;
        }
      }
      if (!pick) {
        const dc = cands.find((c) => c.dir === desired);
        if (dc && dc.safe && !dc.ho) pick = dc;
      }
      if (!pick) {
        let best = -1e9;
        for (const c of cands) {
          if (c.dh < 0) continue;
          const s = -c.dh * 10 + Math.min(c.m, 20) - (c.ho ? 50 : 0) + rng();
          if (s > best) {
            best = s;
            pick = c;
          }
        }
        if (!pick) pick = cands[0];
        if (mode === 2) mode = 3;
      } else if (mode === 2 && pick.dir === desired) {
        if (--lrem === 0) {
          li++;
          if (li < legs.length) lrem = legs[li][1];
          else mode = 3;
        }
      }
      return pick.dir;
    }

    function exitSafe(a, b) {
      for (const e of enemies)
        if (Math.abs(e.x - a) + Math.abs(e.y - b) < (P.er || 5)) return false;
      return true;
    }
    // ---------- INSIDE own territory ----------
    function step(dd) {
      return { dir: dd, a: x + DX[dd], b: y + DY[dd] };
    }
    function wander() {
      let best = -1e9,
        bd = d;
      for (const dd of [d, (d + 1) % 4, (d + 3) % 4]) {
        const a = x + DX[dd],
          b = y + DY[dd];
        if (!valid(a, b)) continue;
        let s = rng();
        if (owner[b * W + a] === id) s += 5;
        else if (!exitSafe(a, b)) s -= 30;
        if (headon(a, b)) s -= 10;
        if (s > best) {
          best = s;
          bd = dd;
        }
      }
      return bd;
    }
    function evalRect(sx, sy, a, L, Wd, sd) {
      const ax = DX[a],
        ay = DY[a],
        bx = DX[sd],
        by = DY[sd];
      const ex = sx + ax * L,
        ey = sy + ay * L,
        fx = sx + bx * Wd,
        fy = sy + by * Wd,
        gx = ex + bx * Wd,
        gy = ey + by * Wd;
      if (
        ex < 0 || ex >= W || ey < 0 || ey >= H ||
        fx < 0 || fx >= W || fy < 0 || fy >= H ||
        gx < 0 || gx >= W || gy < 0 || gy >= H
      )
        return -1;
      const rs = (pre, i0, i1, j0, j1) => {
        const x0 = Math.min(sx + ax * i0 + bx * j0, sx + ax * i1 + bx * j1),
          x1 = Math.max(sx + ax * i0 + bx * j0, sx + ax * i1 + bx * j1),
          y0 = Math.min(sy + ay * i0 + by * j0, sy + ay * i1 + by * j1),
          y1 = Math.max(sy + ay * i0 + by * j0, sy + ay * i1 + by * j1);
        return (
          pre[(y1 + 1) * W1 + x1 + 1] - pre[y0 * W1 + x1 + 1] -
          pre[(y1 + 1) * W1 + x0] + pre[y0 * W1 + x0]
        );
      };
      if (
        rs(pw, 0, L, 0, 0) || rs(pw, 0, L, Wd, Wd) || rs(pw, 0, 0, 0, Wd) || rs(pw, L, L, 0, Wd) ||
        rs(po, 1, L, 0, 0) || rs(po, 1, L, Wd, Wd) || rs(po, L, L, 0, Wd)
      )
        return -1;
      const gain = rs(pg, 0, L, 0, Wd) / 2;
      const T = 2 * L + 2 * Wd;
      const dd = Math.abs(sx - x) + Math.abs(sy - y);
      if (tick + dd + T + 6 >= LIMIT) return -1;
      const minx = Math.min(sx, gx),
        maxx = Math.max(sx, gx),
        miny = Math.min(sy, gy),
        maxy = Math.max(sy, gy);
      let f = 1;
      for (const e of enemies) {
        const ddx = Math.max(minx - e.x, 0, e.x - maxx),
          ddy = Math.max(miny - e.y, 0, e.y - maxy),
          db = ddx + ddy;
        if (db <= T * 0.5) f *= 0.2;
        else if (db <= T) f *= 0.5;
        else if (db <= T * 1.5) f *= 0.8;
      }
      return (f * gain) / (T + dd * 0.7 + 3) / (1 + T / (P.tp || 300));
    }
    function plan(starts, forbid) {
      const SZ = LIMIT - tick < (P.tail || 80) ? [3, 4, 6, 9].concat(SIZES) : SIZES;
      let best = 0,
        bp = null;
      for (const [sx, sy] of starts) {
        for (let a = 0; a < 4; a++) {
          if (a === forbid && sx === x && sy === y) continue;
          const nx = sx + DX[a],
            ny = sy + DY[a];
          if (!valid(nx, ny) || owner[ny * W + nx] === id) continue;
          for (const sd of [(a + 1) % 4, (a + 3) % 4])
            for (const L of SZ)
              for (const Wd of SZ) {
                const s = evalRect(sx, sy, a, L, Wd, sd) * (0.9 + 0.2 * rng());
                if (s > best) {
                  best = s;
                  bp = { sx, sy, a, sd, L, Wd };
                }
              }
        }
      }
      return bp;
    }
    function bfsToTarget() {
      dist.fill(-1);
      let qe = 0;
      const t0 = ty * W + tx;
      dist[t0] = 0;
      queue[qe++] = t0;
      for (let j = 0; j < qe; j++) {
        const i = queue[j],
          ix = i % W,
          dv = dist[i] + 1;
        if (i === cur) break;
        const nb = [
          ix > 0 ? i - 1 : -1,
          ix < W - 1 ? i + 1 : -1,
          i >= W ? i - W : -1,
          i < N - W ? i + W : -1,
        ];
        for (const n of nb)
          if (n >= 0 && dist[n] < 0 && owner[n] === id && !walls[n]) {
            dist[n] = dv;
            queue[qe++] = n;
          }
      }
    }
    function startPlan(forbidHere) {
      let cnt = 0;
      for (let yy = 0; yy < H; yy++)
        for (let xx = 0; xx < W; xx++) {
          const i = yy * W + xx,
            o = owner[i],
            k = (yy + 1) * W1 + xx + 1;
          po[k] = (o === id ? 1 : 0) + po[k - W1] + po[k - 1] - po[k - W1 - 1];
          pg[k] = (walls[i] || o === id ? 0 : o ? 3 : 2) + pg[k - W1] + pg[k - 1] - pg[k - W1 - 1];
        }
      for (let i = 0; i < N; i++) if (owner[i] === id) ownedList[cnt++] = i;
      const starts = [[x, y]];
      if (!forbidHere) {
        const k = Math.min(cnt, P.ns || 12);
        for (let j = 0; j < k; j++) {
          const i = ownedList[Math.floor(rng() * cnt)];
          starts.push([i % W, (i / W) | 0]);
        }
      }
      const bp = plan(starts, forbidHere ? rev : -1);
      if (!bp) return false;
      legs = [
        [bp.a, bp.L],
        [bp.sd, bp.Wd],
        [(bp.a + 2) % 4, bp.L],
      ];
      li = 0;
      lrem = bp.L;
      tx = bp.sx;
      ty = bp.sy;
      mode = tx === x && ty === y ? 2 : 1;
      return true;
    }

    if (mode === 0 || mode === 3) {
      mode = 0;
      if (!startPlan(false)) return wander();
    }
    if (mode === 1) {
      if (x === tx && y === ty) {
        if (legs[0][0] === rev) {
          if (!startPlan(true)) {
            mode = 0;
            return wander();
          }
        } else mode = 2;
      } else {
        bfsToTarget();
        let best = 1e9,
          bd = -1;
        for (const dd of [d, (d + 1) % 4, (d + 3) % 4]) {
          const a = x + DX[dd],
            b = y + DY[dd];
          if (a < 0 || b < 0 || a >= W || b >= H) continue;
          const v = dist[b * W + a];
          if (v >= 0 && v + (headon(a, b) ? 5 : 0) < best) {
            best = v + (headon(a, b) ? 5 : 0);
            bd = dd;
          }
        }
        if (bd >= 0) return bd;
        mode = 0;
        return wander();
      }
    }
    if (mode === 2) {
      // start the loop: first leg out of territory
      if (li === 0 && lrem === legs[0][1] && legs[0][0] === rev) {
        mode = 0;
        return wander();
      }
      const dd = legs[li][0];
      const a = x + DX[dd],
        b = y + DY[dd];
      if (!valid(a, b) || headon(a, b)) {
        mode = 0;
        return wander();
      }
      if (owner[b * W + a] !== id) {
        if (!exitSafe(a, b)) {
          mode = 1;
          return wander();
        }
        if (--lrem === 0) {
          li++;
          if (li < legs.length) lrem = legs[li][1];
          else mode = 3;
        }
      } else {
        // still travelling inside territory along first leg: do not consume
      }
      return dd;
    }
    return wander();
  };
}

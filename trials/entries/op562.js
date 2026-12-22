// Receding-horizon loop planner. Every tick it enumerates U-shaped excursions
// around the head, values each one with a Green's-theorem area integral, and
// only takes moves that keep a return path no rival can beat.
const DEF = {
  R: 22, // planning window radius
  kappa: 1, // discount exponent for loops a rival could interrupt
  margin: 1, // slack that every excursion step has to keep
  enemy: 1, // extra value of rival land
  tau: 3, // fixed overhead in the gain rate
  lam: 0.7, // cost of time while outside, relative to the planned rate
  hunt: 9, // chase radius
  opt: 0, // optimism when racing a rival home
  optHome: 3, // same, while standing on own land
  risk: 1, // respect rival loops that are about to swallow own land
  reach: 24, // longest rival return considered
};
export function make(over) {
  const K = { ...DEF, ...over };
  return function factory(rng, { W, H, LIMIT, walls }) {
    const N = W * H,
      R = K.R,
      S = 2 * R + 3,
      M = S * S,
      DX = [0, 1, 0, -1],
      DY = [-1, 0, 1, 0],
      DI = [-W, 1, W, -1],
      DS = [-S, 1, S, -1],
      BIG = 9999;
    const F = new Float64Array(N),
      col = new Float64Array(W);
    const blocked = new Uint8Array(M),
      home = new Uint8Array(M),
      val = new Float32Array(M),
      ED = new Int16Array(M),
      HE = new Int16Array(M), // deadline for ending a loop on an own cell
      dist = new Int16Array(M),
      queue = new Int32Array(M);
    const cN = [0, 1, 2, 3].map(() => new Int16Array(M)),
      cM = [0, 1, 2, 3].map(() => new Int16Array(M)),
      cV = [0, 1, 2, 3].map(() => new Float32Array(M)),
      ready = [false, false, false, false];
    let path = [], // cells of the open trail in order
      exit = -1, // last own cell before the trail
      last = -1,
      plan = null,
      lambda = 1;
    let ox = 0,
      oy = 0,
      me,
      id,
      left;
    const weight = new Float32Array(20);

    const toMap = (i) => (((i / S) | 0) + oy) * W + (i % S) + ox;

    function distances(en, skip) {
      ED.fill(BIG);
      for (const e of en) {
        if (e.id === skip) continue;
        for (let k = 0; k < 4; k++) {
          if (k === (e.dir + 2) % 4) continue;
          const x = e.x + DX[k],
            y = e.y + DY[k];
          if (x < 0 || y < 0 || x >= W || y >= H || walls[y * W + x]) continue;
          const u = x - ox,
            v = y - oy,
            cu = u < 1 ? 1 : u > S - 2 ? S - 2 : u,
            cv = v < 1 ? 1 : v > S - 2 ? S - 2 : v,
            o = 1 + Math.abs(u - cu) + Math.abs(v - cv),
            i = cv * S + cu;
          if (o < ED[i]) ED[i] = o;
        }
      }
      for (let v = 1; v < S - 1; v++)
        for (let i = v * S + 1, z = i + S - 2; i < z; i++) {
          let m = ED[i];
          if (ED[i - 1] + 1 < m) m = ED[i - 1] + 1;
          if (ED[i - S] + 1 < m) m = ED[i - S] + 1;
          ED[i] = m;
        }
      for (let v = S - 2; v > 0; v--)
        for (let z = v * S + 1, i = z + S - 3; i >= z; i--) {
          let m = ED[i];
          if (ED[i + 1] + 1 < m) m = ED[i + 1] + 1;
          if (ED[i + S] + 1 < m) m = ED[i + S] + 1;
          ED[i] = m;
        }
    }

    function scan(d) {
      ready[d] = true;
      const n = cN[d],
        m = cM[d],
        w = cV[d],
        s = DS[d];
      const up = d === 0 || d === 3;
      for (let v = 1; v < S - 1; v++) {
        const row = (up ? v : S - 1 - v) * S;
        for (let u = 1; u < S - 1; u++) {
          const i = row + (up ? u : S - 1 - u),
            j = i + s;
          if (blocked[j]) n[i] = BIG;
          else if (home[j]) {
            n[i] = 1;
            m[i] = HE[j];
            w[i] = 0;
          } else {
            n[i] = n[j] + 1;
            m[i] = ED[j] < m[j] ? ED[j] : m[j];
            w[i] = val[j] + w[j];
          }
        }
      }
    }

    const best = [null, null, null, null],
      escape = [-BIG, -BIG, -BIG, -BIG];

    // A closed excursion: n steps from now, `wait` of them before exposure.
    function offer(f, n, wait, m, I, bv, ex, re, legs) {
      const slack = m - n;
      if (!wait && slack > escape[f]) escape[f] = slack;
      const ey = (ex / W) | 0,
        ry = (re / W) | 0,
        exx = ex - ey * W,
        rx = re - ry * W;
      const A = I + F[ry * W + exx] - F[re],
        B = I + F[ex] - F[ey * W + rx];
      const area = Math.max(Math.abs(A), Math.abs(B)) + bv / 2;
      if (n > left) return;
      const q = m / (n - wait * 0.5 + K.margin);
      const p = q >= 1 ? 1 : K.kappa === 1 ? q : Math.pow(q, K.kappa);
      const s = me.out ? area * p - lambda * n : (area * p) / (n + K.tau);
      const b = best[f];
      if (!b || s > b.s)
        best[f] = { s, n, area, slack, l0: legs[0], n0: legs[1], l1: legs[2], n1: legs[3], l2: legs[4], n2: legs[5], l3: legs[6] };
    }
    const legs = [0, 0, 0, 0, 0, 0, 0];

    // Out along d, sideways, then back. The start is `t` steps ahead along f.
    function sweep(f, t, cell, d, stride, base) {
      const back = (d + 2) % 4,
        ds = DS[d],
        horizontal = d & 1;
      if (!ready[back]) scan(back);
      let i = cell,
        g = toMap(cell),
        out = base.out,
        ex = base.ex,
        m = base.m,
        I = base.I,
        bv = base.bv,
        wait = t;
      legs[0] = f;
      legs[1] = t;
      legs[2] = d;
      for (let a = 1; a <= R; a++) {
        const pg = g;
        i += ds;
        g += DI[d];
        if (blocked[i]) return;
        if (horizontal && out) I += F[g] - F[pg];
        if (home[i]) {
          if (out) {
            legs[3] = a;
            legs[5] = 0;
            legs[6] = 0;
            offer(f, t + a, wait, Math.min(m, HE[i]), I, bv, ex, g, legs);
            return;
          }
          wait++;
          if (t) return;
        } else {
          if (!out) {
            out = true;
            ex = pg;
            if (horizontal) I += F[g] - F[pg];
          }
          if (ED[i] < m) m = ED[i];
          bv += val[i];
        }
        if (stride > 1 && a % stride !== 1) continue;
        for (let z = 1; z < 4; z += 2) {
          const e = (d + z) % 4,
            es = DS[e];
          let j = i,
            h = g,
            J = I,
            mm = m,
            bb = bv,
            o = out,
            ee = ex,
            ww = wait;
          legs[3] = a;
          legs[4] = e;
          for (let b = 1; b <= R; b++) {
            const ph = h;
            j += es;
            h += DI[e];
            if (blocked[j]) break;
            if (e & 1 && o) J += F[h] - F[ph];
            if (home[j]) {
              if (o) {
                legs[5] = b;
                legs[6] = 0;
                offer(f, t + a + b, ww, Math.min(mm, HE[j]), J, bb, ee, h, legs);
                break;
              }
              ww++;
              continue;
            }
            if (!o) {
              o = true;
              ee = ph;
              if (e & 1) J += F[h] - F[ph];
            }
            if (ED[j] < mm) mm = ED[j];
            bb += val[j];
            if (stride > 1 && b % stride !== 1) continue;
            const c = cN[back][j];
            if (c < BIG) {
              const re = h + DI[back] * c;
              legs[5] = b;
              legs[6] = c;
              offer(
                f,
                t + a + b + c,
                ww,
                Math.min(mm, cM[back][j]),
                back & 1 ? J + F[re] - F[h] : J,
                bb + cV[back][j],
                ee,
                re,
                legs,
              );
            }
          }
        }
      }
    }

    // Shortest way home for each next cell, around walls and the own trail.
    function bfsEscape(c0, trailMin) {
      dist.fill(-1);
      let h = 0,
        t = 0;
      for (let v = 1; v < S - 1; v++)
        for (let i = v * S + 1, z = i + S - 2; i < z; i++)
          if (home[i] && !blocked[i]) {
            dist[i] = 0;
            queue[t++] = i;
          }
      // Outside, every shortest descent is known once all neighbours are.
      let need = me.out ? 0 : 9;
      if (me.out)
        for (let k = 0; k < 4; k++) if (!blocked[c0 + DS[k]] && dist[c0 + DS[k]] < 0) need++;
      while (h < t && need) {
        const i = queue[h++],
          n = dist[i] + 1;
        for (let k = 0; k < 4; k++) {
          const j = i + DS[k];
          if (dist[j] < 0 && !blocked[j]) {
            dist[j] = n;
            queue[t++] = j;
            if (j === c0 - S || j === c0 + S || j === c0 - 1 || j === c0 + 1) if (me.out) need--;
          }
        }
      }
      for (let f = 0; f < 4; f++) {
        const c = c0 + DS[f];
        if (f === (me.dir + 2) % 4 || blocked[c] || home[c]) continue;
        let i = c,
          prev = c0,
          m = Math.min(trailMin, ED[c]),
          n = 1;
        while (n < 90) {
          let bj = -1,
            bv = BIG;
          for (let k = 0; k < 4; k++) {
            const j = i + DS[k];
            if (j === prev || j === c0 || (j === c && n > 1) || dist[j] < 0) continue;
            const v = dist[j] * 64 - Math.min(ED[j], 30);
            if (v < bv) {
              bv = v;
              bj = j;
            }
          }
          if (bj < 0) {
            n = BIG;
            break;
          }
          prev = i;
          i = bj;
          n++;
          if (home[i]) {
            if (HE[i] < m) m = HE[i];
            break;
          }
          if (ED[i] < m) m = ED[i];
        }
        if (n < 90 && m - n > escape[f]) escape[f] = m - n;
      }
    }

    function room(c, c0) {
      if (blocked[c]) return 0;
      dist.fill(-1);
      dist[c0] = 0;
      dist[c] = 0;
      let h = 0,
        t = 0;
      queue[t++] = c;
      while (h < t && t < 160) {
        const i = queue[h++];
        for (let k = 0; k < 4; k++) {
          const j = i + DS[k];
          if (dist[j] < 0 && !blocked[j]) {
            dist[j] = 0;
            queue[t++] = j;
          }
        }
      }
      return t;
    }

    // Own cells that rival e would swallow by closing its loop at (tx, ty).
    const P = W + 2,
      seen = new Int32Array(P * (H + 2)),
      wet = new Int32Array(P * (H + 2));
    const X0 = new Int16Array(20),
      X1 = new Int16Array(20),
      Y0 = new Int16Array(20),
      Y1 = new Int16Array(20);
    let stamp = 0;
    for (let x = 0; x < P; x++) seen[x] = seen[P * (H + 1) + x] = 2e9;
    for (let y = 0; y < H + 2; y++) seen[y * P] = seen[y * P + P - 1] = 2e9;
    function swallow(e, tx, ty, time, owner, trail) {
      const r = e.id;
      stamp++;
      // The path: along x first, then y. Its corner is already covered by ED.
      let x = e.x,
        y = e.y;
      while (x !== tx) {
        x += tx > x ? 1 : -1;
        seen[(y + 1) * P + x + 1] = stamp;
      }
      while (y !== ty) {
        y += ty > y ? 1 : -1;
        seen[(y + 1) * P + x + 1] = stamp;
      }
      let h = 0,
        t = 0;
      const visit = (p, g) => {
        if (seen[p] < stamp) {
          seen[p] = stamp;
          if (owner[g] !== r && trail[g] !== r) wet[t++] = p;
        }
      };
      // Nothing outside the rival's bounding box can be enclosed.
      const x0 = Math.max(0, Math.min(X0[r], tx) - 1),
        x1 = Math.min(W - 1, Math.max(X1[r], tx) + 1),
        y0 = Math.max(0, Math.min(Y0[r], ty) - 1),
        y1 = Math.min(H - 1, Math.max(Y1[r], ty) + 1);
      const fence = (p) => {
        if (seen[p] < stamp) seen[p] = stamp;
      };
      for (let u = x0; u <= x1; u++) {
        fence(y0 * P + u + 1);
        fence((y1 + 2) * P + u + 1);
        visit((y0 + 1) * P + u + 1, y0 * W + u);
        visit((y1 + 1) * P + u + 1, y1 * W + u);
      }
      for (let v = y0; v <= y1; v++) {
        fence((v + 1) * P + x0);
        fence((v + 1) * P + x1 + 2);
        visit((v + 1) * P + x0 + 1, v * W + x0);
        visit((v + 1) * P + x1 + 1, v * W + x1);
      }
      while (h < t) {
        const p = wet[h++],
          row = (p / P) | 0,
          g = p - P - 1 - 2 * (row - 1);
        if (seen[p - 1] < stamp) visit(p - 1, g - 1);
        if (seen[p + 1] < stamp) visit(p + 1, g + 1);
        if (seen[p - P] < stamp) visit(p - P, g - W);
        if (seen[p + P] < stamp) visit(p + P, g + W);
      }
      // Dry cells: never reached, or reached only as rival land or trail.
      for (let v = Math.max(1, y0 - oy), vz = Math.min(S - 2, y1 - oy); v <= vz; v++) {
        const gy = v + oy;
        for (let u = Math.max(1, x0 - ox), uz = Math.min(S - 2, x1 - ox); u <= uz; u++) {
          const gx = u + ox,
            i = v * S + u;
          if (!home[i]) continue;
          if (time < HE[i] && (seen[(gy + 1) * P + gx + 1] < stamp || trail[gy * W + gx] === r)) HE[i] = time;
        }
      }
    }
    function threats(en, owner, trail) {
      const touch = new Uint8Array(20);
      for (let i = 0; i < M; i++)
        if (home[i]) {
          const r = trail[toMap(i)];
          if (r) touch[r] = 1;
        }
      if (!touch.includes(1)) return;
      X0.fill(BIG);
      Y0.fill(BIG);
      X1.fill(-1);
      Y1.fill(-1);
      for (let y = 0, g = 0; y < H; y++)
        for (let x = 0; x < W; x++, g++)
          for (let r = owner[g], k = 0; k < 2; r = trail[g], k++)
            if (r && touch[r]) {
              if (x < X0[r]) X0[r] = x;
              if (x > X1[r]) X1[r] = x;
              if (y < Y0[r]) Y0[r] = y;
              Y1[r] = y;
            }
      for (const e of en) {
        if (!touch[e.id] || !e.out) continue;
        const r = e.id;
        let nd = BIG,
          nx = 0,
          ny = 0;
        const Q = K.reach;
        for (let y = Math.max(0, e.y - Q); y <= Math.min(H - 1, e.y + Q); y++) {
          const a = Math.abs(y - e.y);
          for (let x = Math.max(0, e.x - Q + a), z = Math.min(W - 1, e.x + Q - a); x <= z; x++)
            if (owner[y * W + x] === r) {
              const q = a + Math.abs(x - e.x);
              if (q < nd) {
                nd = q;
                nx = x;
                ny = y;
              }
            }
        }
        if (nd < BIG) swallow(e, nx, ny, nd, owner, trail);
        for (let k = 0; k < 4; k++) {
          if (k === (e.dir + 2) % 4) continue;
          let x = e.x,
            y = e.y;
          for (let n = 1; n <= Q; n++) {
            x += DX[k];
            y += DY[k];
            if (x < 0 || y < 0 || x >= W || y >= H) break;
            const g = y * W + x;
            if (walls[g] || trail[g] === r) break;
            if (owner[g] === r) {
              if (x !== nx || y !== ny) swallow(e, x, y, n, owner, trail);
              break;
            }
          }
        }
      }
    }

    return (obs) => {
      const { players, owner, trail, tick } = obs;
      me = obs.me;
      id = me.id;
      left = LIMIT - tick;
      const here = me.y * W + me.x;
      if (!me.out) {
        path.length = 0;
        exit = here;
      } else path.push(here);
      last = here;
      ox = me.x - R - 1;
      oy = me.y - R - 1;
      const c0 = (R + 1) * S + R + 1;
      const en = [];
      let top = 0;
      for (const p of players)
        if (p.alive && p.id !== id) {
          en.push(p);
          if (p.area > top) top = p.area;
        }
      weight.fill(0);
      weight[0] = 1;
      for (const p of en)
        weight[p.id] = 1 + K.enemy * (0.5 + (0.5 * p.area) / (top + 1)) * (en.length < 3 ? 1.6 : 1);
      weight[id] = 0;

      // Weighted area integrals over the whole board.
      col.fill(0);
      for (let y = 0, i = 0; y < H; y++) {
        let row = 0;
        for (let x = 0; x < W; x++, i++) {
          const v = walls[i] ? 0 : weight[owner[i]],
            mid = col[x] + v / 2;
          col[x] += v;
          F[i] = row + mid / 2;
          row += mid;
        }
      }
      // Local window.
      blocked.fill(1);
      home.fill(0);
      const u0 = Math.max(1, -ox),
        u1 = Math.min(S - 1, W - ox),
        v0 = Math.max(1, -oy),
        v1 = Math.min(S - 1, H - oy);
      const prey = [];
      for (let v = v0; v < v1; v++) {
        let i = v * S + u0,
          g = (v + oy) * W + u0 + ox;
        for (let u = u0; u < u1; u++, i++, g++) {
          const o = owner[g],
            r = trail[g];
          blocked[i] = walls[g] || r === id ? 1 : 0;
          home[i] = o === id ? 1 : 0;
          val[i] = weight[o];
          if (r && r !== id) {
            const du = u - R - 1,
              dv = v - R - 1,
              q = Math.abs(du) + Math.abs(dv);
            if (q <= K.hunt) prey.push(r, i, q);
          }
        }
      }
      distances(en, 0);
      HE.set(ED);
      let border = me.out > 0;
      for (let f = 0; f < 4; f++) if (!home[c0 + DS[f]]) border = true;
      if (K.risk && border) {
        threats(en, owner, trail);
        if (me.out)
          for (let v = 1; v < S - 1; v++)
            for (let u = 1; u < S - 1; u++) {
              const i = v * S + u;
              if (home[i] && HE[i] < ED[i] && HE[i] <= Math.abs(u - R - 1) + Math.abs(v - R - 1)) {
                home[i] = 0;
                val[i] = 1;
              }
            }
      }

      let trailMin = BIG,
        I0 = 0,
        b0 = 0;
      if (me.out) {
        let pr = exit;
        for (const g of path) {
          const x = g % W,
            y = (g / W) | 0,
            u = x - ox,
            v = y - oy;
          if (u > 0 && v > 0 && u < S - 1 && v < S - 1) {
            const e = ED[v * S + u];
            if (e < trailMin) trailMin = e;
          } else
            for (const e of en) {
              const q = Math.abs(e.x - x) + Math.abs(e.y - y);
              if (q < trailMin) trailMin = q;
            }
          if (Math.abs(g - pr) === 1) I0 += F[g] - F[pr];
          b0 += weight[owner[g]];
          pr = g;
        }
      }
      ready.fill(false);
      best.fill(null);
      escape.fill(-BIG);
      const rev = (me.dir + 2) % 4;
      const base = { out: me.out > 0, ex: exit, m: trailMin, I: I0, bv: b0 };
      for (let f = 0; f < 4; f++) if (f !== rev) sweep(f, 0, c0, f, me.out ? 1 : 2, base);
      if (!me.out) {
        // Walk along own land first, then leave sideways.
        for (let f = 0; f < 4; f++) {
          if (f === rev) continue;
          let c = c0;
          for (let t = 1; t < R; t++) {
            c += DS[f];
            if (blocked[c] || !home[c]) break;
            if (t > 3 && (t + tick) % 3) continue;
            sweep(f, t, c, (f + 1) % 4, 3, base);
            sweep(f, t, c, (f + 3) % 4, 3, base);
          }
        }
      }
      if (border) bfsEscape(c0, trailMin);

      // Races against exposed rivals.
      const chase = [0, 0, 0, 0];
      if (prey.length) {
        const back = new Map();
        for (let k = 0; k < prey.length; k += 3) {
          const r = prey[k],
            i = prey[k + 1],
            q = prey[k + 2];
          let hd = back.get(r);
          if (hd === undefined) {
            const e = players[r - 1];
            hd = 13;
            for (let y = Math.max(0, e.y - 12); y <= Math.min(H - 1, e.y + 12); y++)
              for (let x = Math.max(0, e.x - 12); x <= Math.min(W - 1, e.x + 12); x++)
                if (owner[y * W + x] === r) {
                  const z = Math.abs(e.x - x) + Math.abs(e.y - y);
                  if (z < hd) hd = z;
                }
            back.set(r, hd);
          }
          const du = (i % S) - R - 1,
            dv = ((i / S) | 0) - R - 1;
          const gap = hd + (me.out ? K.opt : K.optHome) - q;
          if (gap < 0 && q > 1) continue;
          const w = (q <= hd ? 60 : 20) / q + (q === 1 ? 100 : 0);
          for (let f = 0; f < 4; f++)
            if (f !== rev && DX[f] * du + DY[f] * dv > 0 && w > chase[f]) chase[f] = w;
        }
      }

      let pick = -1,
        ps = -Infinity;
      for (let f = 0; f < 4; f++) {
        if (f === rev) continue;
        const c = c0 + DS[f];
        if (blocked[c]) continue;
        let s = 0;
        const b = best[f],
          own = home[c],
          mark = trail[here + DI[f]];
        let slack = escape[f];
        if (own) {
          slack = me.out ? Math.min(trailMin, HE[c]) - 1 : BIG;
          if (ED[c] <= 1) s -= mark ? 300 : 3000;
        } else {
          if (mark && slack < K.margin) {
            // Killing the only threat can open the way out.
            const keep = ED[c];
            slack = keep > 1 ? Math.max(slack, 0.5) : slack;
          }
          if (slack < K.margin) s -= 2000 + Math.min(200, K.margin - slack) * 50;
          else if (ED[c] <= 1) s -= 1000;
        }
        if (b) s += me.out ? b.s : b.s * 20;
        else if (!own) s -= me.out ? 150 : 40;
        s += chase[f] * (me.out ? 1 : 2);
        if (plan && plan.f === f) s += me.out ? 1 : 1.5;
        if (f === me.dir) s += 0.2;
        if (!b && !me.out) {
          // Deep inside: head for the closest edge that has space behind it.
          let g = here,
            k = 0,
            x = me.x,
            y = me.y;
          for (;;) {
            x += DX[f];
            y += DY[f];
            if (x < 0 || y < 0 || x >= W || y >= H || walls[y * W + x]) {
              k += 60;
              break;
            }
            g += DI[f];
            if (owner[g] !== id) break;
            k++;
          }
          s -= k * 0.2;
        }
        s += rng() * 0.01;
        if (slack < -500) s += room(c, c0) * 2 + Math.min(ED[c], 20);
        if (s > ps) {
          ps = s;
          pick = f;
        }
      }
      if (pick < 0) return me.dir;
      const b = best[pick];
      plan = null;
      if (b) {
        const f = b.n0 > 1 ? b.l0 : b.n0 === 1 ? b.l1 : b.n1 > 1 ? b.l1 : b.l2;
        plan = { f };
        if (!me.out) lambda = K.lam * b.s;
      }
      return pick;
    };
  };
}
export default make();

// Safe-loop planner with trail hunting. All state is per instance.
// The arena is padded by one blocked cell so neighbours are fixed offsets.
const DEFAULTS = {
  margin: 2, // required spare ticks between my loop closing and an enemy arriving
  k: 3, // fixed overhead in the gain rate
  pw: 1.0, // exponent on gain
  ew: 1.0, // extra value of enemy cells
  lw: 0.6, // extra value of the strongest enemy's cells
  amax: 26, // longest straight leg
  chase: 2, // how far beyond a certain kill to keep pressing from home
  hyst: 1.5, // preference for keeping direction
  tight: 0.9, // discount for loops with little spare time
};

// 1 where a leg length is tried.
const PICK1 = [0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1];
const PICK2 = [0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export default function factory(rng, cfg, tune) {
  const P = tune ? { ...DEFAULTS, ...tune } : DEFAULTS;
  const { W, H, LIMIT, walls } = cfg;
  const W2 = W + 2,
    M = W2 * (H + 2);
  const OFF = [-W2, 1, W2, -1];
  const X = new Int16Array(M),
    Y = new Int16Array(M);
  // templates: walls and rim are marked
  const solid = new Uint8Array(M).fill(1);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y + 1) * W2 + x + 1;
      X[i] = x;
      Y[i] = y;
      if (!walls[y * W + x]) solid[i] = 0;
    }
  const tplE = new Int16Array(M); // 0 blocks, 999 unvisited
  const tplH = new Int16Array(M); // -2 blocks, -1 unvisited
  for (let i = 0; i < M; i++) {
    tplE[i] = solid[i] ? 0 : 999;
    tplH[i] = solid[i] ? -2 : -1;
  }
  const kind = new Uint8Array(M), // 0 other, 1 my land, 2 blocked for me
    own = new Uint8Array(M),
    tr = new Uint8Array(M),
    dE = new Int16Array(M),
    dH = new Int16Array(M),
    dM = new Int16Array(M),
    from = new Int32Array(M),
    queue = new Int32Array(M),
    seen = new Uint32Array(M),
    mine = new Int32Array(M),
    S = new Int32Array((W + 1) * (H + 1));
  const W1 = W + 1;
  let stamp = 0;
  // bounding box of the current expedition
  let bx0 = 0,
    bx1 = 0,
    by0 = 0,
    by1 = 0;
  // best loop found this tick
  let best = -1,
    bestScore = 0,
    margin = 1,
    left = 0,
    d0 = 0,
    nTrail = 0;

  function score(first, T, low, x0, x1, y0, y1) {
    const slack = low - T;
    if (slack < margin || T > left) return;
    const a = y0 * W1,
      b = (y1 + 1) * W1;
    const gain = (S[b + x1 + 1] - S[a + x1 + 1] - S[b + x0] + S[a + x0]) / 10;
    if (gain <= 0) return;
    let s = (P.pw === 1 ? gain : Math.pow(gain, P.pw)) / (nTrail + T + P.k);
    if (slack < margin + 2) s *= P.tight;
    if (first === d0) s *= P.hyst;
    if (s > bestScore) {
      bestScore = s;
      best = first;
    }
  }

  // Finish a two-leg path by descending the distance-home field.
  function descend(first, cur, T, low, out, x0, x1, y0, y1, s, m, e) {
    const sx = X[s],
      sy = Y[s],
      mx = X[m],
      my = Y[m],
      ex = X[e],
      ey = Y[e];
    let prev = -1;
    for (let g = 0; g < 80; g++) {
      let bv = 1e9,
        bn = -1;
      for (let k = 0; k < 4; k++) {
        const n = cur + OFF[k];
        const h = dH[n];
        if (h < 0 || n === prev) continue;
        // not back across leg one (s-m) or leg two (m-e)
        if (kind[n] !== 1) {
          const x = X[n],
            y = Y[n];
          if (
            ((x - sx) * (x - mx) <= 0 && (y - sy) * (y - my) <= 0) ||
            ((x - mx) * (x - ex) <= 0 && (y - my) * (y - ey) <= 0)
          )
            continue;
        }
        const v = h * 1024 - dE[n];
        if (v < bv) {
          bv = v;
          bn = n;
        }
      }
      if (bn < 0) return;
      prev = cur;
      cur = bn;
      T++;
      const x = X[cur],
        y = Y[cur];
      if (x < x0) x0 = x;
      else if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      else if (y > y1) y1 = y;
      if (kind[cur] === 1) {
        if (out || nTrail) score(first, T, low, x0, x1, y0, y1);
        return;
      }
      out = true;
      if (dE[cur] < low) low = dE[cur];
      if (low - T < margin) return;
    }
  }

  // Enumerate out / across / back loops starting with direction d1.
  function loops(head, d1, low0) {
    const o1 = OFF[d1],
      amax = P.amax;
    let c1 = head,
      low1 = low0,
      out1 = false,
      a0 = bx0,
      a1 = bx1,
      b0 = by0,
      b1 = by1;
    for (let a = 1; a <= amax; a++) {
      c1 += o1;
      const k1 = kind[c1];
      if (k1 === 2) return;
      let x = X[c1],
        y = Y[c1];
      if (x < a0) a0 = x;
      else if (x > a1) a1 = x;
      if (y < b0) b0 = y;
      else if (y > b1) b1 = y;
      if (k1 === 1) {
        if (out1 || nTrail) {
          score(d1, a, low1, a0, a1, b0, b1);
          return;
        }
      } else {
        out1 = true;
        if (dE[c1] < low1) low1 = dE[c1];
      }
      if (low1 - a < margin || a > left) return;
      if (!PICK1[a]) continue;
      if (out1 || nTrail)
        descend(d1, c1, a, low1, out1, a0, a1, b0, b1, head, c1, c1);
      for (let side = 1; side <= 3; side += 2) {
        const o2 = OFF[(d1 + side) & 3];
        let c2 = c1,
          T = a,
          low2 = low1,
          out2 = out1,
          e0 = a0,
          e1 = a1,
          f0 = b0,
          f1 = b1;
        for (let b = 1; b <= amax; b++) {
          c2 += o2;
          T++;
          const k2 = kind[c2];
          if (k2 === 2) break;
          x = X[c2];
          y = Y[c2];
          if (x < e0) e0 = x;
          else if (x > e1) e1 = x;
          if (y < f0) f0 = y;
          else if (y > f1) f1 = y;
          if (k2 === 1) {
            if (out2 || nTrail) {
              score(d1, T, low2, e0, e1, f0, f1);
              break;
            }
          } else {
            out2 = true;
            if (dE[c2] < low2) low2 = dE[c2];
          }
          if (low2 - T < margin || T > left) break;
          if (!PICK2[b]) continue;
          // straight back parallel to leg one
          let c3 = c2,
            T3 = T,
            low3 = low2,
            out3 = out2,
            closed = false,
            g0 = e0,
            g1 = e1,
            h0 = f0,
            h1 = f1;
          for (let c = 0; c < 40; c++) {
            c3 -= o1;
            T3++;
            const k3 = kind[c3];
            if (k3 === 2) break;
            x = X[c3];
            y = Y[c3];
            if (x < g0) g0 = x;
            else if (x > g1) g1 = x;
            if (y < h0) h0 = y;
            else if (y > h1) h1 = y;
            if (k3 === 1) {
              if (out3 || nTrail) {
                score(d1, T3, low3, g0, g1, h0, h1);
                closed = true;
                break;
              }
            } else {
              out3 = true;
              if (dE[c3] < low3) low3 = dE[c3];
            }
            if (low3 - T3 < margin) break;
          }
          if (out2 || nTrail) {
            if (!closed || b <= 4)
              descend(d1, c2, T, low2, out2, e0, e1, f0, f1, head, c1, c2);
          }
        }
      }
    }
  }

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      head = (me.y + 1) * W2 + me.x + 1;
    d0 = me.dir;
    left = LIMIT - tick;
    const enemies = [];
    let strongest = 0,
      strongArea = -1;
    for (const p of players)
      if (p.alive && p.id !== id) {
        enemies.push(p);
        if (p.area > strongArea) (strongArea = p.area), (strongest = p.id);
      }

    // Padded copies of the board.
    nTrail = 0;
    dH.set(tplH);
    let h = 0,
      t = 0;
    for (let y = 0, i = 0; y < H; y++) {
      let c = (y + 1) * W2 + 1;
      for (let x = 0; x < W; x++, i++, c++) {
        const o = owner[i],
          v = trail[i];
        own[c] = o;
        tr[c] = v;
        if (o === id) {
          kind[c] = 1;
          dH[c] = 0;
          queue[t++] = c;
        } else kind[c] = solid[c] ? 2 : 0;
        if (v === id) {
          kind[c] = 2;
          dH[c] = -2;
          mine[nTrail++] = c;
        }
      }
    }
    for (let x = 0; x < W2; x++) kind[x] = kind[M - 1 - x] = 2;
    for (let c = 0; c < M; c += W2) kind[c] = kind[c + W2 - 1] = 2;

    // Distance home.
    while (h < t) {
      const i = queue[h++],
        nd = dH[i] + 1;
      let n = i - W2;
      if (dH[n] === -1) (dH[n] = nd), (queue[t++] = n);
      n = i + 1;
      if (dH[n] === -1) (dH[n] = nd), (queue[t++] = n);
      n = i + W2;
      if (dH[n] === -1) (dH[n] = nd), (queue[t++] = n);
      n = i - 1;
      if (dH[n] === -1) (dH[n] = nd), (queue[t++] = n);
    }

    // Earliest tick any enemy head can reach each cell.
    dE.set(tplE);
    (h = 0), (t = 0);
    for (const e of enemies) dE[(e.y + 1) * W2 + e.x + 1] = 0;
    for (const e of enemies) {
      const c = (e.y + 1) * W2 + e.x + 1,
        back = (e.dir + 2) & 3;
      for (let k = 0; k < 4; k++) {
        const n = c + OFF[k];
        if (k !== back && dE[n] > 1) (dE[n] = 1), (queue[t++] = n);
      }
    }
    while (h < t) {
      const i = queue[h++],
        nd = dE[i] + 1;
      let n = i - W2;
      if (dE[n] > nd) (dE[n] = nd), (queue[t++] = n);
      n = i + 1;
      if (dE[n] > nd) (dE[n] = nd), (queue[t++] = n);
      n = i + W2;
      if (dE[n] > nd) (dE[n] = nd), (queue[t++] = n);
      n = i - 1;
      if (dE[n] > nd) (dE[n] = nd), (queue[t++] = n);
    }

    let exMin = 999;
    for (let j = 0; j < nTrail; j++)
      if (dE[mine[j]] < exMin) exMin = dE[mine[j]];
    const atHome = kind[head] === 1;
    if (atHome || nTrail === 0) {
      bx0 = bx1 = me.x;
      by0 = by1 = me.y;
    } else {
      for (let j = 0; j < nTrail; j++) {
        const x = X[mine[j]],
          y = Y[mine[j]];
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }

    // Allowed first moves.
    const moves = [];
    for (let k = 0; k < 3; k++) {
      const d = (d0 + (k === 2 ? 3 : k)) & 3;
      if (kind[head + OFF[d]] !== 2) moves.push(d);
    }
    if (!moves.length) return d0;
    if (moves.length === 1) return moves[0];
    const clash = (d) => {
      const n = head + OFF[d];
      // Stepping onto an enemy head's trail cell is a kill, not a clash.
      return dE[n] <= 1 && !(tr[n] && tr[n] !== id && dE[n] === 0);
    };

    // ---- Attack: cut an exposed trail before its owner can get home. ----
    let attackDir = -1,
      attackScore = -1e9,
      chaseDir = -1,
      chaseScore = -1e9;
    let exposedCount = 0;
    for (const e of enemies) if (e.out) exposedCount++;
    if (exposedCount) {
      dM.set(tplH);
      for (let j = 0; j < nTrail; j++) dM[mine[j]] = -2;
      dM[head] = 0;
      (h = 0), (t = 0);
      for (const d of moves) {
        const n = head + OFF[d];
        dM[n] = 1;
        from[n] = head;
        queue[t++] = n;
      }
      const near = [],
        cell = [];
      let found = 0;
      while (h < t && found < exposedCount) {
        const i = queue[h++],
          nd = dM[i] + 1,
          v = tr[i];
        if (v && v !== id && near[v] === undefined) {
          near[v] = nd - 1;
          cell[v] = i;
          found++;
        }
        if (nd > 40) continue;
        for (let k = 0; k < 4; k++) {
          const n = i + OFF[k];
          if (dM[n] === -1) (dM[n] = nd), (from[n] = i), (queue[t++] = n);
        }
      }
      for (const e of enemies) {
        const m = near[e.id];
        if (!e.out || m === undefined || m > left) continue;
        // ticks the victim needs to get home
        let r = 99;
        stamp++;
        const start = (e.y + 1) * W2 + e.x + 1;
        seen[start] = stamp;
        let qh = 0,
          qt = 0,
          depth = 0;
        queue[qt++] = start;
        search: while (qh < qt && depth < m + 4) {
          const levelEnd = qt;
          depth++;
          while (qh < levelEnd) {
            const i = queue[qh++];
            for (let k = 0; k < 4; k++) {
              const n = i + OFF[k];
              if (solid[n] || seen[n] === stamp || tr[n] === e.id) continue;
              if (depth === 1 && k === ((e.dir + 2) & 3)) continue;
              if (own[n] === e.id) {
                r = depth;
                break search;
              }
              seen[n] = stamp;
              queue[qt++] = n;
            }
          }
        }
        // walk the attack path and see whether it exposes me
        let i = cell[e.id],
          first = i,
          exposed = nTrail > 0,
          threat = 999,
          victimThreat = 999;
        const back = own[i] === id ? 0 : Math.max(0, dH[i]);
        const danger = (c) => {
          const x = X[c],
            y = Y[c];
          for (const q of enemies) {
            const v = Math.abs(q.x - x) + Math.abs(q.y - y);
            if (q === e) {
              if (v < victimThreat) victimThreat = v;
            } else if (v < threat) threat = v;
          }
        };
        while (i !== head) {
          if (own[i] !== id) (exposed = true), danger(i);
          first = i;
          i = from[i];
        }
        let dir = -1;
        for (const d of moves) if (head + OFF[d] === first) dir = d;
        if (dir < 0) continue;
        for (let j = 0; j < nTrail; j++) danger(mine[j]);
        const bounty = 1 + e.area / (W * H) + (e.id === strongest ? 0.3 : 0);
        let ok = !exposed || m === 1;
        if (!ok) ok = threat > m + back && victimThreat >= Math.min(m, r);
        if (m > 1 && clash(dir)) ok = false;
        if (!ok) continue;
        if (m <= r) {
          const sc = (100 * bounty) / (m + 2);
          if (sc > attackScore) (attackScore = sc), (attackDir = dir);
        } else if (!exposed && m <= r + P.chase) {
          if (-m > chaseScore) (chaseScore = -m), (chaseDir = dir);
        }
      }
      if (attackDir >= 0) return attackDir;
    }

    // ---- Expansion: evaluate short polyline loops back to my land. ----
    const vFree = 10,
      vEnemy = Math.round(10 * (1 + P.ew)),
      vLead = Math.round(10 * (1 + P.ew + P.lw));
    for (let y = 0; y < H; y++) {
      let row = 0,
        c = (y + 1) * W2 + 1;
      const up = y * W1 + 1,
        here = up + W1;
      for (let x = 0; x < W; x++, c++) {
        const o = own[c];
        if (o !== id && !solid[c])
          row += o === 0 ? vFree : o === strongest ? vLead : vEnemy;
        S[here + x] = S[up + x] + row;
      }
    }
    margin = P.margin;
    // Protect a clear timeout lead.
    if (left < 120 && me.area > strongArea * 1.25) margin += 2;
    best = -1;
    bestScore = 0;
    for (const d of moves) if (!clash(d)) loops(head, d, exMin);
    if (chaseDir >= 0 && !nTrail) return chaseDir;
    if (best >= 0) return best;

    // ---- No profitable safe loop. ----
    if (nTrail || !atHome) {
      // Retreat: maximise spare time along the way home, then shortest.
      let pick = moves[0],
        ps = -1e18;
      for (const d of moves) {
        let i = head + OFF[d],
          len = 1,
          mn = exMin,
          prev = head;
        stamp++;
        seen[i] = stamp;
        if (own[i] !== id && dE[i] < mn) mn = dE[i];
        while (dH[i] !== 0 && len < 200) {
          let bv = 1e9,
            bn = -1;
          for (let k = 0; k < 4; k++) {
            const n = i + OFF[k];
            if (n === prev || dH[n] < 0 || seen[n] === stamp) continue;
            const v = dH[n] * 1024 - dE[n];
            if (v < bv) (bv = v), (bn = n);
          }
          if (bn < 0) break;
          prev = i;
          i = bn;
          seen[i] = stamp;
          len++;
          if (own[i] !== id && dE[i] < mn) mn = dE[i];
        }
        let s;
        const n = head + OFF[d];
        if (dH[i] === 0) s = Math.min(mn - len, 3) * 1000 - len * 10;
        else s = -1e7 + Math.min(dE[n], 50) * 100;
        if (clash(d)) s -= 1e6;
        // keep room to manoeuvre
        for (let k = 0; k < 4; k++) {
          const q = n + OFF[k];
          if (q !== head && kind[q] !== 2) s += 1;
        }
        s += rng() * 0.1;
        if (s > ps) (ps = s), (pick = d);
      }
      return pick;
    }

    // At home: travel over my land to the most promising border cell.
    stamp++;
    seen[head] = stamp;
    (h = 0), (t = 0);
    dM[head] = 0;
    for (const d of moves) {
      const n = head + OFF[d];
      if (own[n] === id && !clash(d))
        (seen[n] = stamp), (dM[n] = 1), (from[n] = d), (queue[t++] = n);
    }
    let goal = -1e9,
      gd = -1;
    while (h < t) {
      const i = queue[h++];
      let open = 0;
      for (let k = 0; k < 4; k++) {
        const n = i + OFF[k];
        if (solid[n]) continue;
        if (own[n] !== id) open += Math.min(dE[n], 12);
        else if (seen[n] !== stamp)
          (seen[n] = stamp),
            (dM[n] = dM[i] + 1),
            (from[n] = from[i]),
            (queue[t++] = n);
      }
      if (open) {
        const s = Math.min(dE[i], 20) + open * 0.3 - dM[i] * 1.3 + rng() * 0.5;
        if (s > goal) (goal = s), (gd = from[i]);
      }
    }
    if (gd >= 0) return gd;
    let pick = moves[0],
      ps = -1e18;
    for (const d of moves) {
      const n = head + OFF[d];
      let s = Math.min(dE[n], 30) + (own[n] === id ? 20 : 0) + rng();
      if (clash(d)) s -= 1000;
      if (s > ps) (ps = s), (pick = d);
    }
    return pick;
  };
}

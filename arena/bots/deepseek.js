// DeepSeek Tileman policy: farm compact capture loops, stay only while the
// enemy distance field keeps the whole fresh trail out of reach, otherwise run
// home on the shortest path. No imports, no shared state.
const DX = [0, 1, 0, -1],
  DY = [-1, 0, 1, 0],
  BACK = [2, 3, 0, 1];
const OPT = {
  margin: 1, // extra ticks of slack demanded on top of the loop length
  risk: 0, // total exposure ticks (enemy arrival shortfall) allowed in a loop
  riskWeight: 0.02, // score penalty per exposure tick
  riskCap: 0, // per-cell cap on exposure ticks (0 = uncapped)
  out: 26, // max length of the outward leg
  side: 30, // max length of the sideways leg
  home: 34, // max length of the return leg
  minGain: 5, // smallest estimated capture worth starting
  ratio: 3, // pseudo-cost added when ranking gain per tick
  probe: 1, // sample every probe-th leg length
};

export default function factory(rng, cfg) {
  const W = (cfg && cfg.W) | 0 || 72,
    H = (cfg && cfg.H) | 0 || 48,
    LIMIT = (cfg && cfg.LIMIT) | 0 || 900,
    N = W * H;
  const edist = new Int16Array(N),
    bfsq = new Int32Array(N),
    bfsAt = new Int32Array(N),
    ps = new Int32Array((W + 1) * (H + 1)),
    ox = new Int32Array(96),
    oy = new Int32Array(96);
  let plan = null,
    planAt = 0;

  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const box = (p, x0, y0, x1, y1) => {
    if (x1 < x0 || y1 < y0) return 0;
    return (
      p[(y1 + 1) * (W + 1) + x1 + 1] -
      p[y0 * (W + 1) + x1 + 1] -
      p[(y1 + 1) * (W + 1) + x0] +
      p[y0 * (W + 1) + x0]
    );
  };
  const landBox = (x0, y0, x1, y1) => box(ps, x0, y0, x1, y1);
  // 1 = the stored route lands home, 0 = still exposed, -1 = broken.
  function routeOk(mx, my, owner, trail, id) {
    let x = mx,
      y = my;
    for (let k = planAt; k < plan.length; k++) {
      const d = plan[k];
      x += DX[d];
      y += DY[d];
      if (!inb(x, y)) return -1;
      const c = y * W + x;
      if (trail[c] === id) return -1;
      if (owner[c] === id) return 1;
      if (edist[c] <= k - planAt + 1 + OPT.margin) return -1;
    }
    return plan.length ? 0 : -1;
  }

  function search(mx, my, dir, owner, trail, id, left) {
    for (let y = 0; y <= H; y++) ps[y * (W + 1)] = 0;
    for (let x = 0; x <= W; x++) ps[x] = 0;
    for (let y = 0; y < H; y++) {
      let row = 0;
      const base = y * W,
        prow = y * (W + 1),
        nrow = (y + 1) * (W + 1);
      for (let x = 0; x < W; x++) {
        if (owner[base + x] === id) row++;
        ps[nrow + x + 1] = ps[prow + x + 1] + row;
      }
    }
    let best = 0,
      bestRoute = null;
    for (let d = 0; d < 4; d++) {
      if (d === BACK[dir]) continue;
      let x = mx,
        y = my,
        off = 0,
        onLand = 0,
        px = mx, // last cell of our own land along the outbound ray
        py = my,
        k = 0;
      for (let l = 1; l <= OPT.out; l++) {
        const nx = x + DX[d],
          ny = y + DY[d];
        if (!inb(nx, ny)) break;
        const c = ny * W + nx;
        if (trail[c] === id) break;
        if (owner[c] === id) {
          if (off) break;
          px = nx;
          py = ny;
          onLand = l;
        } else off = 1;
        if (edist[c] <= 1) break;
        x = nx;
        y = ny;
        ox[k] = x;
        oy[k] = y;
        k++;
        if (!off || l % OPT.probe) continue;
        for (let s = 1; s <= 3; s += 2) {
          const sd = (d + s) % 4;
          let x1 = x,
            y1 = y;
          for (let m = 1; m <= OPT.side; m++) {
            const xx = x1 + DX[sd],
              yy = y1 + DY[sd];
            if (!inb(xx, yy)) break;
            const cc = yy * W + xx;
            if (owner[cc] === id || trail[cc] === id) break;
            if (edist[cc] <= 1) break;
            x1 = xx;
            y1 = yy;
            if (m % OPT.probe && m !== OPT.side) continue;
            const hd = BACK[d];
            let x2 = x1,
              y2 = y1;
            for (let n = 1; n <= OPT.home; n++) {
              const xxx = x2 + DX[hd],
                yyy = y2 + DY[hd];
              if (!inb(xxx, yyy)) break;
              const ccc = yyy * W + xxx;
              if (trail[ccc] === id) break;
              if (edist[ccc] <= 1) break;
              x2 = xxx;
              y2 = yyy;
              if (owner[ccc] === id) {
                const walk = l + m + n;
                if (walk + OPT.ratio + 2 > left) break;
                // Exposure: to cut a cell we lay q steps from now, a rival must
                // cover edist in more than `walk` ticks, since both clocks run.
                let risk = 0,
                  rx = mx,
                  ry = my;
                for (let q = 1; q <= walk && risk <= OPT.risk; q++) {
                  const dd = q <= l ? d : q <= l + m ? sd : hd;
                  rx += DX[dd];
                  ry += DY[dd];
                  if (q <= onLand) continue;
                  const f = walk + OPT.margin - edist[ry * W + rx];
                  if (f > 0)
                    risk += OPT.riskCap && f > OPT.riskCap ? OPT.riskCap : f;
                }
                if (risk > OPT.risk) break;
                const vx = [px, ox[l - 1], x1, x2],
                  vy = [py, oy[l - 1], y1, y2];
                let area = 0,
                  bx0 = px,
                  bx1 = px,
                  by0 = py,
                  by1 = py;
                for (let i = 0; i < 4; i++) {
                  const j = (i + 1) & 3;
                  area += vx[i] * vy[j] - vx[j] * vy[i];
                  if (vx[i] < bx0) bx0 = vx[i];
                  if (vx[i] > bx1) bx1 = vx[i];
                  if (vy[i] < by0) by0 = vy[i];
                  if (vy[i] > by1) by1 = vy[i];
                }
                area = Math.abs(area) / 2;
                const close = Math.abs(x2 - px) + Math.abs(y2 - py);
                const fresh = walk - onLand;
                const gain =
                  area + (fresh + close) / 2 + 1 - landBox(bx0, by0, bx1, by1);
                const value = gain / (walk + OPT.ratio) - risk * OPT.riskWeight;
                if (gain >= OPT.minGain && value > best) {
                  best = value;
                  const route = new Array(walk);
                  let z = 0;
                  for (let i = 0; i < l; i++) route[z++] = d;
                  for (let i = 0; i < m; i++) route[z++] = sd;
                  for (let i = 0; i < n; i++) route[z++] = hd;
                  bestRoute = route;
                }
                break;
              }
            }
          }
        }
      }
    }
    return bestRoute;
  }

  function bfsHome(mx, my, owner, trail, id) {
    const start = my * W + mx;
    bfsAt.fill(-1);
    let head = 0,
      tail = 0;
    bfsq[tail++] = start;
    bfsAt[start] = -2;
    while (head < tail) {
      const c = bfsq[head++],
        x = c % W,
        y = (c / W) | 0;
      for (let d = 0; d < 4; d++) {
        const xx = x + DX[d],
          yy = y + DY[d];
        if (!inb(xx, yy)) continue;
        const cc = yy * W + xx;
        if (bfsAt[cc] !== -1 || trail[cc] === id) continue;
        bfsAt[cc] = d;
        if (owner[cc] === id) {
          let cur = cc;
          for (;;) {
            const px = (cur % W) - DX[bfsAt[cur]],
              py = ((cur / W) | 0) - DY[bfsAt[cur]],
              pc = py * W + px;
            if (bfsAt[pc] === -2) return bfsAt[cur];
            cur = pc;
          }
        }
        bfsq[tail++] = cc;
      }
    }
    return -1;
  }

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      mx = me.x,
      my = me.y,
      dir = me.dir,
      out = me.out,
      left = LIMIT - tick;
    if (out === 0) {
      plan = null;
      planAt = 0;
    }
    edist.fill(-1);
    let qt = 0,
      foes = 0;
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (!q.alive || q.id === id) continue;
      foes++;
      const c = q.y * W + q.x;
      if (edist[c] < 0) {
        edist[c] = 0;
        bfsq[qt++] = c;
      }
    }
    if (foes) {
      for (let qh = 0; qh < qt; qh++) {
        const c = bfsq[qh],
          nd = edist[c] + 1;
        if (c >= W) {
          const j = c - W;
          if (edist[j] < 0) {
            edist[j] = nd;
            bfsq[qt++] = j;
          }
        }
        if (c < N - W) {
          const j = c + W;
          if (edist[j] < 0) {
            edist[j] = nd;
            bfsq[qt++] = j;
          }
        }
        if (c % W) {
          const j = c - 1;
          if (edist[j] < 0) {
            edist[j] = nd;
            bfsq[qt++] = j;
          }
        }
        if (c % W < W - 1) {
          const j = c + 1;
          if (edist[j] < 0) {
            edist[j] = nd;
            bfsq[qt++] = j;
          }
        }
      }
    } else edist.fill(30000); // nobody left to race: the board is free
    const back = BACK[dir];
    const legal = (d) => {
      if (d === back) return 0;
      const x = mx + DX[d],
        y = my + DY[d];
      return inb(x, y) && trail[y * W + x] !== id;
    };

    if (out > 0) {
      if (
        plan &&
        planAt < plan.length &&
        routeOk(mx, my, owner, trail, id) !== -1
      ) {
        const d = plan[planAt];
        if (legal(d)) {
          planAt++;
          return d;
        }
      }
      plan = null;
      const home = bfsHome(mx, my, owner, trail, id);
      if (home >= 0 && legal(home)) return home;
    } else if (left > OPT.ratio + 2) {
      let lead = 0;
      for (let i = 0; i < players.length; i++)
        if (players[i].alive && players[i].id !== id && players[i].area > lead)
          lead = players[i].area;
      if (!(left < 100 && me.area > lead + 4 * left)) {
        const route = search(mx, my, dir, owner, trail, id, left);
        if (route && legal(route[0])) {
          plan = route;
          planAt = 1;
          return route[0];
        }
      }
    }
    let pick = dir,
      high = -1e9;
    for (let d = 0; d < 4; d++) {
      if (!legal(d)) continue;
      const c = (my + DY[d]) * W + mx + DX[d];
      const v =
        (owner[c] === id ? 1000 : 0) +
        (trail[c] ? 300 : 0) +
        Math.min(edist[c], 12) +
        rng();
      if (v > high) {
        high = v;
        pick = d;
      }
    }
    return pick;
  };
}

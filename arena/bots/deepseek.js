// Tileman bot: short defensive loops that bank land, only in open water.
// Deterministic, allocation free, no imports.
const W = 72,
  H = 48,
  N = W * H;
const DX = [0, 1, 0, -1],
  DY = [-1, 0, 1, 0];

export default function (rng) {
  const comp = new Int16Array(N); // free-space component id, -1 = solid
  const csize = new Int32Array(N); // size per component id
  const dist = new Int16Array(N); // steps back to my land, -1 = unreachable
  const bfsq = new Uint16Array(N);
  const cand = new Int32Array(4);

  let phase = 0; // 0 on land, 1 out leg, 2 side leg, 3 home
  let planDir = -1,
    sideDir = -1;
  let depthGoal = 0,
    sideGoal = 0,
    legStart = 0;

  return function (o) {
    const me = o.me,
      owner = o.owner,
      trail = o.trail,
      players = o.players;
    const mx = me.x,
      my = me.y,
      out = me.out,
      id = me.id,
      np = players.length;

    // nearest enemy head, manhattan
    function gap(x, y) {
      let m = 40;
      for (let k = 0; k < np; k++) {
        const q = players[k];
        if (!q.alive || q.id === id) continue;
        const d = Math.abs(q.x - x) + Math.abs(q.y - y);
        if (d < m) m = d;
      }
      return m;
    }

    // free space components, only needed while safe on home land
    if (out === 0) {
      for (let i = 0; i < N; i++)
        comp[i] = owner[i] !== 0 || trail[i] !== 0 ? -1 : 0;
      let nc = 0;
      for (let i = 0; i < N; i++) {
        if (comp[i] !== 0) continue;
        nc++;
        let head = 0,
          tail = 0;
        bfsq[tail++] = i;
        comp[i] = nc;
        while (head < tail) {
          const c = bfsq[head++];
          const cx = c % W,
            cy = (c - cx) / W;
          for (let d = 0; d < 4; d++) {
            const nx = cx + DX[d],
              ny = cy + DY[d];
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const ni = ny * W + nx;
            if (comp[ni] !== 0) continue;
            comp[ni] = nc;
            bfsq[tail++] = ni;
          }
        }
        csize[nc] = tail;
      }
    }

    // distance back to home land; my own trail is impassable
    let dmin = 1 << 20;
    if (out > 0) {
      dist.fill(-1);
      let head = 0,
        tail = 0;
      for (let i = 0; i < N; i++)
        if (owner[i] === id && trail[i] !== id) {
          dist[i] = 0;
          bfsq[tail++] = i;
        }
      let cutoff = 1 << 20,
        found = false;
      while (head < tail) {
        const c = bfsq[head++];
        const dc = dist[c];
        if (dc > cutoff) break;
        if (!found) {
          const cx = c % W,
            cy = (c - cx) / W;
          if (Math.abs(cx - mx) + Math.abs(cy - my) === 1) {
            cutoff = dc + 2;
            found = true;
          }
        }
        const cx = c % W,
          cy = (c - cx) / W;
        for (let d = 0; d < 4; d++) {
          const nx = cx + DX[d],
            ny = cy + DY[d];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (dist[ni] !== -1 || trail[ni] === id) continue;
          dist[ni] = dc + 1;
          bfsq[tail++] = ni;
        }
      }
      for (let d = 0; d < 4; d++) {
        const nx = mx + DX[d],
          ny = my + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || trail[ny * W + nx] === id)
          continue;
        const v = dist[ny * W + nx];
        if (v >= 0 && v < dmin) dmin = v;
      }
    }

    // --- leg bookkeeping
    if (out === 0) {
      phase = 0;
      planDir = -1;
      sideDir = -1;
    } else {
      if (phase === 0) phase = 3;
      if (phase === 1) {
        const lx = mx + DX[planDir],
          ly = my + DY[planDir];
        const bad =
          lx < 0 ||
          ly < 0 ||
          lx >= W ||
          ly >= H ||
          trail[ly * W + lx] === id ||
          dist[ly * W + lx] < 0 ||
          gap(lx, ly) < 4 ||
          Math.min(lx, ly, W - 1 - lx, H - 1 - ly) < 2;
        if (out >= depthGoal || bad) {
          phase = 2;
          legStart = out;
          const a = (planDir + 1) % 4,
            b = (planDir + 3) % 4;
          const ax = mx + DX[a],
            ay = my + DY[a],
            bx = mx + DX[b],
            by = my + DY[b];
          const fa =
            ax >= 0 && ay >= 0 && ax < W && ay < H && trail[ay * W + ax] !== id;
          const fb =
            bx >= 0 && by >= 0 && bx < W && by < H && trail[by * W + bx] !== id;
          const sa = fa
            ? gap(ax, ay) * 2 + Math.min(ax, ay, W - 1 - ax, H - 1 - ay)
            : -999;
          const sb = fb
            ? gap(bx, by) * 2 + Math.min(bx, by, W - 1 - bx, H - 1 - by)
            : -999;
          sideDir = sa >= sb ? a : b;
          if (sa < 0 && sb < 0) phase = 3;
        }
      }
      if (phase === 2) {
        const lx = mx + DX[sideDir],
          ly = my + DY[sideDir];
        const bad =
          lx < 0 ||
          ly < 0 ||
          lx >= W ||
          ly >= H ||
          trail[ly * W + lx] === id ||
          dist[ly * W + lx] < 0 ||
          gap(lx, ly) < 4 ||
          Math.min(lx, ly, W - 1 - lx, H - 1 - ly) < 2;
        if (out - legStart >= sideGoal || bad) phase = 3;
      }
    }

    // candidates: never the reverse, the engine would force us forward into a wall
    const rev = (me.dir + 2) % 4;
    let ncand = 0;
    for (let d = 0; d < 4; d++) {
      if (d === rev) continue;
      const nx = mx + DX[d],
        ny = my + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || trail[ny * W + nx] === id)
        continue;
      cand[ncand++] = d;
    }
    if (ncand === 0) {
      for (let d = 0; d < 4; d++) {
        const nx = mx + DX[d],
          ny = my + DY[d];
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && trail[ny * W + nx] !== id)
          return d;
      }
      return me.dir;
    }

    let bestDir = cand[0],
      bestScore = -1e18;
    for (let k = 0; k < ncand; k++) {
      const d = cand[k];
      const nx = mx + DX[d],
        ny = my + DY[d];
      const ni = ny * W + nx;
      const own = owner[ni] === id;
      const g = gap(nx, ny);
      const bd = Math.min(nx, ny, W - 1 - nx, H - 1 - ny);
      let s = 0;

      if (out === 0) {
        if (!own) {
          let run = 0;
          for (let t = 1; t <= 10; t++) {
            const tx = nx + DX[d] * t,
              ty = ny + DY[d] * t;
            if (tx < 0 || ty < 0 || tx >= W || ty >= H) break;
            const ti = ty * W + tx;
            if (owner[ti] === id || trail[ti] === id) break;
            run++;
          }
          s = 30 + run * 2;
          s -= Math.max(0, 7 - g) * 12;
          s -= Math.max(0, 4 - bd) * 8;
          const cid = comp[ni];
          if (cid > 0) s += Math.min(18, csize[cid] * 0.015);
          if (run < 3) s -= 40;
          if (g < 4) s -= 120;
        } else {
          // shuffle on home land toward the emptiest border
          s = 3;
          let open = 0;
          for (let e = 0; e < 4; e++) {
            const ox = nx + DX[e],
              oy = ny + DY[e];
            if (ox < 0 || oy < 0 || ox >= W || oy >= H) continue;
            const oi = oy * W + ox;
            if (owner[oi] === 0 && trail[oi] === 0) {
              const cid = comp[oi];
              if (cid > 0) open += csize[cid] < 600 ? csize[cid] : 600;
            }
          }
          s += Math.min(14, open * 0.02);
          s -= Math.max(0, 5 - g) * 5;
        }
      } else {
        const v = dist[ni];
        const lead = phase === 1 ? planDir : phase === 2 ? sideDir : -1;
        if (own) {
          s = 90; // closing banks the pocket
        } else if (v < 0) {
          s = -400; // would seal myself off from home
        } else {
          s = -(v - dmin) * 9;
          let touch = 0;
          for (let e = 0; e < 4; e++) {
            const ox = nx + DX[e],
              oy = ny + DY[e];
            if (ox < 0 || oy < 0 || ox >= W || oy >= H) continue;
            if (trail[oy * W + ox] === id) touch++;
          }
          s -= touch * 4; // keep the return lane wide
        }
        if (lead >= 0) {
          if (d === lead) s += 16;
          if (d === (lead + 2) % 4) s -= 40;
        }
        s -= Math.max(0, 7 - g) * 14; // enemy heads eat trails
        s -= Math.max(0, 3 - bd) * 10;
        if (g <= 1) s -= 1000;
        if (g <= 3) phase = 3;
      }

      if (trail[ni] !== 0 && trail[ni] !== id) s += 8; // free kill
      if (d === me.dir) s += 1.5;
      if (d === (me.dir + 1) % 4) s += 0.3;

      if (s > bestScore) {
        bestScore = s;
        bestDir = d;
      }
    }

    if (
      out === 0 &&
      phase === 0 &&
      owner[my * W + mx + DX[bestDir] + DY[bestDir] * W] !== id
    ) {
      planDir = bestDir;
      let run = 0;
      for (let t = 1; t <= 12; t++) {
        const tx = mx + DX[bestDir] * t,
          ty = my + DY[bestDir] * t;
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) break;
        if (owner[ty * W + tx] === id) break;
        run++;
      }
      const clear = gap(mx, my);
      depthGoal = Math.max(2, Math.min(run - 1, 7, clear - 3));
      sideGoal = Math.max(2, Math.min(depthGoal + 1, 7));
      phase = 1;
      legStart = 0;
    }

    return bestDir;
  };
}

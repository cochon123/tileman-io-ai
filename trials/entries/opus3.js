// Opus3: threat-aware rectangle expander with opportunistic trail cutting.
export default function factory(rng, { W, H, LIMIT, count, walls }, over) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0],
    INF = 30000;
  const P = { MAXA: 18, MAXB: 18, MARGIN: 2, PLANM: 3, ATK: 14, EBIAS: 2.2, TC: 10, SIZEW: 0, INW: 1, HM: 1, LB: 3, ...over };
  if (P.ADAPT) P.MAXA = P.MAXB = Math.max(P.MAXA, Math.min(34, Math.round(Math.sqrt(N / count) * P.ADAPT)));
  const distE = new Int16Array(N),
    homeD = new Int16Array(N),
    myD = new Int16Array(N),
    first = new Int8Array(N),
    par = new Int32Array(N),
    eD = new Int16Array(N),
    q = new Uint16Array(N),
    gain = new Float32Array((W + 1) * (H + 1));
  let plan = [],
    lastOut = 0;

  function step(i, d) {
    const x = (i % W) + DX[d],
      y = ((i / W) | 0) + DY[d];
    if (x < 0 || y < 0 || x >= W || y >= H) return -1;
    return y * W + x;
  }

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      head = me.y * W + me.x,
      cd = me.dir,
      rev = (cd + 2) % 4;
    const enemies = players.filter((p) => p.alive && p.id !== id);
    if (!me.out && lastOut) plan = [];
    lastOut = me.out;

    // Enemy multi-source BFS distance (walls block).
    distE.fill(INF);
    let h = 0,
      t = 0;
    for (const e of enemies) {
      const i = e.y * W + e.x;
      distE[i] = 0;
      q[t++] = i;
    }
    while (h < t) {
      const i = q[h++],
        x = i % W,
        nd = distE[i] + 1;
      if (x > 0 && distE[i - 1] > nd && !walls[i - 1]) (distE[i - 1] = nd), (q[t++] = i - 1);
      if (x < W - 1 && distE[i + 1] > nd && !walls[i + 1]) (distE[i + 1] = nd), (q[t++] = i + 1);
      if (i >= W && distE[i - W] > nd && !walls[i - W]) (distE[i - W] = nd), (q[t++] = i - W);
      if (i < N - W && distE[i + W] > nd && !walls[i + W]) (distE[i + W] = nd), (q[t++] = i + W);
    }

    // Distance to own land, avoiding own trail; collect own trail threat.
    homeD.fill(INF);
    h = t = 0;
    let trailMin = INF,
      hasLand = false;
    const myTrail = [];
    for (let i = 0; i < N; i++) {
      if (owner[i] === id) {
        homeD[i] = 0;
        q[t++] = i;
        hasLand = true;
      }
      if (trail[i] === id) {
        myTrail.push(i);
        if (distE[i] < trailMin) trailMin = distE[i];
      }
    }
    while (h < t) {
      const i = q[h++],
        x = i % W,
        nd = homeD[i] + 1;
      let j;
      j = i - 1;
      if (x > 0 && homeD[j] > nd && !walls[j] && trail[j] !== id) (homeD[j] = nd), (q[t++] = j);
      j = i + 1;
      if (x < W - 1 && homeD[j] > nd && !walls[j] && trail[j] !== id) (homeD[j] = nd), (q[t++] = j);
      j = i - W;
      if (i >= W && homeD[j] > nd && !walls[j] && trail[j] !== id) (homeD[j] = nd), (q[t++] = j);
      j = i + W;
      if (i < N - W && homeD[j] > nd && !walls[j] && trail[j] !== id) (homeD[j] = nd), (q[t++] = j);
    }

    // Candidate moves.
    const cands = [];
    for (let d = 0; d < 4; d++) {
      if (d === rev) continue;
      const c = step(head, d);
      if (c < 0 || walls[c] || trail[c] === id) continue;
      const mine = owner[c] === id;
      const threat = Math.min(trailMin, distE[c]);
      const hd = mine ? 0 : homeD[c];
      const safe = mine || hd + P.MARGIN < threat;
      const headOn = distE[c] <= 1;
      const kill = trail[c] && trail[c] !== id;
      cands.push({ d, c, mine, hd, safe, headOn, kill, slack: threat - hd });
    }
    if (!cands.length) return cd;

    // Immediate kill.
    const kills = cands.filter((m) => m.kill);
    for (const m of kills) {
      if (m.headOn) continue;
      const v = players[trail[m.c] - 1];
      let ok = true;
      if (Math.abs(v.x - (m.c % W)) + Math.abs(v.y - ((m.c / W) | 0)) <= 1) ok = false;
      if (ok && !m.mine)
        for (const i of myTrail)
          if (Math.abs(v.x - (i % W)) + Math.abs(v.y - ((i / W) | 0)) <= 1) { ok = false; break; }
      if (ok && (m.mine || m.hd + 2 < trailMin || trailMin > 1)) return m.d;
    }

    const remaining = LIMIT - tick;

    // Hunt: reach an enemy trail before its owner gets home.
    const hunt = huntMove();
    if (hunt >= 0) {
      const m = cands.find((m) => m.d === hunt);
      if (m && !m.headOn) return hunt;
    }

    // Follow plan if still safe.
    if (plan.length) {
      const d = plan[0];
      const m = cands.find((m) => m.d === d);
      if (m && m.safe && !m.headOn && (m.mine || m.hd + 1 < remaining)) {
        plan.shift();
        return d;
      }
      plan = [];
    }

    if (owner[head] !== id && hasLand) return goHome();

    // At home: plan a new loop.
    if (hasLand && owner[head] === id) {
      const p = makePlan();
      if (p) {
        plan = p;
        const d = plan.shift();
        return d;
      }
      // Wander inside land, away from enemies.
      let best = null,
        bs = -Infinity;
      for (const m of cands) {
        let s = (m.mine ? 100 : 0) + Math.min(distE[m.c], 40) - (m.headOn ? 1000 : 0) + rng();
        if (s > bs) (bs = s), (best = m);
      }
      return best.d;
    }
    return survive();

    function goHome() {
      let best = null,
        bs = -Infinity;
      for (const m of cands) {
        let s = -m.hd * 10 + Math.min(distE[m.c], 30) * 0.1 - (m.headOn ? 1000 : 0) + rng() * 0.01;
        if (s > bs) (bs = s), (best = m);
      }
      return best.d;
    }

    function survive() {
      let best = null,
        bs = -Infinity;
      for (const m of cands) {
        let free = 0;
        for (let d = 0; d < 4; d++) {
          const c = step(m.c, d);
          if (c >= 0 && !walls[c] && trail[c] !== id) free++;
        }
        let s = free * 5 + Math.min(distE[m.c], 30) - (m.headOn ? 1000 : 0) + rng();
        if (s > bs) (bs = s), (best = m);
      }
      return best.d;
    }

    function huntMove() {
      // Quick check: any enemy trail nearby?
      let near = false;
      for (const e of enemies) {
        if (e.out && Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= P.ATK + e.out) {
          near = true;
          break;
        }
      }
      if (!near) return -1;
      // BFS from head (limited).
      myD.fill(INF);
      h = t = 0;
      for (let d = 0; d < 4; d++) {
        if (d === rev) continue;
        const c = step(head, d);
        if (c < 0 || walls[c] || trail[c] === id) continue;
        myD[c] = 1;
        first[c] = d;
        par[c] = head;
        q[t++] = c;
      }
      while (h < t) {
        const i = q[h++],
          x = i % W,
          nd = myD[i] + 1;
        if (nd > P.ATK) continue;
        const nbs = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1];
        for (const j of nbs) {
          if (j < 0 || myD[j] <= nd || walls[j] || trail[j] === id) continue;
          myD[j] = nd;
          first[j] = first[i];
          par[j] = i;
          q[t++] = j;
        }
      }
      const targets = [];
      for (const e of enemies) {
        if (!e.out) continue;
        const esc = escape(e);
        for (let i = 0; i < N; i++) {
          if (trail[i] !== e.id || myD[i] >= INF) continue;
          if (myD[i] > esc) continue;
          targets.push([myD[i], i, e]);
        }
      }
      targets.sort((u, v) => u[0] - v[0]);
      const manh = (p, i) => Math.abs((i % W) - p.x) + Math.abs(((i / W) | 0) - p.y);
      let tries = 0;
      for (const [md, i, v] of targets) {
        if (++tries > 12) break;
        const back = homeD[i] < INF ? homeD[i] : 40;
        const cells = myTrail.slice();
        for (let c = i; c !== head; c = par[c]) if (owner[c] !== id && c !== i) cells.push(c);
        let ok = true;
        for (const c of cells) {
          if (manh(v, c) <= md) { ok = false; break; }
          for (const e of enemies)
            if (e !== v && manh(e, c) <= md + back + P.HM) { ok = false; break; }
          if (!ok) break;
        }
        if (ok) return first[i];
      }
      return -1;
    }

    function escape(e) {
      eD.fill(-1);
      let hh = 0,
        tt = 0;
      const s = e.y * W + e.x;
      eD[s] = 0;
      q[tt++] = s;
      while (hh < tt) {
        const i = q[hh++],
          x = i % W,
          nd = eD[i] + 1;
        if (owner[i] === e.id) return eD[i];
        if (eD[i] > 60) break;
        const nbs = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1];
        for (const j of nbs) {
          if (j < 0 || eD[j] >= 0 || walls[j] || trail[j] === e.id) continue;
          eD[j] = nd;
          q[tt++] = j;
        }
      }
      return INF;
    }

    function makePlan() {
      // Prefix sums of gain.
      const W1 = W + 1;
      let lead = 0, la = 0;
      for (const e of enemies) if (e.area > la) (la = e.area), (lead = e.id);
      for (let y = 0; y < H; y++) {
        let row = 0;
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          let g = 0;
          if (!walls[i] && owner[i] !== id) g = owner[i] === lead ? P.LB : owner[i] ? P.EBIAS : 1;
          row += g;
          gain[(y + 1) * W1 + x + 1] = gain[y * W1 + x + 1] + row;
        }
      }
      const rect = (x0, y0, x1, y1) =>
        gain[(y1 + 1) * W1 + x1 + 1] - gain[y0 * W1 + x1 + 1] - gain[(y1 + 1) * W1 + x0] + gain[y0 * W1 + x0];
      const hx = me.x,
        hy = me.y;
      let best = null,
        bs = 0;
      const maxT = remaining - 2;
      for (let d1 = 0; d1 < 4; d1++) {
        if (d1 === rev) continue;
        let c1 = head,
          min1 = INF,
          outSteps = 0;
        for (let a = 1; a <= P.MAXA + 12; a++) {
          c1 = step(c1, d1);
          if (c1 < 0 || walls[c1]) break;
          if (a === 1 && distE[c1] <= 1) break;
          if (owner[c1] !== id) {
            outSteps++;
            if (distE[c1] < min1) min1 = distE[c1];
          }
          if (outSteps > P.MAXA) break;
          if (outSteps < 1) continue;
          for (const d2 of [(d1 + 1) % 4, (d1 + 3) % 4]) {
            let c2 = c1,
              min2 = min1;
            for (let b = 1; b <= P.MAXB; b++) {
              c2 = step(c2, d2);
              if (c2 < 0 || walls[c2]) break;
              if (owner[c2] !== id && distE[c2] < min2) min2 = distE[c2];
              const R = homeD[c2];
              if (R >= INF) continue;
              const T = outSteps + b + R;
              if (T > maxT) break;
              const minE = Math.min(min2, distE[c2]);
              const slack = minE - T;
              if (slack < P.PLANM) continue;
              const x2 = c2 % W,
                y2 = (c2 / W) | 0;
              const g = rect(Math.min(hx, x2), Math.min(hy, y2), Math.max(hx, x2), Math.max(hy, y2));
              const s = (g / (T + P.INW * (a - outSteps) + P.TC)) * (slack < 8 ? 0.8 : 1) + P.SIZEW * g / 100 + rng() * 0.01;
              if (s > bs) {
                bs = s;
                best = { d1, a, d2, b };
              }
            }
          }
        }
      }
      if (!best || bs < 0.3) return null;
      const p = [];
      for (let k = 0; k < best.a; k++) p.push(best.d1);
      for (let k = 0; k < best.b; k++) p.push(best.d2);
      return p;
    }
  };
}

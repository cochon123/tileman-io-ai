// Loop-excursion policy: leave own land, run a bounded rectangle, return by shortest safe path.
export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H;
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const INF = 999;
  const SC = 1;
  const MARGIN = 3;
  const stamp = new Int32Array(N);
  const lab = new Int8Array(N);
  const dist = new Int16Array(N);
  const q = new Int32Array(N);
  const mine = new Int32Array(N);
  let st = 0;
  let plan = null;

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir;
    const here = y * W + x;
    const onHome = owner[here] === id;
    if (onHome) plan = null;

    let nm = 0;
    for (let i = 0; i < N; i++) if (trail[i] === id) mine[nm++] = i;

    const foes = [];
    for (const p of players) if (p.alive && p.id !== id) foes.push(p);

    // enemy min manhattan distance to my trail cells
    const fd = foes.map((e) => {
      let m = INF;
      for (let k = 0; k < nm; k++) {
        const c = mine[k];
        const v = Math.abs((c % W) - e.x) + Math.abs(((c / W) | 0) - e.y);
        if (v < m) m = v;
      }
      return m;
    });

    // labeled BFS from head
    const dirs = [d, (d + 1) % 4, (d + 3) % 4];
    const valid = [false, false, false, false];
    const homeD = [INF, INF, INF, INF];
    const killD = [INF, INF, INF, INF];
    st++;
    stamp[here] = st;
    let qh = 0,
      qt = 0;
    for (const dir of dirs) {
      const nx = x + DX[dir],
        ny = y + DY[dir];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (walls[n] || trail[n] === id) continue;
      valid[dir] = true;
      stamp[n] = st;
      lab[n] = dir;
      dist[n] = 1;
      if (owner[n] === id) homeD[dir] = 1;
      else {
        if (trail[n] && trail[n] !== id) killD[dir] = 1;
        q[qt++] = n;
      }
    }
    while (qh < qt) {
      const c = q[qh++];
      const dd = dist[c];
      if (dd >= 60) break;
      const L = lab[c];
      const cx = c % W,
        cy = (c / W) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = cx + DX[k],
          ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (stamp[n] === st) continue;
        if (walls[n] || trail[n] === id) continue;
        stamp[n] = st;
        if (owner[n] === id) {
          if (homeD[L] > dd + 1) homeD[L] = dd + 1;
          continue;
        }
        if (trail[n] && killD[L] > dd + 1) killD[L] = dd + 1;
        lab[n] = L;
        dist[n] = dd + 1;
        q[qt++] = n;
      }
    }

    function man(e, n) {
      return Math.abs((n % W) - e.x) + Math.abs(((n / W) | 0) - e.y);
    }
    function nextCell(dir) {
      return (y + DY[dir]) * W + x + DX[dir];
    }
    function unsafe(dir) {
      const n = nextCell(dir);
      const homeNow = owner[n] === id;
      if (homeNow && nm === 0) return false;
      const r = homeD[dir];
      for (let i = 0; i < foes.length; i++) {
        let m = fd[i];
        if (!homeNow) {
          const v = man(foes[i], n);
          if (v < m) m = v;
        }
        if (m <= r + MARGIN) return true;
      }
      return false;
    }
    function headOn(dir) {
      const n = nextCell(dir);
      for (const e of foes) if (man(e, n) <= 1) return true;
      return false;
    }

    // ---------- on home land ----------
    if (onHome) {
      let best = -1,
        bs = -1e9;
      for (const dir of dirs) {
        if (!valid[dir]) continue;
        const n = nextCell(dir);
        // ray scoring
        let cx = x,
          cy = y,
          k = 0;
        while (
          cx >= 0 &&
          cy >= 0 &&
          cx < W &&
          cy < H &&
          owner[cy * W + cx] === id &&
          k < 60
        ) {
          cx += DX[dir];
          cy += DY[dir];
          k++;
        }
        let free = 0,
          val = 0;
        while (
          free < 14 &&
          cx >= 0 &&
          cy >= 0 &&
          cx < W &&
          cy < H &&
          !walls[cy * W + cx] &&
          trail[cy * W + cx] !== id
        ) {
          const o = owner[cy * W + cx];
          val += o === 0 ? 1 : o === id ? 0.2 : 1.4;
          free++;
          cx += DX[dir];
          cy += DY[dir];
        }
        let s = Math.min(val, 12) - k * 0.15 + rng() * 2 + (dir === d ? 1 : 0);
        if (free < 3) s -= 8;
        if (owner[n] !== id) {
          if (unsafe(dir)) s -= 100;
          if (LIMIT - tick < 9) s -= 200;
          if (killD[dir] === 1) s += 60;
        }
        if (headOn(dir)) s -= 30;
        if (s > bs) {
          bs = s;
          best = dir;
        }
      }
      if (best < 0) return d;
      const n = nextCell(best);
      if (owner[n] !== id) {
        const area = me.area;
        const sc = 4 + Math.floor(Math.sqrt(area) / 3);
        plan = {
          heading: best,
          L1: Math.max(3, Math.min(32, Math.round(SC * Math.sqrt(area) * (0.7 + 0.8 * rng())))),
          L2: Math.max(3, Math.min(40, Math.round(SC * Math.sqrt(area) * (0.9 + 1.1 * rng())))),
          t: rng() < 0.5 ? 1 : 3,
          phase: 1,
          turnAt: 0,
        };
        const cap = LIMIT - tick - 6,
          need = 2 * plan.L1 + plan.L2;
        if (need > cap) {
          const f = Math.max(0.2, cap / need);
          plan.L1 = Math.max(2, Math.round(plan.L1 * f));
          plan.L2 = Math.max(2, Math.round(plan.L2 * f));
        }
      }
      return best;
    }

    // ---------- out on a trail ----------
    if (!plan) plan = { heading: d, L1: 0, L2: 0, t: 1, phase: 3, turnAt: 0 };
    const out = me.out;
    if (plan.phase === 1 && out >= plan.L1) {
      plan.phase = 2;
      plan.turnAt = out;
    }
    if (plan.phase === 2 && out - plan.turnAt >= plan.L2) plan.phase = 3;
    if (out > 2 * (plan.L1 + plan.L2) + 12) plan.phase = 3;

    function pickReturn() {
      let best = -1,
        bs = 1e9;
      for (const dir of dirs) {
        if (!valid[dir]) continue;
        let s = homeD[dir] * 10 + rng();
        if (homeD[dir] >= INF) s += 5000;
        if (headOn(dir)) s += 200;
        if (killD[dir] === 1 && !headOn(dir)) s -= 15;
        if (dir === d) s -= 0.5;
        if (s < bs) {
          bs = s;
          best = dir;
        }
      }
      return best < 0 ? d : best;
    }

    if (plan.phase === 3) return pickReturn();

    // phases 1,2: want direction
    let want;
    if (plan.phase === 1) want = plan.heading;
    else want = (plan.heading + plan.t) % 4;
    // opportunistic kill
    for (const dir of dirs)
      if (valid[dir] && killD[dir] <= 3 && !unsafe(dir) && !headOn(dir)) {
        want = dir;
        break;
      }
    if (!valid[want]) {
      if (plan.phase === 1) {
        plan.phase = 2;
        plan.turnAt = out;
        want = (plan.heading + plan.t) % 4;
        if (!valid[want]) want = (plan.heading + 4 - plan.t) % 4;
        if (!valid[want]) {
          plan.phase = 3;
          return pickReturn();
        }
      } else {
        plan.phase = 3;
        return pickReturn();
      }
    }
    if (unsafe(want) || headOn(want) || homeD[want] >= INF) {
      plan.phase = 3;
      return pickReturn();
    }
    return want;
  };
}

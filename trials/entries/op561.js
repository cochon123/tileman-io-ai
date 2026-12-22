// Tempo policy: every excursion is a closed route whose completion time beats the
// earliest possible enemy arrival on any of its cells. Routes are ranked by land per tick.
export default function factory(rng, { W, H, LIMIT, walls }) {
  const P = { margin: 0, wait: 0.5, enemy: 13, over: 3, kill: 40, killArea: 0.5, spec: 0.3, reach: 34, launches: 36, every: 4, hold: 0.8, chase: 22, pad: 3, frac: 0, threat: 1, front: 0, span: 16, lead: 6, deep: 0 };
  const N = W * H, FAR = 999, BIG = N > 5000, EVERY = P.every + (BIG ? 2 : 0);
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0], STEP = [-W, 1, W, -1];
  const NB = new Int32Array(N * 4);
  for (let i = 0; i < N; i++) for (let d = 0; d < 4; d++) {
    const x = (i % W) + DX[d], y = ((i / W) | 0) + DY[d];
    NB[i * 4 + d] = x < 0 || y < 0 || x >= W || y >= H || walls[y * W + x] ? -1 : y * W + x;
  }
  const ED = new Int16Array(N), HD = new Int16Array(N), HS = new Int32Array(N), MD = new Int16Array(N), MP = new Int32Array(N);
  const Q = new Int32Array(N + 8), Q2 = new Int32Array(N + 8), stamp = new Int32Array(N), SAT = new Int32Array((W + 1) * (H + 1));
  const QS = new Int32Array(N);
  const TH = new Int16Array(N).fill(FAR), BX = new Int32Array(17 * 4);
  let thDirty = false;
  const VAL = new Int16Array(N), OV = new Int32Array(17);
  let mark = 0, qmark = 0;
  const path = new Int32Array(N + 8);
  let plan = null, pos = 0, rho = 1, planKill = 0, lastPlan = -99, landAt = 0;
  const LENS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 22, 26, 30, 34, 40, 46].filter((v) => v <= P.reach);
  const lenOk = new Uint8Array(128);
  for (const v of LENS) lenOk[v] = 1;
  let me, id, head, players, owner, trail, tick, trailCells = [], enemies = [];
  let bx0, bx1, by0, by1;

  function enemyDistance() {
    ED.fill(FAR);
    let e = 0;
    for (const q of enemies) {
      const h = q.y * W + q.x;
      ED[h] = 0;
    }
    for (const q of enemies) {
      const h = q.y * W + q.x;
      for (let d = 0; d < 4; d++) if (d !== (q.dir + 2) % 4) {
        const n = NB[h * 4 + d];
        if (n >= 0 && ED[n] > 1) { ED[n] = 1; Q[e++] = n; }
      }
    }
    for (let j = 0; j < e; j++) {
      const i = Q[j], v = ED[i] + 1;
      if (v > 70) break;
      for (let k = i * 4, z = k + 4; k < z; k++) {
        const n = NB[k];
        if (n >= 0 && ED[n] > v) { ED[n] = v; Q[e++] = n; }
      }
    }
  }
  function homeDistance() {
    let e = 0, top = 0;
    for (const q of enemies) if (q.area > top) top = q.area;
    OV.fill(10);
    for (const q of enemies) OV[q.id] = P.enemy + Math.round(P.lead * q.area / (top || 1));
    bx0 = W; bx1 = -1; by0 = H; by1 = -1;
    for (let y = 0, i = 0; y < H; y++) {
      let row = 0;
      const a = y * (W + 1), b = a + W + 1;
      for (let x = 0; x < W; x++, i++) {
        const o = owner[i];
        if (o === id) {
          if (TH[i] === FAR) { HD[i] = 0; HS[i] = i; Q[e++] = i; } else HD[i] = FAR;
          if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; by1 = y;
        } else {
          HD[i] = FAR;
          let v = 0;
          if (!walls[i]) { const f = ED[i]; v = o ? OV[o] + (f < 9 ? 0 : P.deep) : 10 + (f < P.span ? ((P.front * (P.span - f)) / P.span) | 0 : 0); }
          VAL[i] = v; row += v;
        }
        SAT[b + x + 1] = SAT[a + x + 1] + row;
      }
    }
    for (let j = 0; j < e; j++) {
      const i = Q[j], v = HD[i] + 1;
      if (v > 45) break;
      for (let k = i * 4, z = k + 4; k < z; k++) {
        const n = NB[k];
        if (n >= 0 && HD[n] > v && trail[n] !== id) { HD[n] = v; HS[n] = HS[i]; Q[e++] = n; }
      }
    }
  }
  // TH: soonest tick at which a rival closing its current loop could take each home cell.
  function threats() {
    if (thDirty) { TH.fill(FAR); thDirty = false; }
    if (!P.threat) return;
    let any = false;
    for (const q of enemies) if (q.out) { any = true; const b = q.id * 4; BX[b] = W; BX[b + 1] = -1; BX[b + 2] = H; BX[b + 3] = -1; }
    if (!any) return;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const t = trail[i];
      if (t && t !== id) grow(t * 4, x, y);
    }
    for (const q of enemies) if (q.out) {
      const b = q.id * 4;
      const v = escapeTime(q, 40);
      if (v > 40) continue;
      grow(b, escCell % W, (escCell / W) | 0);
      const x0 = Math.max(0, BX[b] - P.pad), x1 = Math.min(W - 1, BX[b + 1] + P.pad), y1 = Math.min(H - 1, BX[b + 3] + P.pad);
      for (let y = Math.max(0, BX[b + 2] - P.pad); y <= y1; y++) for (let i = y * W + x0, z = y * W + x1; i <= z; i++)
        if (owner[i] === id && TH[i] > v) { TH[i] = v; thDirty = true; }
    }
  }
  function grow(b, x, y) {
    if (x < BX[b]) BX[b] = x; if (x > BX[b + 1]) BX[b + 1] = x; if (y < BX[b + 2]) BX[b + 2] = y; if (y > BX[b + 3]) BX[b + 3] = y;
  }
  let escCell = 0;
  // Exact weighted enclosure for trail + route.
  function enclosed(cells, len) {
    mark += 2;
    const wall = mark, wet = mark + 1;
    let x0 = bx0, x1 = bx1, y0 = by0, y1 = by1, sum = 0;
    function solid(i) {
      if (stamp[i] === wall || owner[i] === id) return;
      stamp[i] = wall;
      const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    for (const i of trailCells) solid(i);
    for (let j = 0; j < len; j++) solid(cells[j]);
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(W - 1, x1 + 1); y1 = Math.min(H - 1, y1 + 1);
    let e = 0;
    for (let x = x0; x <= x1; x++) for (const i of [y0 * W + x, y1 * W + x])
      if (owner[i] !== id && stamp[i] < wall) { stamp[i] = wet; Q2[e++] = i; }
    for (let y = y0; y <= y1; y++) for (const i of [y * W + x0, y * W + x1])
      if (owner[i] !== id && stamp[i] < wall) { stamp[i] = wet; Q2[e++] = i; }
    for (let j = 0; j < e; j++) {
      const i = Q2[j], x = i % W;
      if (x > x0 && owner[i - 1] !== id && stamp[i - 1] < wall) { stamp[i - 1] = wet; Q2[e++] = i - 1; }
      if (x < x1 && owner[i + 1] !== id && stamp[i + 1] < wall) { stamp[i + 1] = wet; Q2[e++] = i + 1; }
      if (i - W >= y0 * W && owner[i - W] !== id && stamp[i - W] < wall) { stamp[i - W] = wet; Q2[e++] = i - W; }
      if (i + W < (y1 + 1) * W && owner[i + W] !== id && stamp[i + W] < wall) { stamp[i + W] = wet; Q2[e++] = i + W; }
    }
    for (let y = y0; y <= y1; y++) for (let i = y * W + x0, z = y * W + x1; i <= z; i++)
      if (owner[i] !== id && stamp[i] !== wet) sum += VAL[i];
    return sum / 10;
  }
  function boxGain(x0, x1, y0, y1) {
    const a = y0 * (W + 1), b = (y1 + 1) * (W + 1);
    return (SAT[b + x1 + 1] - SAT[a + x1 + 1] - SAT[b + x0] + SAT[a + x0]) / 10;
  }
  const TOP = 6;
  const best = Array.from({ length: TOP }, () => ({ s: -1e9 }));
  function clearTop() { for (const b of best) b.s = -1e9; }
  function offer(s, start, t0, a, l1, turn, l2) {
    if (s <= best[TOP - 1].s) return;
    const b = best.pop();
    b.s = s; b.start = start; b.t0 = t0; b.a = a; b.l1 = l1; b.turn = turn; b.l2 = l2;
    let j = best.length;
    while (j > 0 && best[j - 1].s < s) j--;
    best.splice(j, 0, b);
  }
  // Enumerate straight, turn, return-home routes from a cell.
  const F = 1 + P.frac;
  function routes(start, t0, a, tm, X0, X1, Y0, Y1, left, every) {
    let c = start, m = tm;
    const sx = start % W, sy = (start / W) | 0, outside = owner[start] !== id;
    const slackT = t0 * P.wait + P.margin;
    for (let l1 = 1; l1 <= P.reach; l1++) {
      c = NB[c * 4 + a];
      if (c < 0 || trail[c] === id) return;
      if (owner[c] === id) {
        if (l1 > 1 || outside) {
          if (m > l1 * F + slackT && t0 + l1 <= left && TH[c] > t0 + l1) {
            const x = c % W, y = (c / W) | 0;
            score(boxGain(Math.min(X0, x), Math.max(X1, x), Math.min(Y0, y), Math.max(Y1, y)), l1, start, t0, a, l1, 0, 0);
          }
        }
        return;
      }
      if (ED[c] < m) m = ED[c];
      if (m <= l1 + 1 + slackT) return;
      const cx = c % W, cy = (c / W) | 0;
      if (!every && !lenOk[l1]) continue;
      consider(c, l1, m, slackT, t0, left, X0, X1, Y0, Y1, cx, cy, start, a, l1, 0, 0);
      for (let turn = 1; turn <= 3; turn += 2) {
        const b = (a + turn) & 3;
        let g = c, mm = m;
        for (let l2 = 1; l2 <= P.reach; l2++) {
          g = NB[g * 4 + b];
          if (g < 0 || trail[g] === id) break;
          const k = l1 + l2, gx = g % W, gy = (g / W) | 0;
          if (owner[g] === id) {
            if (mm > k * F + slackT && t0 + k <= left && TH[g] > t0 + k)
              score(boxGain(Math.min(X0, cx, gx), Math.max(X1, cx, gx), Math.min(Y0, cy, gy), Math.max(Y1, cy, gy)), k, start, t0, a, l1, turn, l2);
            break;
          }
          if (ED[g] < mm) mm = ED[g];
          if (mm <= k + 1 + slackT) break;
          if (!lenOk[l2]) continue;
          const hd = HD[g];
          if (mm > (k + hd) * F + slackT && t0 + k + hd <= left) {
            const s = HS[g], hx = s % W, hy = (s / W) | 0;
            score(boxGain(Math.min(X0, cx, gx, hx), Math.max(X1, cx, gx, hx), Math.min(Y0, cy, gy, hy), Math.max(Y1, cy, gy, hy)), k + hd, start, t0, a, l1, turn, l2);
          }
        }
      }
    }
  }
  function consider(c, l1, m, slackT, t0, left, X0, X1, Y0, Y1, cx, cy, start, a) {
    const hd = HD[c];
    if (m > (l1 + hd) * F + slackT && t0 + l1 + hd <= left) {
      const s = HS[c], hx = s % W, hy = (s / W) | 0;
      score(boxGain(Math.min(X0, cx, hx), Math.max(X1, cx, hx), Math.min(Y0, cy, hy), Math.max(Y1, cy, hy)), l1 + hd, start, t0, a, l1, 0, 0);
    }
  }
  let ratio = true;
  function score(g, k, start, t0, a, l1, turn, l2) {
    offer(ratio ? g / (t0 + k + P.over) : g - rho * k, start, t0, a, l1, turn, l2);
  }
  // Expand a compact route to cells; returns null when it crosses itself or is not safe.
  function expand(b) {
    const out = [];
    mark += 2;
    const seen = mark;
    let c = b.start, m = FAR;
    for (let s = 0; s < 2; s++) {
      const d = s ? (b.a + b.turn) & 3 : b.a, l = s ? b.l2 : b.l1;
      for (let j = 0; j < l; j++) {
        c = NB[c * 4 + d];
        out.push(c); stamp[c] = seen;
        if (owner[c] !== id && ED[c] < m) m = ED[c];
      }
    }
    let from = out.length > 1 ? out[out.length - 2] : b.start;
    while (owner[c] !== id || TH[c] <= b.t0 + out.length) {
      let pick = -1, pv = -1;
      for (let d = 0; d < 4; d++) {
        const n = NB[c * 4 + d];
        if (n < 0 || n === from || stamp[n] === seen || HD[n] !== HD[c] - 1 || trail[n] === id) continue;
        const v = HD[n] === 0 ? FAR : ED[n];
        if (v > pv) { pv = v; pick = n; }
      }
      if (pick < 0) return null;
      from = c; c = pick; out.push(c); stamp[c] = seen;
      if (owner[c] !== id && ED[c] < m) m = ED[c];
    }
    const need = out.length * F + b.t0 * P.wait + P.margin;
    return m > need ? out : null;
  }
  function trailMinimum() {
    let m = FAR;
    for (const i of trailCells) if (ED[i] < m) m = ED[i];
    return m;
  }
  function myDistance(limit, homeOnly) {
    MD.fill(FAR);
    let e = 0;
    MD[head] = 0; MP[head] = -1; Q[e++] = head;
    for (let j = 0; j < e; j++) {
      const i = Q[j], v = MD[i] + 1;
      if (v > limit) break;
      for (let d = 0; d < 4; d++) {
        if (!j && d === (me.dir + 2) % 4) continue;
        const n = NB[i * 4 + d];
        if (n < 0 || MD[n] <= v || trail[n] === id || (homeOnly && owner[n] !== id)) continue;
        if (v === 1 && ED[n] <= 1 && !trail[n]) continue;
        MD[n] = v; MP[n] = i; Q[e++] = n;
      }
    }
    return e;
  }
  function walkTo(target) {
    const r = [];
    for (let c = target; c !== head; c = MP[c]) r.push(c);
    return r.reverse();
  }
  // Fewest moves for a rival to bank its trail.
  function escapeTime(q, limit) {
    qmark++;
    let e = 0;
    const h = q.y * W + q.x;
    Q2[e++] = h; QS[h] = qmark;
    let end = 1, j = 0;
    for (let v = 1; v <= limit; v++) {
      for (; j < end; j++) for (let d = 0; d < 4; d++) {
        const n = NB[Q2[j] * 4 + d];
        if (n < 0 || QS[n] === qmark || trail[n] === q.id) continue;
        if (owner[n] === q.id) { escCell = n; return v; }
        QS[n] = qmark; Q2[e++] = n;
      }
      end = e;
      if (j === end) break;
    }
    return limit + 1;
  }
  function manhattanMin(q, cells, from) {
    let m = FAR;
    for (let j = from; j < cells.length; j++) {
      const i = cells[j];
      if (owner[i] === id) continue;
      const v = Math.abs((i % W) - q.x) + Math.abs(((i / W) | 0) - q.y);
      if (v < m) m = v;
    }
    return m;
  }
  function findKill(left) {
    let any = false;
    for (const q of enemies) if (q.out) any = true;
    if (!any) return null;
    const e = myDistance(P.chase, false);
    const hit = new Map();
    for (let j = 1; j < e; j++) {
      const t = trail[Q[j]];
      if (t && t !== id && !hit.has(t)) hit.set(t, Q[j]);
    }
    let bestS = 0, res = null;
    for (const [qid, c] of hit) {
      const q = players[qid - 1], t = MD[c];
      if (!q.alive || t > left) continue;
      const esc = escapeTime(q, t + 1);
      const p = t <= esc ? 1 : P.spec / (t - esc);
      const r = walkTo(c);
      const back = HD[c] === FAR ? 60 : HD[c];
      let exposed = trailCells.length > 0;
      for (const i of r) if (owner[i] !== id) exposed = true;
      if (exposed) {
        if (p < 1) continue;
        let ok = back < 45;
        for (const o of enemies) {
          const lim = o === q ? t : t + back;
          if (Math.min(manhattanMin(o, r, 0), manhattanMin(o, trailCells, 0)) <= lim + (o === q ? -1 : P.margin)) { ok = false; break; }
        }
        if (!ok) continue;
      }
      const s = (p * (P.kill + P.killArea * q.area)) / (t + (exposed ? back : 0) + 1);
      if (s > bestS) { bestS = s; res = { cells: r, s, q: qid }; }
    }
    return res;
  }
  function planOk() {
    if (!plan || pos >= plan.length) return false;
    let k = plan.length - pos;
    if (tick + k > LIMIT) return false;
    if (owner[plan[plan.length - 1]] !== id) return false;
    for (let j = pos; j < plan.length; j++) if (trail[plan[j]] === id) return false;
    let first = pos;
    while (first < plan.length && owner[plan[first]] === id) first++;
    const need = trailCells.length ? k : k - (first - pos) * (1 - P.wait);
    for (const q of enemies) if (Math.min(manhattanMin(q, plan, pos), manhattanMin(q, trailCells, 0)) <= need + P.margin) return ED_ok(need);
    return true;
  }
  let edTick = -1;
  function needED() { if (edTick !== tick) { enemyDistance(); edTick = tick; } }
  function ED_ok(k) {
    needED();
    if (trailMinimum() <= k + P.margin) return false;
    for (let j = pos; j < plan.length; j++) if (owner[plan[j]] !== id && ED[plan[j]] <= k + P.margin) return false;
    return true;
  }
  function dirTo(c) {
    for (let d = 0; d < 4; d++) if (NB[head * 4 + d] === c) return d;
    return me.dir;
  }
  function refine(launch) {
    let bs = -1e9, res = null, val = 0;
    for (const b of best) {
      if (b.s < -1e8) break;
      const r = expand(b);
      if (!r) continue;
      const g = enclosed(r, r.length), k = r.length;
      const s = ratio ? g / (b.t0 + k + P.over) : g - rho * k;
      if (s > bs) { bs = s; res = r; val = s; if (launch) res = b.start === head ? r : walkTo(b.start).concat(r); }
    }
    return res && { cells: res, s: val };
  }
  function fallback(home) {
    let pick = me.dir, bs = -1e9;
    needED();
    for (let t = 0; t < 4; t++) {
      if (t === (me.dir + 2) % 4) continue;
      const n = NB[head * 4 + t];
      let s = rng() * 0.3;
      if (n < 0 || trail[n] === id) s -= 1e6;
      else {
        if (trail[n]) s += 60;
        else if (ED[n] <= 1) s -= home ? 500 : 30;
        if (home) {
          s -= owner[n] === id ? 0 : ED[n] <= HD[n] + 2 ? 200 : 5;
          let ex = 0;
          for (let d = 0; d < 4; d++) { const v = NB[n * 4 + d]; if (v >= 0 && trail[v] !== id) ex++; }
          s += ex + (t === me.dir ? 0.4 : 0);
        } else s -= HD[n] * 10 - Math.min(ED[n], 9);
      }
      if (s > bs) { bs = s; pick = t; }
    }
    return pick;
  }
  function follow() {
    const d = dirTo(plan[pos]);
    pos++;
    return d;
  }
  return (obs) => {
    me = obs.me; id = me.id; players = obs.players; owner = obs.owner; trail = obs.trail; tick = obs.tick;
    head = me.y * W + me.x;
    enemies = players.filter((q) => q.alive && q.id !== id);
    const left = LIMIT - tick;
    const out = me.out > 0;
    if (!out) trailCells.length = 0;
    else if (trailCells[trailCells.length - 1] !== head) trailCells.push(head);
    threats();
    const valid = planOk();
    const doomed = valid && TH[plan[plan.length - 1]] <= plan.length - pos;
    const due = doomed || tick - lastPlan >= EVERY;
    let near = false;
    for (const q of enemies) if (q.out && Math.abs(q.x - me.x) + Math.abs(q.y - me.y) < (BIG ? 12 : 14)) { near = true; break; }
    if (valid && !due && !near) return follow();
    needED();
    homeDistance();
    if (near || due || !valid) {
      const k = findKill(left);
      if (k && k.s > rho * 0.8) { plan = null; lastPlan = -99; return dirTo(k.cells[0]); }
    }
    if (valid && !due) return follow();
    lastPlan = tick;
    clearTop();
    let got = null;
    if (out) {
      ratio = false;
      let x0 = W, x1 = 0, y0 = H, y1 = 0;
      for (const i of trailCells) {
        const x = i % W, y = (i / W) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      const m = trailMinimum();
      for (let d = 0; d < 4; d++) if (d !== (me.dir + 2) % 4) routes(head, 0, d, m, x0, x1, y0, y1, left, true);
      got = refine(false);
      if (!got && !valid && thDirty) {
        TH.fill(FAR); thDirty = false; homeDistance(); clearTop();
        for (let d = 0; d < 4; d++) if (d !== (me.dir + 2) % 4) routes(head, 0, d, m, x0, x1, y0, y1, left, true);
        got = refine(false);
      }
      if (valid) {
        const rest = plan.slice(pos), s = enclosed(rest, rest.length) - rho * rest.length;
        if (!got || (!doomed && got.s <= s + 0.5)) return follow();
      }
      if (!got) { plan = null; lastPlan = -99; return fallback(false); }
      plan = got.cells; pos = 0;
      return follow();
    }
    ratio = true;
    const e = myDistance(40, true);
    const sites = [];
    for (let j = 0; j < e; j++) {
      const i = Q[j];
      for (let d = 0; d < 4; d++) {
        const n = NB[i * 4 + d];
        if (n >= 0 && owner[n] !== id && !(j === 0 && d === (me.dir + 2) % 4) && ED[n] > 2) sites.push(i * 4 + d);
      }
    }
    const stride = Math.max(1, sites.length / P.launches);
    for (let v = rng() * stride; v < sites.length; v += stride) {
      const s = sites[v | 0], i = s >> 2, x = i % W, y = (i / W) | 0;
      routes(i, MD[i], s & 3, FAR, x, x, y, y, left, false);
    }
    got = refine(true);
    if (valid && !doomed) {
      let f = pos;
      while (f < plan.length && owner[plan[f]] === id) f++;
      const rest = plan.slice(pos), s = enclosed(rest, rest.length) / (rest.length + P.over);
      if (!got || got.s <= s * 1.05) { rho = P.hold * s; return follow(); }
    }
    if (!got || got.s <= 0) { plan = null; lastPlan = tick - EVERY + 1; return fallback(true); }
    rho = P.hold * got.s;
    plan = got.cells; pos = 0;
    return follow();
  };
}

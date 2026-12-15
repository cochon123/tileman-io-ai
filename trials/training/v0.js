// Meridian. All state is local to a match.
export default function factory(rng, { W, H, LIMIT, count, walls, layout }) {
  const N = W * H, nb = new Int32Array(N * 4).fill(-1);
  const delta = [-W, 1, W, -1];
  for (let i = 0; i < N; i++) {
    if (walls[i]) continue;
    for (let d = 0; d < 4; d++) {
      const j = i + delta[d];
      if (j >= 0 && j < N && !walls[j] && (d !== 1 || j % W) && (d !== 3 || i % W))
        nb[4*i+d] = j;
    }
  }
  const queue = new Int32Array(N), seen = new Int32Array(N), dist = new Int16Array(N);
  const parent = new Int32Array(N), danger = new Int16Array(N), blocked = new Int32Array(N);
  const histories = Array.from({length: count + 1}, () => []);
  let stamp = 0, mark = 0, plan = [], target = 0;
  let me, id, here, owner, trail, foes, remaining;
  const pos = p => p.y * W + p.x;
  const man = (i, j) => Math.abs(i % W - j % W) + Math.abs((i / W | 0) - (j / W | 0));
  const direction = (i, j) => j-i === 1 ? 1 : j-i === -1 ? 3 : j > i ? 2 : 0;

  // Earliest arrival of any rival through the static terrain.
  function distances() {
    danger.fill(30000);
    let end = 0;
    for (const q of foes) {
      const s = pos(q);
      danger[s] = 0;
      queue[end++] = s;
    }
    for (let k = 0; k < end; k++) {
      const i = queue[k], t = danger[i] + 1;
      for (let d = 0; d < 4; d++) {
        const n = nb[4*i+d];
        if (n >= 0 && danger[n] > t) {
          danger[n] = t;
          queue[end++] = n;
        }
      }
    }
  }
  function path(s, goal) {
    const a = [];
    for (let i = goal; i !== s; i = parent[i]) a.push(i);
    return a.reverse();
  }
  function home(s, who, rev, limit, forbidden = -1) {
    if (owner[s] === who) return s;
    seen[s] = ++stamp;
    queue[0] = s;
    dist[s] = 0;
    let end = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k], t = dist[i] + 1;
      if (t > limit) break;
      for (let d = 0; d < 4; d++) {
        const j = nb[4*i+d];
        if (j < 0 || (!k && d === rev) || seen[j] === stamp ||
            trail[j] === who || blocked[j] === forbidden) continue;
        seen[j] = stamp;
        parent[j] = i;
        dist[j] = t;
        if (owner[j] === who) return j;
        queue[end++] = j;
      }
    }
    return -1;
  }
  function attack() {
    let best = 0, route;
    for (const q of foes) {
      if (!q.out) continue;
      let min = 999;
      for (const i of histories[q.id]) {
        const m = man(i, here);
        if (m < min && i !== here + delta[me.dir ^ 2]) min = m;
      }
      if (min > 20 || min > remaining || min > q.out + 2) continue;
      if (min > 1 && home(pos(q), q.id, q.dir ^ 2, min - 1) >= 0) continue;
      let hit = -1;
      seen[here] = ++stamp;
      queue[0] = here;
      dist[here] = 0;
      let end = 1;
      search: for (let k = 0; k < end; k++) {
        const i = queue[k], t = dist[i] + 1;
        if (t > min + 4) break;
        for (let l = 0; l < 4; l++) {
          const d = (l + me.dir) & 3, j = nb[4*i+d];
          if (j < 0 || (!k && l === 2) || seen[j] === stamp || trail[j] === id) continue;
          seen[j] = stamp;
          dist[j] = t;
          parent[j] = i;
          if (trail[j] === q.id) { hit = j; break search; }
          queue[end++] = j;
        }
      }
      if (hit < 0) continue;
      const a = path(here, hit), steps = a.length;
      if (steps > remaining || (steps > min && home(pos(q), q.id, q.dir ^ 2, steps-1) >= 0)) continue;
      let slack = 999;
      for (const i of histories[id]) slack = Math.min(slack, man(i, pos(q)));
      ++mark;
      for (const i of a) {
        if (owner[i] !== id) {
          blocked[i] = mark;
          if (trail[i] !== q.id) slack = Math.min(slack, man(i, pos(q)));
        }
      }
      if (slack <= steps) continue;
      if (foes.length === 1) { target = q.id; return a; }
      if (owner[hit] !== id) {
        const dest = home(hit, id, direction(hit, a.at(-2) ?? here), 45, mark);
        if (dest < 0) continue;
        a.push(...path(hit,dest));
      }
      let dangerTime = 999;
      for (const r of foes) {
        if (r === q) continue;
        const j = pos(r);
        for (const i of histories[id]) dangerTime = Math.min(dangerTime, man(i,j));
        for (const i of a) dangerTime = Math.min(dangerTime, man(i,j));
      }
      if (dangerTime <= Math.min(a.length, remaining)) continue;
      const score = (100 + q.area) / (3 + a.length);
      if (score > best) { best = score; route = a; target = q.id; }
    }
    return route;
  }

  // Enumerate launches reachable over our land, sweeping a band between
  // the outgoing segment and its parallel return. Project each column
  // back toward the frontier for an estimate of newly enclosed land.
  function expand() {
    distances();
    let best = -1, result;
    seen[here] = ++stamp;
    queue[0] = here;
    dist[here] = 0;
    let end = 1;
    for (let l = 0; l < end; l++) {
      const s = queue[l], travel = dist[s];
      const rev = l === 0 ? me.dir ^ 2 : direction(s, parent[s]);
      for (let d = 0; d < 4; d++) {
        let i = nb[4*s+d];
        if (i < 0 || rev === d) continue;
        if (owner[i] === id) {
          if (travel < 15 && seen[i] !== stamp && (travel || danger[i] > 1)) {
            seen[i] = stamp;
            parent[i] = s;
            dist[i] = travel + 1;
            queue[end++] = i;
          }
          continue;
        }
        let limit = Math.min(remaining - travel, 52), gain = 0;
        for (let u = 1; i >= 0; u++, i = nb[4*i+d]) {
          limit = Math.min(limit, danger[i] - 1 - travel);
          if (u > limit) break;
          if (owner[i] === id) {
            const score = gain / (travel + u + 1);
            if (score > best) { best = score; result = [s,d,u,0,0,0]; }
            break;
          }
          gain += owner[i] ? 1.65 : 1;
          for (let turn = 1; turn < 4; turn += 2) {
            const side = (d + turn) & 3;
            let bound = limit, area = gain, j = i;
            for (let v = 1; ; v++) {
              j = nb[4*j+side];
              if (j < 0) break;
              bound = Math.min(bound, danger[j] - 1 - travel);
              if (u+v > bound) break;
              let h = j, w = 0, cost = bound, col = 0;
              while (h >= 0 && owner[h] !== id && u+v+w < bound) {
                col += owner[h] ? 1.65 : 1;
                h = nb[4*h+(d^2)];
                w++;
                if (h >= 0) cost = Math.min(cost, danger[h] - 1 - travel);
              }
              const steps = u+v+w;
              if (h >= 0 && owner[h] === id) {
                area += col;
                if (steps <= cost) {
                  const score = area / (travel + steps + 1);
                  if (score > best) { best = score; result = [s,d,u,side,v,w]; }
                }
                if (!w) break;
              } else area += 1;
            }
          }
        }
      }
    }
    if (result) {
      let [s,d,u,side,v,w] = result;
      const a = path(here, s);
      for (let i = 0; i < u; i++) a.push(s += delta[d]);
      for (let i = 0; i < v; i++) a.push(s += delta[side]);
      for (let i = 0; i < w; i++) a.push(s -= delta[d]);
      return a;
    }
    return [];
  }
  function evade() {
    let best = -1e9, choice = me.dir;
    for (let d = 0; d < 4; d++) {
      const i = nb[4*here+d];
      if (d === (me.dir ^ 2) || i < 0 || trail[i] === id) continue;
      let close = 100, ways = 0;
      for (const q of foes) {
        if (pos(q) === i && trail[i]) continue;
        const t = man(i, pos(q));
        if (t === 1 && i === pos(q) + delta[q.dir ^ 2]) continue;
        close = Math.min(close, t);
      }
      for (let j = 0; j < 4; j++) {
        const z = nb[4*i+j];
        if (z >= 0 && z !== here && trail[z] !== id) ways++;
      }
      const score = (owner[i] === id ? 120 : 0) + (trail[i] ? 45 : 0) +
        (close === 1 ? -500 : Math.min(20,close)) + (!ways ? -200 : 0) + rng() * 2;
      if (score > best) { best = score; choice = d; }
    }
    return choice;
  }
  return obs => {
    ({me, owner, trail} = obs);
    id = me.id;
    here = pos(me);
    remaining = LIMIT - obs.tick;
    foes = [];
    for (const q of obs.players) {
      if (!q.alive) continue;
      if (q.id !== id) foes.push(q);
      if (q.out) histories[q.id].push(pos(q));
      else histories[q.id].length = 0;
    }
    if (target && (!obs.players[target-1].alive || !obs.players[target-1].out)) target = 0;
    if (!target) {
      const a = attack();
      if (a) plan = a;
    }
    if (!target && plan.length && owner[plan.at(-1)] !== id) plan = [];
    if (!plan.length) {
      if (me.out) {
        const j = home(here, id, me.dir ^ 2, N);
        if (j >= 0) plan = path(here,j);
      } else plan = expand();
    }
    if (plan.length) return direction(here,plan.shift());
    return evade();
  };
}

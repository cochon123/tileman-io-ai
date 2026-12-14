export default function astra(rng, { W, H, LIMIT, count }) {
  const N = W * H,
    step = [-W, 1, W, -1];
  const next = new Int32Array(4 * N);
  const distance = new Int16Array(N),
    queue = new Int32Array(N);
  const first = new Int8Array(N),
    danger = new Int16Array(N);
  const home = new Int16Array(count + 1);
  const depth = new Int16Array(4 * N),
    safe = new Int16Array(4 * N);
  const value = new Float32Array(4 * N),
    weight = new Float32Array(count + 1);
  const xs = new Int16Array(N),
    ys = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    const x = (xs[i] = i % W),
      y = (ys[i] = (i / W) | 0);
    next[4 * i] = y ? i - W : -1;
    next[4 * i + 1] = x + 1 < W ? i + 1 : -1;
    next[4 * i + 2] = y + 1 < H ? i + W : -1;
    next[4 * i + 3] = x ? i - 1 : -1;
  }

  let chase = -1;
  let route = [],
    pos = 0,
    length = 0,
    span = 0,
    extended = 0;
  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      start = me.x + me.y * W,
      back = me.dir ^ 2;
    const left = LIMIT - tick;
    let rivals = 0,
      nearest = N,
      leader = 0;
    for (const q of players)
      if (q.alive && q.id !== id) {
        rivals++;
        leader = Math.max(leader, q.area);
        nearest = Math.min(
          nearest,
          Math.abs(me.x - q.x) + Math.abs(me.y - q.y),
        );
      }
    // A collision kills both heads even when one has already cut the other.
    function legal(d) {
      const i = next[4 * start + d];
      if (d === back || i < 0 || trail[i] === id) return false;
      if (nearest <= 2)
        for (const q of players)
          if (q.alive && q.id !== id) {
            const dx = xs[i] - q.x,
              dy = ys[i] - q.y;
            if (
              Math.abs(dx) + Math.abs(dy) === 1 &&
              i !== q.y * W + q.x - step[q.dir]
            )
              return false;
          }
      return true;
    }
    for (let d = 0; d < 4; d++) {
      const i = next[4 * start + d];
      if (i >= 0 && trail[i] && legal(d)) {
        pos = route.length;
        return d;
      }
    }
    // Finish a short interception before routing back to friendly land.
    if (me.out && chase >= 0 && trail[chase] && trail[chase] !== id) {
      const n = Math.abs(xs[chase] - me.x) + Math.abs(ys[chase] - me.y);
      for (let d = 0; d < 4; d++) {
        const j = next[4 * start + d];
        if (
          legal(d) &&
          Math.abs(xs[chase] - xs[j]) + Math.abs(ys[chase] - ys[j]) < n
        )
          return d;
      }
    }
    chase = -1;
    if (me.out && pos < route.length) {
      let end = start;
      for (let j = pos; j < route.length; j++) end += step[route[j]];
      if (owner[end] === id && legal(route[pos])) {
        // At either corner, spend any extra time gained as rivals moved away.
        // Recheck the existing trail as well as both new sides before extending.
        const corner = pos === length ? 1 : pos === length + span ? 2 : 0;
        if (corner && corner > extended && left > route.length - pos) {
          extended = corner;
          function clearance(i) {
            let v = 1000;
            for (const q of players)
              if (q.alive && q.id !== id)
                v = Math.min(v, Math.abs(xs[i] - q.x) + Math.abs(ys[i] - q.y));
            return v;
          }
          let cap = left,
            i = start;
          for (let j = pos - 1; j >= 0; j--) {
            cap = Math.min(cap, clearance(i) - 1);
            i -= step[route[j]];
          }
          const d = route[0],
            e = route[length];
          let gain = 0,
            extra = 0,
            backSteps = 0,
            tip = start,
            newSpan = span;
          for (let a = 1; a <= cap; a++) {
            tip = next[4 * tip + me.dir];
            if (tip < 0 || owner[tip] === id) break;
            cap = Math.min(cap, clearance(tip) - 1);
            let j = tip,
              budget = cap,
              n = a;
            if (corner === 1) {
              for (let b = 0; b < span; b++) {
                j = next[4 * j + e];
                n++;
                budget = Math.min(budget, clearance(j) - 1);
                if (owner[j] === id) break;
              }
            }
            let r = 0;
            while (
              j >= 0 &&
              owner[j] !== id &&
              n + r < budget &&
              r <= length + a
            ) {
              j = next[4 * j + (d ^ 2)];
              r++;
              if (j >= 0) budget = Math.min(budget, clearance(j) - 1);
            }
            if (j < 0 || owner[j] !== id || n + r > budget) continue;
            const benefit = corner === 1 ? a * (n - a + 1) : a * length;
            const cost = n + r - (route.length - pos);
            if (benefit - 1.5 * cost > gain) {
              gain = benefit - 1.5 * cost;
              extra = a;
              backSteps = r;
              if (corner === 1) newSpan = n - a;
            }
          }
          if (extra) {
            if (corner === 1) {
              length += extra;
              span = newSpan;
            } else span += extra;
            route.length = 0;
            for (let j = 0; j < length; j++) route.push(d);
            for (let j = 0; j < span; j++) route.push(e);
            for (let j = 0; j < backSteps; j++) route.push(d ^ 2);
          }
        }
        return route[pos++];
      }
    }
    pos = route.length;
    // Manhattan lower bound for every rival's arrival, including future trail.
    danger.fill(1000);
    weight[0] = 1;
    for (const q of players)
      if (q.alive && q.id !== id) {
        danger[q.y * W + q.x] = 0;
        weight[q.id] = 1.8 + (1.45 * q.area) / Math.max(1, leader);
      }
    weight[id] = 0;
    for (let i = 0; i < N; i++) {
      let v = danger[i];
      if (xs[i] && danger[i - 1] < v) v = danger[i - 1] + 1;
      if (i >= W && danger[i - W] < v) v = danger[i - W] + 1;
      danger[i] = v;
    }
    let exposure = 1000;
    for (let i = N - 1; i >= 0; i--) {
      let v = danger[i];
      if (xs[i] < W - 1 && danger[i + 1] < v) v = danger[i + 1] + 1;
      if (i < N - W && danger[i + W] < v) v = danger[i + W] + 1;
      danger[i] = v;
      if (trail[i] === id && v < exposure) exposure = v;
    }
    // Shortest escape after a cut, or if a planned landing was stolen.
    if (me.out) {
      distance.fill(-1);
      distance[start] = 0;
      queue[0] = start;
      let best = -1e9,
        move = -1;
      for (let h = 0, t = 1; h < t; h++) {
        const i = queue[h],
          n = distance[i] + 1;
        for (let d = 0; d < 4; d++) {
          const j = next[4 * i + d];
          if (j < 0 || distance[j] >= 0 || trail[j] === id || (!h && !legal(d)))
            continue;
          distance[j] = n;
          first[j] = h ? first[i] : d;
          if (owner[j] === id) {
            const score =
              -n +
              Math.min(0, danger[j] - n - 1) * 2 +
              danger[next[4 * start + first[j]]] * 0.1;
            if (score > best) {
              best = score;
              move = first[j];
            }
          } else if (n < -best + 3) queue[t++] = j;
        }
      }
      if (move >= 0) return move;
    }
    // Search our connected land. Each reachable boundary cell can launch a loop.
    distance.fill(-1);
    distance[start] = 0;
    queue[0] = start;
    first[start] = -1;
    let t = 1,
      guard = -1,
      guardScore = -1e9;
    let attack = -1,
      attackScore = -1e9,
      target = -1;
    for (let h = 0; h < t; h++) {
      const i = queue[h],
        n = distance[i] + 1;
      for (let d = 0; d < 4; d++) {
        const j = next[4 * i + d];
        if (j < 0 || distance[j] >= 0 || owner[j] !== id || (!h && !legal(d)))
          continue;
        distance[j] = n;
        first[j] = h ? first[i] : d;
        queue[t++] = j;
        if (trail[j] && trail[j] !== id && n <= 12 && -n > attackScore) {
          attackScore = -n;
          attack = first[j];
        }
        const s = -danger[j] - 0.38 * n + (danger[j] === 1 ? 0.5 : 0);
        if (s > guardScore) {
          guardScore = s;
          guard = first[j];
        }
      }
    }
    if (attack >= 0 && attackScore >= -4) return attack;
    // Find exposed trails which can be reached before their owner gets home.
    if (nearest < 45) {
      home.fill(1000);
      for (let i = 0; i < N; i++) {
        const k = owner[i];
        if (!k || k === id) continue;
        const q = players[k - 1];
        if (q.out)
          home[k] = Math.min(
            home[k],
            Math.abs(xs[i] - q.x) + Math.abs(ys[i] - q.y),
          );
      }
      for (let i = 0; i < N; i++) {
        const k = trail[i];
        if (!k || k === id) continue;
        const dx = xs[i] - me.x,
          dy = ys[i] - me.y,
          n = Math.abs(dx) + Math.abs(dy);
        if (n > home[k] || n > 18 || n >= exposure) continue;
        for (let d = 0; d < 4; d++) {
          if (!legal(d)) continue;
          const j = next[4 * start + d];
          if (Math.abs(xs[j] - xs[i]) + Math.abs(ys[j] - ys[i]) >= n) continue;
          if (
            owner[j] !== id &&
            (rivals > 1 ? n > 4 || nearest < 2 * n + 2 : nearest <= n)
          )
            continue;
          const s = 10 - n + (owner[j] === id ? 1 : 0) + danger[i] * 0.03;
          if (s > attackScore) {
            attackScore = s;
            attack = d;
            target = i;
          }
        }
      }
    }
    if (attack >= 0 && (attackScore >= 3 || rivals === 1)) {
      chase = target;
      return attack;
    }

    // For each ray, cache the return length, least enemy clearance and
    // weighted area up to the first friendly cell. Sweep from land outward.
    for (let d = 0; d < 4; d++) {
      const delta = step[d],
        inc = delta > 0 ? 1 : -1;
      let i = inc > 0 ? 0 : N - 1;
      const off = d * N;
      for (let a = 0; a < N; a++, i += inc) {
        const k = off + i,
          j = next[4 * i + (d ^ 2)];
        if (owner[i] === id) {
          depth[k] = 0;
          safe[k] = danger[i];
          value[k] = 0;
        } else if (j < 0 || depth[off + j] < 0) {
          depth[k] = -1;
        } else {
          depth[k] = depth[off + j] + 1;
          safe[k] = Math.min(danger[i], safe[off + j]);
          value[k] = value[off + j] + weight[owner[i]];
        }
      }
    }
    let score = 0,
      launch = -1,
      out = 0,
      width = 0,
      side = 0,
      ret = 0,
      approach = -1;
    const desperate = left < 32 && leader >= me.area;
    for (let h = 0; h < t; h++) {
      const base = queue[h],
        walk = distance[base];
      if (walk > Math.min(42, left - 3)) break;
      for (let d = 0; d < 4; d++) {
        const off = d * N;
        let tip = next[4 * base + d];
        if (tip < 0 || owner[tip] === id || (!walk && !legal(d))) continue;
        let clearance = 1000;
        const reserve = walk ? Math.min(4, walk) : 0;
        for (
          let a = 1;
          tip >= 0 && owner[tip] !== id;
          a++, tip = next[4 * tip + d]
        ) {
          clearance = Math.min(clearance, danger[tip]);
          if (
            (!desperate && a + 1 + reserve >= clearance) ||
            a + 1 + walk > left
          )
            break;
          for (let turn = 1; turn <= 3; turn += 2) {
            const e = (d + turn) & 3;
            let v = value[off + tip],
              limit = clearance;
            for (
              let b = 1, j = next[4 * tip + e];
              j >= 0;
              b++, j = next[4 * j + e]
            ) {
              limit = Math.min(limit, danger[j]);
              if (
                a + b + walk > left ||
                (!desperate && a + b + reserve >= limit)
              )
                break;
              const k = off + j,
                c = depth[k];
              if (c < 0 || c > a) break;
              v += value[k];
              const len = a + b + c,
                margin = Math.min(limit, safe[k]) - len - reserve;
              if (len + walk <= left && (margin > 0 || desperate)) {
                const s =
                  ((v + 0.5) / (len + walk * 2)) *
                  (margin > 0 ? 1 : 0.55 / (1 - margin * 0.12));
                if (s > score) {
                  score = s;
                  launch = d;
                  out = a;
                  side = e;
                  width = b;
                  ret = c;
                  approach = first[base];
                }
              }
              if (!c) break;
            }
          }
        }
      }
    }
    if (launch >= 0) {
      if (approach >= 0) return approach;
      route = [];
      for (let i = 0; i < out; i++) route.push(launch);
      for (let i = 0; i < width; i++) route.push(side);
      for (let i = 0; i < ret; i++) route.push(launch ^ 2);
      length = out;
      span = width;
      extended = 0;
      pos = 1;
      return launch;
    }
    if (guard >= 0) return guard;
    let fallback = me.dir,
      best = -1e9;
    for (let d = 0; d < 4; d++) {
      const j = next[4 * start + d];
      if (j < 0 || d === back || trail[j] === id) continue;
      const s =
        (legal(d) ? 100 : 0) + (owner[j] === id ? 20 : 0) + danger[j] + rng();
      if (s > best) {
        best = s;
        fallback = d;
      }
    }
    return fallback;
  };
}

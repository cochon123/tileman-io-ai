import { W, H, LIMIT } from "../game.js";

const N = W * H,
  delta = [-W, 1, W, -1];
const valid = (i, d) =>
  d === 0
    ? i >= W
    : d === 2
      ? i < N - W
      : d === 1
        ? i % W < W - 1
        : i % W !== 0;
const dist = (a, b) =>
  Math.abs((a % W) - (b % W)) + Math.abs(((a / W) | 0) - ((b / W) | 0));

export default function astra(rng) {
  const queue = new Int32Array(N),
    depth = new Int32Array(N),
    prev = new Int32Array(N);
  const danger = new Uint8Array(N),
    weight = new Float32Array(N),
    prefix = new Float32Array(N);
  const integral = new Float64Array(N),
    blocked = new Uint8Array(N);
  const price = new Float32Array(7);
  let route = [],
    rethink = 0,
    chasing = 0;

  return ({ me: p, players, owner, trail, tick }) => {
    const id = p.id,
      here = p.y * W + p.x,
      back = p.dir ^ 2;
    const foes = players
      .filter((q) => q.alive && q.id !== id)
      .map((q) => ({ ...q, cell: q.y * W + q.x }));
    const leader = Math.max(...foes.map((q) => q.area));
    const left = LIMIT - tick;
    const defend = left < 100 && p.area > leader + left * 6;
    blocked.fill(0);
    for (const q of foes) {
      for (let d = 0; d < 4; d++)
        if (
          d !== (q.dir ^ 2) &&
          valid(q.cell, d) &&
          trail[q.cell + delta[d]] !== q.id
        )
          blocked[q.cell + delta[d]] = 1;
    }
    const legal = (d) =>
      d !== back &&
      valid(here, d) &&
      trail[here + delta[d]] !== id &&
      !blocked[here + delta[d]];
    // Find races to exposed trails. The tying move still wins a cut.
    let attack = -1,
      bestCut = -1,
      victim = 0;
    for (const q of foes) {
      const range = defend || (p.out && chasing !== q.id) ? 1 : 16;
      if (!q.out || dist(here, q.cell) > q.out + range) continue;
      let target = -1,
        reach = 17,
        home = 1000;
      for (let i = 0; i < N; i++) {
        if (trail[i] === q.id) {
          const r = dist(here, i);
          if (r < reach) {
            reach = r;
            target = i;
          }
        }
        if (owner[i] === q.id) home = Math.min(home, dist(q.cell, i));
      }
      if (target < 0 || (reach > home && reach !== 1) || (defend && reach > 1))
        continue;
      for (let d = 0; d < 4; d++) {
        const a = here + delta[d];
        if (!legal(d) || dist(a, target) >= reach) continue;
        if (reach > 1) {
          if (p.out && chasing !== q.id) continue;
          if (
            owner[a] !== id &&
            (dist(a, q.cell) <= 2 * reach - 1 ||
              foes.some(
                (e) => e !== q && dist(target, e.cell) <= 2 * reach + 4,
              ))
          )
            continue;
        }
        const score = 1000 / reach + q.area * 0.01 + (owner[a] === id ? 1 : 0);
        if (score > bestCut) {
          attack = d;
          bestCut = score;
          victim = q.id;
        }
      }
    }
    chasing = victim;
    if (attack >= 0) {
      route = [];
      return attack;
    }

    if (
      route.length &&
      legal(route[0]) &&
      (p.out || (!defend && tick < rethink))
    ) {
      const d = route[0];
      if (p.out || owner[here + delta[d]] === id) return route.shift();
    }
    route = [];
    // Recover from a changed border or a chase by taking a shortest path home.
    if (p.out || owner[here] !== id) {
      depth.fill(-1);
      let end = 1,
        goal = -1;
      queue[0] = here;
      depth[here] = 0;
      for (let k = 0; k < end && goal < 0; k++) {
        const i = queue[k];
        for (let d = 0; d < 4; d++) {
          const j = i + delta[d];
          if (
            !valid(i, d) ||
            depth[j] >= 0 ||
            trail[j] === id ||
            (!k && !legal(d))
          )
            continue;
          prev[j] = d;
          depth[j] = depth[i] + 1;
          queue[end++] = j;
          if (owner[j] === id) {
            goal = j;
            break;
          }
        }
      }
      if (goal >= 0) {
        while (depth[goal] > 1) goal -= delta[prev[goal]];
        return prev[goal];
      }
    } else if (!defend) {
      // Integrate weighted area around each possible loop using row prefixes.
      // Owned tiles have zero weight, so any interior path can close the contour.
      let sum = 0;
      price[0] = 1;
      price[id] = 0;
      for (const q of foes) {
        // In the endgame, tiles taken directly from a rival count twice.
        price[q.id] =
          1.3 +
          0.7 *
            Math.max(0, 1 - left / 220) *
            Math.max(0, 1 - (leader - q.area) / 200);
      }
      for (let i = 0; i < N; i++) {
        const x = i % W,
          y = (i / W) | 0;
        if (!x) sum = 0;
        let r = 150;
        for (let z = 0; z < foes.length; z++) {
          const q = foes[z];
          r = Math.min(r, Math.abs(x - q.x) + Math.abs(y - q.y));
        }
        danger[i] = r;
        // Land on the rim has fewer directions from which it can be stolen.
        const w =
          price[owner[i]] *
          (0.75 + 0.009 * (Math.abs(x - 36) + Math.abs(y - 24)));
        weight[i] = w;
        prefix[i] = sum + w * 0.5;
        sum += w;
      }
      depth.fill(-1);
      let end = 1,
        best = 0,
        start = -1,
        first,
        second,
        third,
        n1,
        n2,
        n3;
      queue[0] = here;
      depth[here] = 0;
      integral[here] = 0;
      for (let k = 0; k < end; k++) {
        const base = queue[k],
          walk = depth[base];
        if (walk > 52) break;
        for (let d = 0; d < 4; d++) {
          const step = delta[d],
            next = base + step;
          if (!valid(base, d) || (!walk && !legal(d))) continue;
          if (owner[next] === id && depth[next] < 0) {
            queue[end++] = next;
            depth[next] = walk + 1;
            prev[next] = d;
            integral[next] =
              integral[base] +
              (d & 1 ? 0 : (d - 1) * (prefix[next] + prefix[base]) * 0.5);
          }
        }
      }
      for (let k = 0; k < end; k++) {
        const base = queue[k],
          walk = depth[base];
        if (walk > 24 || walk + 2 > left) break;
        for (let d = 0; d < 4; d++) {
          const step = delta[d],
            next = base + step;
          if (!valid(base, d) || owner[next] === id || (!walk && !legal(d)))
            continue;
          if (walk && prev[base] === (d ^ 2)) continue;
          // Search straight, L and U paths. Bound each by the earliest
          // possible enemy arrival at any tile of the exposed trail.
          let a = base,
            line = integral[base],
            edge = 0;
          let budget = Math.min(left - walk, 55);
          const delay = Math.min(walk, 5);
          for (let l = 1; l <= budget && valid(a, d); l++) {
            const b = a + step;
            if (!(d & 1)) line += (d - 1) * (prefix[a] + prefix[b]) * 0.5;
            a = b;
            if (owner[a] === id) break;
            budget = Math.min(budget, danger[a] - 1 - delay);
            edge += weight[a] * 0.5;
            if (budget <= l) break;
            for (let turn = -1; turn <= 1; turn += 2) {
              const s = (d + turn + 4) % 4;
              let u = a,
                rim = edge,
                cross = line,
                cap = budget;
              for (let m = 1; l + m <= cap && valid(u, s); m++) {
                const v = u + delta[s];
                if (!(s & 1)) cross += (s - 1) * (prefix[u] + prefix[v]) * 0.5;
                u = v;
                let finish = u,
                  total = cross,
                  border = rim,
                  limit = cap,
                  n = 0;
                if (owner[u] !== id) {
                  cap = Math.min(cap, danger[u] - 1 - delay);
                  rim += weight[u] * 0.5;
                  border = rim;
                  limit = cap;
                  while (l + m + n < limit && valid(finish, d ^ 2)) {
                    const f = finish - step;
                    if (!(d & 1))
                      total -= (d - 1) * (prefix[finish] + prefix[f]) * 0.5;
                    finish = f;
                    n++;
                    if (owner[f] === id) break;
                    limit = Math.min(limit, danger[f] - 1 - delay);
                    border += weight[f] * 0.5;
                  }
                }
                if (
                  owner[finish] === id &&
                  depth[finish] >= 0 &&
                  danger[finish] > l + m + n
                ) {
                  const length = l + m + n;
                  const gain = Math.abs(total - integral[finish]) + border;
                  const value = gain / (length + walk * 0.65 + 1);
                  if (value > best) {
                    best = value;
                    start = base;
                    first = d;
                    second = s;
                    third = d ^ 2;
                    n1 = l;
                    n2 = m;
                    n3 = n;
                  }
                }
                if (owner[u] === id) break;
              }
            }
          }
        }
      }
      if (start >= 0) {
        while (start !== here) {
          route.push(prev[start]);
          start -= delta[prev[start]];
        }
        route.reverse();
        rethink = tick + Math.min(6, route.length);
        for (let i = 0; i < n1; i++) route.push(first);
        for (let i = 0; i < n2; i++) route.push(second);
        for (let i = 0; i < n3; i++) route.push(third);
        return route.shift();
      }
    }
    let choice = p.dir,
      high = -Infinity;
    for (let d = 0; d < 4; d++) {
      if (!legal(d)) continue;
      const a = here + delta[d];
      const value =
        (owner[a] === id ? 100 : 0) +
        Math.min(...foes.map((q) => dist(a, q.cell))) +
        rng();
      if (value > high) {
        choice = d;
        high = value;
      }
    }
    return choice;
  };
}

export default function factory(rng, { W, H, LIMIT, count }) {
  const n = W * H,
    stride = W + 1;
  const next = new Int32Array(4 * n),
    xs = new Int16Array(n),
    ys = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const x = (xs[i] = i % W),
      y = (ys[i] = Math.floor(i / W));
    next[4 * i] = y ? i - W : -1;
    next[4 * i + 1] = x + 1 < W ? i + 1 : -1;
    next[4 * i + 2] = y + 1 < H ? i + W : -1;
    next[4 * i + 3] = x ? i - 1 : -1;
  }
  const queue = new Int32Array(n),
    seen = new Int32Array(n),
    parent = new Int32Array(n);
  const depth = new Int16Array(n),
    first = new Int8Array(n);
  const distances = new Int16Array(n),
    stamps = new Int32Array(n);
  const prefix = new Int32Array((H + 1) * stride);
  let generation = 0,
    route = [],
    routeIndex = 0,
    exposed = [],
    last = -1;
  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      pos = me.y * W + me.x,
      rev = me.dir ^ 2;
    const enemies = players.filter((q) => q.alive && q.id !== id);
    const lead = me.area - Math.max(...enemies.map((q) => q.area));
    const stretch = lead > Math.max(22, me.area * 0.15) ? 1 : 1.75;
    const collision = [];
    for (const q of enemies) {
      const head = q.y * W + q.x;
      for (let d = 0; d < 4; d++) {
        const v = next[4 * head + d];
        if (v >= 0 && d !== (q.dir ^ 2) && trail[v] !== q.id) collision.push(v);
      }
    }
    function danger(i) {
      if (stamps[i] !== tick + 1) {
        let best = W + H;
        for (const q of enemies) {
          const dx = xs[i] - q.x,
            dy = ys[i] - q.y;
          let dist = Math.abs(dx) + Math.abs(dy);
          if (
            (!dx && dy && (dy > 0 ? 2 : 0) === (q.dir ^ 2)) ||
            (!dy && dx && (dx > 0 ? 1 : 3) === (q.dir ^ 2))
          )
            dist += 2;
          if (dist < best) best = dist;
        }
        distances[i] = best;
        stamps[i] = tick + 1;
      }
      return distances[i];
    }
    function legal(d) {
      const v = next[4 * pos + d];
      return d !== rev && v >= 0 && trail[v] !== id;
    }
    function safe(d) {
      return legal(d) && !collision.includes(next[4 * pos + d]);
    }
    if (owner[pos] === id && !me.out) exposed = [];
    else if (trail[pos] === id) exposed.push(pos);
    let fuse = W + H;
    for (const v of exposed)
      if (trail[v] === id) fuse = Math.min(fuse, danger(v));
    const atHome = owner[pos] === id && !me.out;

    // Look for cuts that land before the rival could possibly get home.
    function attack() {
      if (!enemies.some((q) => q.out > 0)) return -1;
      const maxDepth = atHome ? 10 : enemies.length === 1 ? 9 : 4;
      const homeDist = new Int16Array(count + 1);
      function escape(q) {
        if (homeDist[q.id]) return homeDist[q.id];
        for (let r = 0; r <= maxDepth; r++) {
          for (let dx = -r; dx <= r; dx++) {
            const x = q.x + dx,
              dy = r - Math.abs(dx);
            if (x < 0 || x >= W) continue;
            if (
              owner[(q.y + dy) * W + x] === q.id ||
              owner[(q.y - dy) * W + x] === q.id
            )
              return (homeDist[q.id] = r);
          }
        }
        return (homeDist[q.id] = maxDepth + 1);
      }
      let end = 1,
        choice = -1,
        best = -Infinity;
      generation++;
      queue[0] = pos;
      seen[pos] = generation;
      depth[pos] = 0;
      for (let k = 0; k < end; k++) {
        const u = queue[k],
          steps = depth[u] + 1;
        if (steps > maxDepth || (steps >= fuse && steps > 1)) break;
        for (let d = 0; d < 4; d++) {
          const v = next[u * 4 + d];
          if (
            v < 0 ||
            seen[v] === generation ||
            trail[v] === id ||
            (!k && !safe(d))
          )
            continue;
          const dir = k ? first[u] : d;
          const victim = trail[v];
          if (victim && steps <= escape(players[victim - 1])) {
            let margin = 100;
            for (const q of enemies)
              if (q.id !== victim)
                margin = Math.min(
                  margin,
                  Math.abs(q.x - xs[v]) + Math.abs(q.y - ys[v]),
                );
            const value =
              25 - 2 * steps + Math.min(12, margin) + (owner[v] === id ? 5 : 0);
            if (value > best && (steps === 1 || margin > 2 * steps + 3)) {
              choice = dir;
              best = value;
            }
          }
          if (steps < maxDepth && (owner[v] === id || danger(v) > steps + 1)) {
            seen[v] = generation;
            depth[v] = steps;
            first[v] = dir;
            queue[end++] = v;
          }
        }
      }
      return choice;
    }
    const hold =
      lead > 25 &&
      lead > (LIMIT - tick) * Math.max(6, Math.sqrt(me.area) * 0.5) &&
      atHome;
    if (hold) {
      let choice = -1,
        best = -Infinity;
      for (let d = 0; d < 4; d++)
        if (safe(d)) {
          const v = next[4 * pos + d];
          if (owner[v] !== id) continue;
          const s = Math.min(danger(v), 12) + rng();
          if (s > best) {
            best = s;
            choice = d;
          }
        }
      if (choice >= 0) {
        route = [];
        last = -1;
        return choice;
      }
    }
    const cut = attack();
    if (cut >= 0) {
      route = [];
      last = -1;
      return cut;
    }

    let escapeLength = 0;
    function retreat() {
      generation++;
      let end = 1;
      queue[0] = pos;
      seen[pos] = generation;
      depth[pos] = 0;
      for (let k = 0; k < end; k++) {
        const u = queue[k];
        for (let j = 0; j < 4; j++) {
          const d = (me.dir + j) % 4,
            v = next[u * 4 + d];
          if (
            v < 0 ||
            trail[v] === id ||
            seen[v] === generation ||
            (!k && !safe(d))
          )
            continue;
          seen[v] = generation;
          first[v] = k ? first[u] : d;
          depth[v] = depth[u] + 1;
          if (owner[v] === id) {
            escapeLength = depth[v];
            return first[v];
          }
          queue[end++] = v;
        }
      }
      return -1;
    }
    function follow() {
      const d = route[routeIndex++];
      last = next[pos * 4 + d];
      return d;
    }
    if (pos === last && routeIndex < route.length && safe(route[routeIndex])) {
      let u = pos,
        remaining = 0,
        margin = fuse;
      for (let j = routeIndex; j < route.length; j++) {
        u = next[4 * u + route[j]];
        remaining++;
        if (u < 0 || trail[u] === id) {
          margin = -1;
          break;
        }
        if (owner[u] === id) break;
        margin = Math.min(margin, danger(u));
      }
      if (u >= 0 && owner[u] === id) {
        if (margin > remaining) return follow();
        if (margin > remaining / stretch && margin > 4) {
          if (atHome && margin > 5) return follow();
          if (!atHome) {
            const escapeDir = retreat();
            const nextDanger = danger(next[4 * pos + route[routeIndex]]);
            if (
              escapeDir >= 0 &&
              escapeLength + 3 < fuse &&
              nextDanger > escapeLength + 4
            )
              return follow();
          }
        }
      }
    }
    route = [];
    routeIndex = 0;
    last = -1;
    if (!atHome) {
      const d = retreat();
      if (d >= 0) return d;
    } else {
      // Sample outward rectangles from reachable edges, including the trip to the edge.
      generation++;
      const edges = [],
        nearby = [];
      queue[0] = pos;
      seen[pos] = generation;
      depth[pos] = 0;
      let end = 1;
      for (let k = 0; k < end; k++) {
        const u = queue[k];
        for (let d = 0; d < 4; d++) {
          const v = next[4 * u + d];
          if (v < 0 || (!k && !safe(d))) continue;
          if (owner[v] !== id) {
            edges.push(4 * u + d);
            if (depth[u] < 10) nearby.push(4 * u + d);
            continue;
          }
          if (seen[v] === generation || depth[u] >= 42) continue;
          seen[v] = generation;
          depth[v] = depth[u] + 1;
          parent[v] = u;
          first[v] = d;
          queue[end++] = v;
        }
      }
      for (let y = 0; y < H; y++) {
        let row = 0;
        for (let x = 0; x < W; x++) {
          const land = owner[y * W + x];
          row +=
            land === id
              ? 0
              : land
                ? 2 +
                  Math.min(2, players[land - 1].area / Math.max(me.area, 25))
                : 1;
          prefix[(y + 1) * stride + x + 1] = prefix[y * stride + x + 1] + row;
        }
      }
      let best = -Infinity,
        bestEdge = -1,
        bestLoop;
      const tmp = [];
      for (let k = 0; edges.length && k < 1000; k++) {
        const pool = k % 3 || !nearby.length ? edges : nearby;
        const edge = pool[Math.floor(rng() * pool.length)],
          start = edge >> 2,
          d = edge & 3;
        const turn = (d + (rng() < 0.5 ? 1 : 3)) % 4;
        const room = Math.max(3, Math.min(44, danger(start) * 0.95));
        const a = 1 + Math.floor(rng() * rng() * room);
        const b = 1 + Math.floor(rng() * room);
        let u = start,
          margin = W + H,
          minX = xs[u],
          maxX = minX,
          minY = ys[u],
          maxY = minY;
        let closed = false;
        tmp.length = 0;
        for (let leg = 0; leg < 4 && !closed; leg++) {
          const dir = [d, turn, d ^ 2, turn ^ 2][leg];
          const len = leg === 2 && k % 3 === 0 ? a + 6 : leg & 1 ? b : a;
          for (let j = 0; j < len; j++) {
            u = next[u * 4 + dir];
            if (u < 0 || tmp.length + 1 >= margin) break;
            tmp.push(dir);
            minX = Math.min(minX, xs[u]);
            maxX = Math.max(maxX, xs[u]);
            minY = Math.min(minY, ys[u]);
            maxY = Math.max(maxY, ys[u]);
            if (owner[u] === id) {
              closed = true;
              break;
            }
            margin = Math.min(margin, danger(u) * stretch);
          }
          if (u < 0 || (tmp.length + 1 >= margin && !closed)) break;
        }
        if (!closed || tick + depth[start] + tmp.length > LIMIT) continue;
        const x = maxX + 1,
          y = maxY + 1;
        const gain =
          prefix[y * stride + x] -
          prefix[y * stride + minX] -
          prefix[minY * stride + x] +
          prefix[minY * stride + minX];
        const score =
          (gain / (tmp.length + depth[start] + 3)) *
          (0.92 + 0.08 * rng()) *
          Math.min(1, 0.85 + 0.035 * (margin - tmp.length));
        if (depth[start] === 0 && margin / stretch <= Math.min(tmp.length, 5))
          continue;
        if (score > best) {
          best = score;
          bestEdge = start;
          bestLoop = tmp.slice();
        }
      }
      if (bestEdge >= 0) {
        for (let u = bestEdge; u !== pos; u = parent[u]) route.push(first[u]);
        route.reverse();
        route.push(...bestLoop);
        return follow();
      }
    }
    let best = -Infinity,
      choice = me.dir;
    for (let d = 0; d < 4; d++)
      if (legal(d)) {
        const v = next[4 * pos + d],
          score =
            (safe(d) ? 100 : 0) +
            (owner[v] === id ? 30 : 0) +
            Math.min(8, danger(v)) +
            rng();
        if (score > best) {
          best = score;
          choice = d;
        }
      }
    return choice;
  };
}

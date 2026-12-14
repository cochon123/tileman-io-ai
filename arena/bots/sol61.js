export default function factory(rng, { W, H, LIMIT, count }) {
  const N = W * H,
    dx = [0, 1, 0, -1],
    dy = [-1, 0, 1, 0];
  const queue = new Int32Array(N),
    parent = new Int32Array(N);
  const dist = new Int32Array(N),
    arrival = new Int8Array(N);
  const blocked = new Uint8Array(N);
  const integral = new Int32Array((W + 1) * (H + 1));
  let plan = [],
    wasOut = false;
  function legal(p, d, trail) {
    const x = p.x + dx[d],
      y = p.y + dy[d];
    return (
      d !== (p.dir + 2) % 4 &&
      x >= 0 &&
      y >= 0 &&
      x < W &&
      y < H &&
      trail[y * W + x] !== p.id
    );
  }
  function route(end, start) {
    const path = [];
    while (end !== start && end >= 0) {
      path.push(arrival[end]);
      end = parent[end];
    }
    return path.reverse();
  }
  function flood(p, owner, trail, inside) {
    dist.fill(-1);
    const start = p.y * W + p.x;
    queue[0] = start;
    dist[start] = 0;
    parent[start] = -1;
    arrival[start] = p.dir;
    let end = 1;
    for (let j = 0; j < end; j++) {
      const i = queue[j],
        x = i % W,
        y = (i / W) | 0;
      for (let d = 0; d < 4; d++) {
        if (j === 0 && d === (p.dir + 2) % 4) continue;
        const a = x + dx[d],
          b = y + dy[d],
          k = b * W + a;
        if (
          a < 0 ||
          b < 0 ||
          a >= W ||
          b >= H ||
          dist[k] >= 0 ||
          trail[k] === p.id ||
          blocked[k]
        )
          continue;
        if (inside && owner[k] !== p.id) continue;
        dist[k] = dist[i] + 1;
        parent[k] = i;
        arrival[k] = d;
        queue[end++] = k;
        if (!inside && owner[k] === p.id) return k;
      }
    }
    return inside ? end : -1;
  }
  function rectangle(x0, y0, x1, y1) {
    const s = W + 1;
    return (
      integral[(y1 + 1) * s + x1 + 1] -
      integral[y0 * s + x1 + 1] -
      integral[(y1 + 1) * s + x0] +
      integral[y0 * s + x0]
    );
  }
  return ({ me: p, players, owner, trail, tick }) => {
    const enemies = players.filter((q) => q.alive && q.id !== p.id);
    blocked.fill(0);
    for (const q of enemies) {
      blocked[q.y * W + q.x] = 1;
      for (let d = 0; d < 4; d++) {
        const x = q.x + dx[d],
          y = q.y + dy[d];
        if (x >= 0 && y >= 0 && x < W && y < H) blocked[y * W + x] = 1;
      }
    }
    const start = p.y * W + p.x;
    const danger = (x, y) => {
      let nearest = W + H;
      for (const q of enemies)
        nearest = Math.min(nearest, Math.abs(x - q.x) + Math.abs(y - q.y));
      return nearest;
    };
    const safeMove = (d) =>
      legal(p, d, trail) && danger(p.x + dx[d], p.y + dy[d]) > 1;
    // A reachable enemy trail is an immediate elimination, including inside land.
    for (let d = 0; d < 4; d++) {
      if (!safeMove(d)) continue;
      const hit = trail[(p.y + dy[d]) * W + p.x + dx[d]];
      if (hit && hit !== p.id) {
        plan = [];
        return d;
      }
    }
    if (wasOut && !p.out) plan = [];
    wasOut = !!p.out;
    if (p.out) {
      const home = flood(p, owner, trail, false);
      const escape = home < 0 ? [] : route(home, start);
      let threat = W + H;
      for (let i = 0; i < N; i++)
        if (trail[i] === p.id)
          threat = Math.min(threat, danger(i % W, (i / W) | 0));
      if (
        !plan.length ||
        threat <= escape.length + 4 ||
        tick + plan.length >= LIMIT ||
        !safeMove(plan[0])
      )
        plan = escape;
    } else if (plan.length && !safeMove(plan[0])) plan = [];
    if (!p.out && !plan.length) {
      const reached = flood(p, owner, trail, true);
      const stride = W + 1;
      integral.fill(0);
      for (let y = 0; y < H; y++) {
        let sum = 0;
        for (let x = 0; x < W; x++) {
          sum += owner[y * W + x] !== p.id;
          integral[(y + 1) * stride + x + 1] =
            integral[y * stride + x + 1] + sum;
        }
      }
      let best = 0,
        choice = null;
      // Sample reachable anchors evenly; random offset avoids persistent symmetry.
      const step = Math.max(1, Math.ceil(reached / 90));
      const offset = Math.floor(rng() * step);
      for (let j = offset; j < reached; j += step) {
        const anchor = queue[j],
          x = anchor % W,
          y = (anchor / W) | 0,
          approach = dist[anchor];
        if (approach > 22) continue;
        for (let out = 0; out < 4; out++) {
          const nx = x + dx[out],
            ny = y + dy[out];
          if (
            nx < 0 ||
            ny < 0 ||
            nx >= W ||
            ny >= H ||
            owner[ny * W + nx] === p.id ||
            out === (arrival[anchor] + 2) % 4
          )
            continue;
          for (const side of [(out + 1) % 4, (out + 3) % 4]) {
            let base = 0;
            for (let k = 1; k <= 28; k++) {
              const bx = x + dx[side] * k,
                by = y + dy[side] * k;
              if (
                bx < 0 ||
                by < 0 ||
                bx >= W ||
                by >= H ||
                owner[by * W + bx] !== p.id
              )
                break;
              base = k;
            }
            if (base < 1) continue;
            for (const width of [1, 2, 4, 7, 11, 17, 25]) {
              if (width > base) continue;
              for (const depth of [2, 3, 5, 8, 12, 18, 26]) {
                const ex = x + dx[side] * width + dx[out] * depth;
                const ey = y + dy[side] * width + dy[out] * depth;
                if (ex < 0 || ey < 0 || ex >= W || ey >= H) continue;
                const duration = 2 * depth + width,
                  total = approach + duration;
                if (tick + total + 2 >= LIMIT) continue;
                const x0 = Math.min(x, ex),
                  x1 = Math.max(x, ex),
                  y0 = Math.min(y, ey),
                  y1 = Math.max(y, ey);
                let margin = W + H;
                for (const q of enemies) {
                  const distance =
                    Math.max(x0 - q.x, 0, q.x - x1) +
                    Math.max(y0 - q.y, 0, q.y - y1);
                  margin = Math.min(margin, distance - total);
                }
                if (margin < 1) continue;
                const gain = rectangle(x0, y0, x1, y1);
                const score =
                  (gain / (total + 3)) * (1 + Math.min(15, margin) * 0.012) +
                  rng() * 0.035;
                if (score > best) {
                  best = score;
                  choice = { anchor, out, side, width, depth };
                }
              }
            }
          }
        }
      }
      if (choice) {
        const c = choice;
        plan = route(c.anchor, start).concat(
          Array(c.depth).fill(c.out),
          Array(c.width).fill(c.side),
          Array(c.depth).fill((c.out + 2) % 4),
        );
      }
    }
    if (plan.length && safeMove(plan[0])) return plan.shift();
    plan = [];
    let best = -Infinity,
      chosen = p.dir;
    for (let d = 0; d < 4; d++) {
      if (!legal(p, d, trail)) continue;
      const x = p.x + dx[d],
        y = p.y + dy[d],
        i = y * W + x;
      let score =
        (owner[i] === p.id ? 30 : -20) +
        Math.min(15, danger(x, y)) +
        rng() * 0.5;
      if (danger(x, y) <= 1) score -= 1000;
      let exits = 0;
      for (let k = 0; k < 4; k++) {
        const a = x + dx[k],
          b = y + dy[k];
        if (a >= 0 && b >= 0 && a < W && b < H && trail[b * W + a] !== p.id)
          exits++;
      }
      score += exits * 2 + (d === p.dir ? 0.2 : 0);
      if (score > best) {
        best = score;
        chosen = d;
      }
    }
    return chosen;
  };
}

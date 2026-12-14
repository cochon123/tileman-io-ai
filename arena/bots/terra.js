export default function factory(rng, { W, H, LIMIT, count }) {
  const dx = [0, 1, 0, -1],
    dy = [-1, 0, 1, 0];
  let route = [];
  const sizes = [4, 7, 10, 14, 19];

  function homePath(me, owner, trail, players) {
    const n = W * H,
      seen = new Uint8Array(n * 4),
      prev = new Int32Array(n * 4);
    const queue = new Int32Array(n * 4);
    let head = 0,
      tail = 0;
    const start = (me.y * W + me.x) * 4 + me.dir;
    queue[tail++] = start;
    seen[start] = 1;
    prev[start] = -1;
    let found = -1;
    while (head < tail && head < 12000) {
      const s = queue[head++],
        i = s >> 2,
        d = s & 3,
        x = i % W,
        y = (i / W) | 0;
      for (const nd of [d, (d + 1) % 4, (d + 3) % 4]) {
        const nx = x + dx[nd],
          ny = y + dy[nd];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx,
          ns = ni * 4 + nd;
        if (seen[ns] || trail[ni] === me.id) continue;
        if (
          players.some(
            (p) =>
              p.alive &&
              p.id !== me.id &&
              Math.abs(p.x - nx) + Math.abs(p.y - ny) <= 1,
          )
        )
          continue;
        seen[ns] = 1;
        prev[ns] = s;
        if (owner[ni] === me.id) {
          found = ns;
          break;
        }
        queue[tail++] = ns;
      }
      if (found >= 0) break;
    }
    if (found < 0) return [];
    const path = [];
    while (prev[found] !== -1) {
      path.push(found & 3);
      found = prev[found];
    }
    return path.reverse();
  }

  function plan(me, players, owner, trail, tick) {
    let best = -Infinity,
      bestPath = [];
    const opponents = players.filter((p) => p.alive && p.id !== me.id);
    const own = me.id;
    for (const d of [me.dir, (me.dir + 1) % 4, (me.dir + 3) % 4]) {
      for (const side of [1, 3])
        for (const a of sizes)
          for (const b of sizes) {
            let x = me.x,
              y = me.y,
              out = false,
              exposed = 0,
              risk = 0,
              newCells = 0;
            let minx = x,
              maxx = x,
              miny = y,
              maxy = y,
              valid = true,
              closed = false;
            const path = [],
              visited = new Set();
            const dirs = [d, (d + side) % 4, (d + 2) % 4, (d + side + 2) % 4];
            const lengths = [a, b, a, b];
            for (let leg = 0; leg < 4 && valid && !closed; leg++) {
              for (let j = 0; j < lengths[leg]; j++) {
                x += dx[dirs[leg]];
                y += dy[dirs[leg]];
                if (x < 0 || y < 0 || x >= W || y >= H) {
                  valid = false;
                  break;
                }
                const i = y * W + x;
                if (trail[i] === own || visited.has(i)) {
                  valid = false;
                  break;
                }
                path.push(dirs[leg]);
                for (const p of opponents) {
                  const dist = Math.abs(p.x - x) + Math.abs(p.y - y);
                  if (dist <= 1) risk += 20;
                  else if (dist < 18) risk += (18 - dist) * (out ? 1.0 : 0.35);
                }
                if (owner[i] === own) {
                  if (out) {
                    closed = true;
                    break;
                  }
                } else {
                  out = true;
                  exposed++;
                  newCells++;
                  visited.add(i);
                  minx = Math.min(minx, x);
                  maxx = Math.max(maxx, x);
                  miny = Math.min(miny, y);
                  maxy = Math.max(maxy, y);
                }
              }
            }
            if (!valid || !closed || exposed < 2 || path.length > LIMIT - tick)
              continue;
            let gain = 0;
            for (let yy = miny; yy <= maxy; yy++)
              for (let xx = minx; xx <= maxx; xx++)
                if (owner[yy * W + xx] !== own) gain++;
            const score =
              (gain + newCells * 0.5) / (path.length + 8) -
              risk * 0.14 -
              exposed * 0.055 +
              rng() * 0.02;
            if (score > best) {
              best = score;
              bestPath = path;
            }
          }
    }
    return bestPath;
  }

  return ({ me, players, owner, trail, tick }) => {
    const opponents = players.filter((p) => p.alive && p.id !== me.id);
    const atHome = owner[me.y * W + me.x] === me.id;
    if (atHome && !route.length) route = plan(me, players, owner, trail, tick);
    let d = route[0];
    const safe = (dir) => {
      if (dir === undefined || dir === (me.dir + 2) % 4) return false;
      const x = me.x + dx[dir],
        y = me.y + dy[dir];
      return (
        x >= 0 &&
        y >= 0 &&
        x < W &&
        y < H &&
        trail[y * W + x] !== me.id &&
        !opponents.some((p) => Math.abs(p.x - x) + Math.abs(p.y - y) <= 1)
      );
    };
    if (!safe(d)) {
      route = atHome
        ? plan(me, players, owner, trail, tick)
        : homePath(me, owner, trail, players);
      d = route[0];
    }
    if (
      !atHome &&
      opponents.some((p) => Math.abs(p.x - me.x) + Math.abs(p.y - me.y) < 5)
    ) {
      const escape = homePath(me, owner, trail, players);
      if (escape.length && (!route.length || escape.length < route.length)) {
        route = escape;
        d = route[0];
      }
    }
    if (safe(d)) {
      route.shift();
      return d;
    }
    route = [];
    const choices = [me.dir, (me.dir + 1) % 4, (me.dir + 3) % 4];
    return (
      choices.find(safe) ??
      choices.find((dir) => {
        const x = me.x + dx[dir],
          y = me.y + dy[dir];
        return x >= 0 && y >= 0 && x < W && y < H && trail[y * W + x] !== me.id;
      }) ??
      me.dir
    );
  };
}

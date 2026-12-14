export default function factory(rng, { W, H, LIMIT, count }) {
  const N = W * H;
  const dx = [0, 1, 0, -1],
    dy = [-1, 0, 1, 0];
  const next = new Int16Array(N * 4);
  const xs = new Int16Array(N),
    ys = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    const x = i % W,
      y = Math.floor(i / W);
    xs[i] = x;
    ys[i] = y;
    for (let d = 0; d < 4; d++) {
      const a = x + dx[d],
        b = y + dy[d];
      next[4 * i + d] =
        a >= 0 && a < W && b >= 0 && b < H ? i + dx[d] + W * dy[d] : -1;
    }
  }

  const queue = new Uint16Array(N * 4),
    depth = new Int16Array(N * 4);
  const first = new Int8Array(N * 4),
    seen = new Int32Array(N * 4);
  const parent = new Uint16Array(N * 4);
  const exits = new Int32Array(N * 4);
  const stride = W + 1,
    prefix = new Int32Array(stride * (H + 1));
  const enemyX = new Int16Array(count),
    enemyY = new Int16Array(count);
  const enemyFirst = new Int8Array(count);
  const collision = new Uint8Array(N);
  const ownTrail = new Int16Array(N);
  const homeDistance = new Int8Array(count + 1);
  let stamp = 0,
    enemies = 0;
  let route = [],
    cursor = 0,
    startAt = 0;
  let expected = -1;
  const lengths = [2, 3, 5, 7, 10, 14, 19, 25];

  function rect(x1, y1, x2, y2) {
    const a = Math.min(x1, x2),
      b = Math.max(x1, x2) + 1;
    const c = Math.min(y1, y2),
      d = Math.max(y1, y2) + 1;
    return (
      prefix[d * stride + b] -
      prefix[c * stride + b] -
      prefix[d * stride + a] +
      prefix[c * stride + a]
    );
  }

  function distance(i) {
    const x = xs[i],
      y = ys[i];
    let best = W + H;
    for (let j = 0; j < enemies; j++) {
      const a = Math.abs(x - enemyX[j]),
        b = Math.abs(y - enemyY[j]);
      let dist = a + b;
      if (!a && b && dy[enemyFirst[j]] * (y - enemyY[j]) < 0) dist += 2;
      if (!b && a && dx[enemyFirst[j]] * (x - enemyX[j]) < 0) dist += 2;
      if (dist < best) best = dist;
    }
    return best;
  }

  function margin(a, b, c, e, moves, approach) {
    const ax = xs[a],
      ay = ys[a],
      bx = xs[b],
      by = ys[b];
    const cx = xs[c],
      cy = ys[c],
      ex = xs[e],
      ey = ys[e];
    const l1 = Math.min(ax, bx),
      r1 = Math.max(ax, bx);
    const t1 = Math.min(ay, by),
      b1 = Math.max(ay, by);
    const l2 = Math.min(bx, cx),
      r2 = Math.max(bx, cx);
    const t2 = Math.min(by, cy),
      b2 = Math.max(by, cy);
    const l3 = Math.min(cx, ex),
      r3 = Math.max(cx, ex);
    const t3 = Math.min(cy, ey),
      b3 = Math.max(cy, ey);
    let best = W + H;
    for (let j = 0; j < enemies; j++) {
      const x = enemyX[j],
        y = enemyY[j];
      const d1 = Math.max(l1 - x, x - r1, 0) + Math.max(t1 - y, y - b1, 0);
      const d2 = Math.max(l2 - x, x - r2, 0) + Math.max(t2 - y, y - b2, 0);
      const d3 = Math.max(l3 - x, x - r3, 0) + Math.max(t3 - y, y - b3, 0);
      const gap = Math.min(d1, d2, d3) - moves - approach;
      if (gap < best) best = gap;
    }
    return best;
  }

  function escape(pos, dir, id, owner, trail, maxDepth) {
    const initial = pos * 4 + dir;
    let end = 1,
      bestDir = -1,
      bestDepth = maxDepth + 1,
      bestClearance = -1;
    queue[0] = initial;
    depth[initial] = 0;
    seen[initial] = ++stamp;
    for (let head = 0; head < end; head++) {
      const state = queue[head],
        i = state >> 2,
        d = state & 3;
      const t = depth[state] + 1;
      if (t > maxDepth || t > bestDepth) break;
      for (let k = 0; k < 4; k++) {
        if (k === (d ^ 2)) continue;
        const j = next[4 * i + k],
          s = j * 4 + k;
        if (j < 0 || j === pos || trail[j] === id || seen[s] === stamp)
          continue;
        if (t === 1 && collision[j]) continue;
        seen[s] = stamp;
        first[s] = t === 1 ? k : first[state];
        if (owner[j] === id) {
          const clearance = distance(j);
          if (t < bestDepth || clearance > bestClearance) {
            bestDepth = t;
            bestClearance = clearance;
            bestDir = first[s];
          }
          continue;
        }
        if (t >= bestDepth) continue;
        queue[end++] = s;
        depth[s] = t;
      }
    }
    return [bestDir, bestDepth];
  }

  function hunt(pos, dir, id, players, owner, trail, exposed) {
    const range = exposed ? 2 : 5;
    const px = xs[pos],
      py = ys[pos];
    let found = false;
    for (
      let y = Math.max(0, py - range);
      y <= Math.min(H - 1, py + range) && !found;
      y++
    ) {
      const width = range - Math.abs(y - py);
      for (
        let x = Math.max(0, px - width);
        x <= Math.min(W - 1, px + width);
        x++
      ) {
        const target = trail[y * W + x];
        if (target && target !== id) {
          found = true;
          break;
        }
      }
    }
    if (!found) return -1;
    homeDistance.fill(-1);
    const initial = pos * 4 + dir;
    queue[0] = initial;
    seen[initial] = ++stamp;
    depth[initial] = 0;
    let end = 1,
      best = 0,
      chosen = -1;
    for (let head = 0; head < end; head++) {
      const state = queue[head],
        i = state >> 2,
        t = depth[state] + 1;
      if (t > range) break;
      for (let d = 0; d < 4; d++) {
        if (d === ((state & 3) ^ 2)) continue;
        const j = next[4 * i + d],
          s = 4 * j + d;
        if (j < 0 || j === pos || trail[j] === id || seen[s] === stamp)
          continue;
        if (t === 1 && (collision[j] || (owner[j] !== id && distance(j) < 3)))
          continue;
        seen[s] = stamp;
        depth[s] = t;
        first[s] = t === 1 ? d : first[state];
        if (t < range) queue[end++] = s;
        const victim = trail[j];
        if (!victim || t === 1) continue;
        const q = players[victim - 1];
        // The Manhattan distance to home bounds how soon this trail can disappear.
        if (homeDistance[victim] < 0) {
          let closest = range;
          for (
            let y = Math.max(0, q.y - range + 1);
            y <= Math.min(H - 1, q.y + range - 1);
            y++
          ) {
            const vertical = Math.abs(y - q.y),
              width = closest - vertical - 1;
            for (
              let x = Math.max(0, q.x - width);
              x <= Math.min(W - 1, q.x + width);
              x++
            ) {
              if (owner[y * W + x] === victim)
                closest = Math.min(closest, vertical + Math.abs(x - q.x));
            }
          }
          homeDistance[victim] = closest;
        }
        if (homeDistance[victim] < t) continue;
        const dist = Math.abs(xs[j] - q.x) + Math.abs(ys[j] - q.y);
        if (dist <= t && (dist & 1) === (t & 1)) continue;
        const origin = next[4 * pos + first[s]];
        let safe = true;
        for (const other of players) {
          if (!other.alive || other.id === id || other.id === victim) continue;
          if (
            Math.abs(xs[origin] - other.x) + Math.abs(ys[origin] - other.y) <=
            t + 1
          ) {
            safe = false;
            break;
          }
        }
        if (!safe) continue;
        const score = (5 + Math.sqrt(q.area)) / t;
        if (score > best) {
          best = score;
          chosen = first[s];
        }
      }
    }
    return chosen;
  }

  function expansion(pos, dir, id, owner, trail, tick) {
    for (let y = 0; y < H; y++) {
      let sum = 0;
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        sum += owner[i] === id ? 0 : owner[i] === 0 ? 4 : 5;
        prefix[(y + 1) * stride + x + 1] = sum + prefix[y * stride + x + 1];
      }
    }
    let best = 0.065,
      end = 1,
      anchors = 0;
    let selected = null;
    const initial = pos * 4 + dir;
    queue[0] = initial;
    seen[initial] = ++stamp;
    depth[initial] = 0;
    const searchRadius = enemies <= 2 ? 10 : 7;
    const reach = Math.min(20, LIMIT - tick - 3);
    for (let head = 0; head < end; head++) {
      const state = queue[head],
        a = state >> 2,
        facing = state & 3;
      const approach = depth[state];
      if (approach > searchRadius && selected) break;
      for (let d = 0; d < 4; d++) {
        if (d === (facing ^ 2)) continue;
        const j = next[4 * a + d];
        if (j < 0 || (approach === 0 && collision[j])) continue;
        if (owner[j] === id) {
          const s = j * 4 + d;
          if (approach < reach && seen[s] !== stamp) {
            seen[s] = stamp;
            queue[end++] = s;
            depth[s] = approach + 1;
            parent[s] = state;
          }
          continue;
        }
        const exit = 4 * a + d;
        if (
          exits[exit] === stamp ||
          trail[j] === id ||
          (approach <= searchRadius && anchors >= 24)
        )
          continue;
        exits[exit] = stamp;
        anchors++;
        const ax = xs[a],
          ay = ys[a];
        let b = a;
        for (
          let height = 1, h = 0;
          height <= lengths[lengths.length - 1];
          height++
        ) {
          b = next[4 * b + d];
          if (b < 0 || trail[b] === id || owner[b] === id) break;
          if (height !== 1 && height !== lengths[h]) continue;
          if (height !== 1) h++;
          if (height + approach + 2 > LIMIT - tick) break;
          for (let turn = 1; turn <= 3; turn += 2) {
            const side = (d + turn) & 3;
            let c = b;
            for (
              let width = 1, w = 0;
              width <= lengths[lengths.length - 1];
              width++
            ) {
              c = next[4 * c + side];
              if (c < 0 || trail[c] === id) break;
              const lateralHome = owner[c] === id;
              if (!lateralHome && width !== 1 && width !== lengths[w]) continue;
              if (width !== 1 && width === lengths[w]) w++;
              const baseX = ax + dx[side] * width,
                baseY = ay + dy[side] * width;
              let e = c,
                back = 0;
              while (owner[e] !== id && back < height + 3) {
                e = next[4 * e + (d ^ 2)];
                back++;
                if (e < 0 || trail[e] === id) break;
              }
              if (e < 0 || trail[e] === id || owner[e] !== id) continue;
              const moves = height + width + back;
              if (moves + approach > LIMIT - tick) continue;
              const fill = rect(ax, ay, xs[c], ys[c]) / 4;
              const base = rect(ax, ay, baseX, baseY) / 4;
              const bridge = Math.max(0, 1 - base / (width + 1));
              const gain = Math.max(moves - 1, fill * (0.38 + 0.62 * bridge));
              const approachRisk =
                approach - 0.65 * Math.max(0, approach - searchRadius);
              const gap = margin(j, b, c, e, moves, approachRisk);
              const risk = gap >= 1 ? 1 : 1 / (1 + 8 * (1 - gap) ** 2);
              const value = (gain * risk) / (moves + 1.25 * approach + 2);
              if (value > best) {
                best = value;
                selected = [state, d, height, side, width, back, approach];
              }
              if (lateralHome) break;
            }
          }
        }
      }
      if (anchors >= 36 || (anchors >= 24 && selected)) break;
    }
    if (!selected) return null;
    const [state, d, height, side, width, back, approach] = selected;
    const path = [];
    for (let s = state; s !== initial; s = parent[s]) path.push(s & 3);
    path.reverse();
    for (let k = 0; k < height; k++) path.push(d);
    for (let k = 0; k < width; k++) path.push(side);
    for (let k = 0; k < back; k++) path.push(d ^ 2);
    startAt = approach;
    return path;
  }

  return ({ me, players, owner, trail, tick }) => {
    const { id, dir, out } = me;
    const pos = me.y * W + me.x;
    if (out) ownTrail[out - 1] = pos;
    const options = [dir, (dir + 1) & 3, (dir + 3) & 3];
    enemies = 0;
    for (const q of players) {
      if (!q.alive || q.id === id) continue;
      enemyX[enemies] = q.x;
      enemyY[enemies] = q.y;
      enemyFirst[enemies++] = q.dir;
    }
    for (const d of options) {
      const i = next[4 * pos + d];
      if (i < 0) continue;
      collision[i] = 0;
      for (const q of players) {
        if (!q.alive || q.id === id) continue;
        const vx = xs[i] - q.x,
          vy = ys[i] - q.y;
        if (Math.abs(vx) + Math.abs(vy) !== 1) continue;
        if (vx === -dx[q.dir] && vy === -dy[q.dir]) continue;
        collision[i] = 1;
        break;
      }
    }

    function move(d) {
      expected = next[4 * pos + d];
      return d;
    }
    if (expected !== pos || (!out && cursor > startAt)) route = [];
    for (const d of options) {
      const i = next[4 * pos + d];
      if (i >= 0 && !collision[i] && trail[i] && trail[i] !== id) {
        route = [];
        return move(d);
      }
    }
    if (!out || out <= 3) {
      const attack = hunt(pos, dir, id, players, owner, trail, out);
      if (attack >= 0) {
        route = [];
        return move(attack);
      }
    }

    if (cursor < route.length) {
      let i = pos,
        nearest = W + H,
        close = 0;
      for (let k = cursor; k < route.length; k++) {
        i = next[4 * i + route[k]];
        if (i < 0 || trail[i] === id || (k === cursor && collision[i])) break;
        if (k < startAt && owner[i] !== id) break;
        if (k >= startAt) {
          if (owner[i] === id) {
            close = k - cursor + 1;
            break;
          }
          if (out || cursor === startAt)
            nearest = Math.min(nearest, distance(i));
        }
      }
      const launching = !out && cursor === startAt;
      if (close && (!launching || nearest >= close - 3)) {
        if (out) {
          for (let k = 0; k < out; k++) {
            const j = ownTrail[k];
            if (trail[j] === id) nearest = Math.min(nearest, distance(j));
          }
        }
        if (!out || nearest >= close - 1) return move(route[cursor++]);
        const [d, steps] = escape(
          pos,
          dir,
          id,
          owner,
          trail,
          Math.min(close - 1, 14),
        );
        if (d < 0 || steps >= close) return move(route[cursor++]);
        route = [];
        return move(d);
      }
      route = [];
    }

    if (out) {
      const [d] = escape(pos, dir, id, owner, trail, 26);
      if (d >= 0) return move(d);
    } else {
      const path = expansion(pos, dir, id, owner, trail, tick);
      if (path) {
        route = path;
        cursor = 1;
        return move(route[0]);
      }
    }

    let best = -Infinity,
      chosen = dir;
    for (const d of options) {
      const i = next[4 * pos + d];
      if (i < 0 || trail[i] === id) continue;
      const score =
        (owner[i] === id ? 35 : 0) -
        100 * collision[i] +
        distance(i) +
        rng() * 0.2;
      if (score > best) {
        best = score;
        chosen = d;
      }
    }
    return move(chosen);
  };
}

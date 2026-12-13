import { W, H, LIMIT } from "../game.js";

const cells = W * H;
const stride = W + 1;
const dx = [0, 1, 0, -1];
const dy = [-1, 0, 1, 0];
const xs = new Uint8Array(cells);
const ys = new Uint8Array(cells);
const next = new Int16Array(cells * 4).fill(-1);
for (let i = 0; i < cells; i++) {
  const x = (xs[i] = i % W);
  const y = (ys[i] = Math.floor(i / W));
  for (let d = 0; d < 4; d++) {
    const a = x + dx[d],
      b = y + dy[d];
    if (a >= 0 && a < W && b >= 0 && b < H) next[i * 4 + d] = b * W + a;
  }
}

export default function factory(rng) {
  const distance = new Uint8Array(cells);
  const measured = new Uint16Array(cells);
  const visited = new Uint16Array(cells);
  const depth = new Uint8Array(cells);
  const arrival = new Uint8Array(cells);
  const parent = new Int16Array(cells);
  const queue = new Uint16Array(cells);
  const prefix = new Float32Array(stride * (H + 1));
  const activeTrail = [];
  const weights = new Float32Array(7);
  let plan = [],
    hunt = [],
    cursor = 0,
    scan = 0,
    age = 0;
  let owner, trail, me, rivals, id, start, tick, leader;

  function danger(i) {
    if (measured[i] === age) return distance[i];
    let closest = 120;
    for (const q of rivals) {
      const x = xs[i] - q.x,
        y = ys[i] - q.y;
      let t = Math.abs(x) + Math.abs(y);
      if ((x === 0 || y === 0) && x * dx[q.dir] + y * dy[q.dir] < 0) t += 2;
      if (t < closest) closest = t;
    }
    measured[i] = age;
    distance[i] = closest;
    return closest;
  }

  function collision(i) {
    for (const q of rivals) {
      const x = xs[i] - q.x,
        y = ys[i] - q.y;
      if (Math.abs(x) + Math.abs(y) !== 1) continue;
      if (x * dx[q.dir] + y * dy[q.dir] !== -1 && trail[i] !== q.id)
        return true;
    }
    return false;
  }

  function route(i) {
    const result = [];
    while (i !== start) {
      result.push(arrival[i]);
      i = parent[i];
    }
    return result.reverse();
  }

  function buildPrefix() {
    weights[0] = 1;
    weights[id] = 0;
    for (const q of rivals) {
      const share = q.area / Math.max(1, leader);
      weights[q.id] = 1.1 + share ** 3 * (tick > 650 ? 0.95 : 0.43);
    }
    for (let y = 0; y < H; y++) {
      let sum = 0;
      const row = (y + 1) * stride + 1;
      for (let x = 0; x < W; x++) {
        const p = owner[y * W + x];
        sum += weights[p];
        prefix[row + x] = sum + prefix[row + x - stride];
      }
    }
  }

  function rectangle(a, b) {
    const x0 = Math.min(xs[a], xs[b]),
      x1 = Math.max(xs[a], xs[b]) + 1;
    const y0 = Math.min(ys[a], ys[b]) * stride;
    const y1 = (Math.max(ys[a], ys[b]) + 1) * stride;
    return (
      prefix[y1 + x1] - prefix[y1 + x0] - prefix[y0 + x1] + prefix[y0 + x0]
    );
  }

  function expand() {
    buildPrefix();
    visited[start] = ++scan;
    depth[start] = 0;
    arrival[start] = me.dir;
    queue[0] = start;
    let end = 1,
      best = null,
      bestScore = 0,
      explored = 0;
    let escapeScore = -Infinity;
    const urgent = tick > 710 && me.area < leader;
    const pointLimit = 22;
    const limit = Math.min(urgent ? 44 : 40, LIMIT - tick);
    const slack = urgent ? 1 : 0;

    function offer(
      origin,
      d,
      len,
      side,
      width,
      back,
      close,
      corner,
      deadline,
      hook = 0,
    ) {
      const total = depth[origin] + len + width + close + hook;
      if (total > limit || total > deadline + slack) return;
      const boundary = len + width + close - 1;
      const full = rectangle(origin, corner);
      const shape = close ? Math.min(1, close / len) : 0;
      const area = Math.max(boundary, full * (0.7 + 0.3 * shape));
      const margin = deadline - total;
      const center = Math.min(
        xs[corner],
        W - 1 - xs[corner],
        ys[corner],
        H - 1 - ys[corner],
      );
      const pressure =
        margin === -1
          ? 0.49
          : margin === 0
            ? 0.67
            : margin === 1
              ? 0.82
              : margin === 2
                ? 0.92
                : 1;
      const gain = (area + 0.36 * boundary) / (5 + total) ** 0.82;
      const score = gain * pressure + center * 0.014 + rng() * 0.012;
      if (score > bestScore) {
        bestScore = score;
        best = { origin, d, len, side, width, back, close, hook };
      }
    }

    for (let head = 0; head < end; head++) {
      const origin = queue[head],
        walk = depth[origin];
      const reverse = (arrival[origin] + 2) & 3;
      for (let d = 0; d < 4; d++) {
        if (d === reverse) continue;
        const first = next[origin * 4 + d];
        if (first < 0 || trail[first] === id || (!walk && collision(first)))
          continue;
        if (owner[first] === id) {
          if (
            walk >= 14 ||
            visited[first] === scan ||
            danger(first) <= walk + 1
          )
            continue;
          visited[first] = scan;
          parent[first] = origin;
          arrival[first] = d;
          depth[first] = walk + 1;
          queue[end++] = first;
          continue;
        }
        if (explored >= pointLimit) continue;
        const firstDeadline = danger(first) - 1;
        if (firstDeadline + slack < walk + 3) continue;
        explored++;
        let a = origin,
          deadlineA = 120;
        for (let len = 1; len <= 19; len++) {
          a = next[a * 4 + d];
          if (a < 0 || trail[a] === id || owner[a] === id) break;
          deadlineA = Math.min(deadlineA, danger(a) - 1);
          if (walk + len + 1 > Math.min(deadlineA + slack, limit)) break;
          for (const turn of [1, 3]) {
            const side = (d + turn) & 3,
              back = (d + 2) & 3;
            let b = a,
              deadlineB = deadlineA;
            for (let width = 1; width <= 21; width++) {
              b = next[b * 4 + side];
              if (b < 0 || trail[b] === id) break;
              const elapsed = walk + len + width;
              if (elapsed > Math.min(deadlineB + slack, limit)) break;
              if (owner[b] === id) {
                if (danger(b) > elapsed)
                  offer(origin, d, len, side, width, back, 0, b, deadlineB);
                break;
              }
              deadlineB = Math.min(deadlineB, danger(b) - 1);
              if (elapsed + 1 > Math.min(deadlineB + slack, limit)) break;
              let c = b,
                deadlineC = deadlineB;
              for (let close = 1; close <= len + 3; close++) {
                c = next[c * 4 + back];
                if (
                  c < 0 ||
                  trail[c] === id ||
                  elapsed + close > Math.min(deadlineC + slack, limit)
                )
                  break;
                if (owner[c] === id) {
                  if (danger(c) > elapsed + close)
                    offer(
                      origin,
                      d,
                      len,
                      side,
                      width,
                      back,
                      close,
                      b,
                      deadlineC,
                    );
                  break;
                }
                deadlineC = Math.min(deadlineC, danger(c) - 1);
                if (close < len || width < 2) continue;
                let e = c,
                  deadlineE = deadlineC;
                for (let hook = 1; hook < width; hook++) {
                  const time = elapsed + close + hook;
                  if (time > Math.min(deadlineE + slack, limit)) break;
                  e = next[e * 4 + ((side + 2) & 3)];
                  if (e < 0 || trail[e] === id) break;
                  if (owner[e] === id) {
                    if (danger(e) > time)
                      offer(
                        origin,
                        d,
                        len,
                        side,
                        width,
                        back,
                        close,
                        b,
                        deadlineE,
                        hook,
                      );
                    break;
                  }
                  deadlineE = Math.min(deadlineE, danger(e) - 1);
                }
              }
            }
          }
        }
      }
      if (explored >= pointLimit) break;
    }

    if (best) {
      const result = route(best.origin);
      for (let i = 0; i < best.len; i++) result.push(best.d);
      for (let i = 0; i < best.width; i++) result.push(best.side);
      for (let i = 0; i < best.close; i++) result.push(best.back);
      for (let i = 0; i < best.hook; i++) result.push((best.side + 2) & 3);
      return result;
    }
    if (end > 1) {
      let safest = queue[1];
      for (let i = 1; i < end; i++) {
        const cell = queue[i];
        const score = danger(cell) * 0.4 + depth[cell] * 0.3 + rng() * 1.2;
        if (score > escapeScore) {
          escapeScore = score;
          safest = cell;
        }
      }
      return route(safest).slice(0, 3);
    }
    return [];
  }

  function recover() {
    visited[start] = ++scan;
    depth[start] = 0;
    arrival[start] = me.dir;
    queue[0] = start;
    let end = 1,
      best = -1,
      bestScore = -Infinity;
    for (let head = 0; head < end && head < 650; head++) {
      const i = queue[head],
        length = depth[i];
      if (length > 30) break;
      if (best >= 0 && length > depth[best] + 2) break;
      const reverse = (arrival[i] + 2) & 3;
      for (let d = 0; d < 4; d++) {
        if (d === reverse) continue;
        const n = next[i * 4 + d];
        if (
          n < 0 ||
          trail[n] === id ||
          visited[n] === scan ||
          (!length && collision(n))
        )
          continue;
        visited[n] = scan;
        depth[n] = length + 1;
        arrival[n] = d;
        parent[n] = i;
        if (owner[n] === id) {
          const score = -3 * length + Math.min(danger(n), 15);
          if (score > bestScore) {
            bestScore = score;
            best = n;
          }
        } else {
          queue[end++] = n;
        }
      }
    }
    return best >= 0 ? route(best) : [];
  }

  function attack() {
    let preyNearby = false;
    for (const q of rivals)
      if (q.out && dangerFrom(q, start) <= Math.min(15, q.out + 7))
        preyNearby = true;
    let best = -1,
      bestScore = 0;
    for (let d = 0; d < 4; d++) {
      if (d === ((me.dir + 2) & 3)) continue;
      const n = next[start * 4 + d];
      if (n < 0 || !trail[n] || trail[n] === id || collision(n)) continue;
      if (owner[n] === id || strikeExit(n, d, trail[n])) return [d];
    }
    if (!preyNearby || me.out) return [];
    visited[start] = ++scan;
    depth[start] = 0;
    arrival[start] = me.dir;
    queue[0] = start;
    let end = 1;
    for (let head = 0; head < end; head++) {
      const i = queue[head],
        length = depth[i];
      if (length >= 5) break;
      const reverse = (arrival[i] + 2) & 3;
      for (let d = 0; d < 4; d++) {
        if (d === reverse) continue;
        const n = next[i * 4 + d];
        if (
          n < 0 ||
          trail[n] === id ||
          visited[n] === scan ||
          (!length && collision(n))
        )
          continue;
        visited[n] = scan;
        depth[n] = length + 1;
        arrival[n] = d;
        parent[n] = i;
        if (trail[n]) {
          let victim,
            other = 120;
          for (const q of rivals) {
            if (q.id === trail[n]) victim = q;
            else other = Math.min(other, dangerFrom(q, n));
          }
          if (
            victim &&
            dangerFrom(victim, n) > length + 1 &&
            other > length + 2 &&
            (owner[n] === id || strikeExit(n, d, victim.id)) &&
            safeApproach(n, victim, length + 1)
          ) {
            const score =
              8 -
              length +
              Math.min(victim.area / 120, 3) -
              (owner[n] === id ? 0 : 1);
            if (score > bestScore) {
              bestScore = score;
              best = n;
            }
          }
        }
        if (danger(n) > length + 1 && (owner[n] === id || length < 3))
          queue[end++] = n;
      }
    }
    return best >= 0 ? route(best) : [];
  }

  function safeApproach(target, victim, length) {
    let exposed = false;
    for (let at = parent[target]; at !== start; at = parent[at]) {
      if (owner[at] === id) continue;
      exposed = true;
      if (danger(at) <= length + 2) return false;
    }
    if (!exposed) return true;
    for (
      let y = Math.max(0, victim.y - length);
      y <= Math.min(H - 1, victim.y + length);
      y++
    ) {
      const width = length - Math.abs(y - victim.y);
      for (
        let x = Math.max(0, victim.x - width);
        x <= Math.min(W - 1, victim.x + width);
        x++
      ) {
        if (owner[y * W + x] === victim.id) return false;
      }
    }
    return true;
  }

  function strikeExit(cell, dir, target) {
    for (const q of rivals) {
      if (q.id !== target && dangerFrom(q, cell) < 5) return false;
      for (const i of activeTrail) {
        if (dangerFrom(q, i) <= (q.id === target ? 1 : 3)) return false;
      }
    }
    for (let d = 0; d < 4; d++) {
      if (d === ((dir + 2) & 3)) continue;
      const p = next[cell * 4 + d];
      if (p < 0 || trail[p] === id || p === start) continue;
      if (owner[p] === id) return true;
      for (let e = 0; e < 4; e++) {
        if (e === ((d + 2) & 3)) continue;
        const n = next[p * 4 + e];
        if (n >= 0 && trail[n] !== id && owner[n] === id && n !== start)
          return true;
      }
    }
    return false;
  }

  function dangerFrom(q, i) {
    return Math.abs(q.x - xs[i]) + Math.abs(q.y - ys[i]);
  }

  function validPlan() {
    let at = start,
      rolling = me.out > 0,
      deadline = 120;
    for (const cell of activeTrail)
      deadline = Math.min(deadline, danger(cell) - 1);
    for (let j = cursor; j < plan.length; j++) {
      at = next[at * 4 + plan[j]];
      if (at < 0 || trail[at] === id || (j === cursor && collision(at)))
        return false;
      if (owner[at] === id) {
        if (rolling)
          return deadline + 1 >= j - cursor + 1 || (me.out && j === cursor);
      } else {
        rolling = true;
        deadline = Math.min(deadline, danger(at) - 1);
      }
    }
    return !rolling;
  }

  return (observation) => {
    me = observation.me;
    owner = observation.owner;
    trail = observation.trail;
    tick = observation.tick;
    id = me.id;
    start = me.y * W + me.x;
    age++;
    rivals = observation.players.filter((q) => q.alive && q.id !== id);
    leader = 0;
    for (const q of rivals) leader = Math.max(leader, q.area);

    if (!me.out) activeTrail.length = 0;
    else if (trail[start] === id && activeTrail.at(-1) !== start)
      activeTrail.push(start);

    if (hunt.length) {
      const n = next[start * 4 + hunt[0]];
      let target = start;
      for (const d of hunt) target = next[target * 4 + d];
      if (
        n >= 0 &&
        trail[n] !== id &&
        !collision(n) &&
        target >= 0 &&
        trail[target] &&
        trail[target] !== id
      ) {
        return hunt.shift();
      }
      hunt = [];
    }

    const chase = attack();
    if (chase.length) {
      plan = [];
      hunt = chase;
      return hunt.shift();
    }

    if (cursor >= plan.length || !validPlan()) {
      cursor = 0;
      plan = me.out ? recover() : expand();
    }
    if (plan.length) return plan[cursor++];

    let best = me.dir,
      high = -Infinity;
    for (let d = 0; d < 4; d++) {
      if (d === ((me.dir + 2) & 3)) continue;
      const n = next[start * 4 + d];
      if (n < 0 || trail[n] === id) continue;
      const score =
        (owner[n] === id ? 22 : 0) +
        danger(n) -
        (collision(n) ? 90 : 0) +
        rng();
      if (score > high) {
        high = score;
        best = d;
      }
    }
    return best;
  };
}

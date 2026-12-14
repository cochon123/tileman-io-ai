import { W, H, LIMIT } from "../game.js";

const N = W * H,
  delta = [-W, 1, W, -1];
function available(i, d) {
  return d === 0
    ? i >= W
    : d === 1
      ? i % W < W - 1
      : d === 2
        ? i < N - W
        : i % W > 0;
}
function distance(i, j) {
  return (
    Math.abs((i % W) - (j % W)) +
    Math.abs(Math.floor(i / W) - Math.floor(j / W))
  );
}
export default function factory(rng) {
  const queue = new Int16Array(N),
    parent = new Int16Array(N),
    depth = new Int16Array(N);
  const danger = new Uint8Array(N),
    weights = new Int32Array((W + 1) * (H + 1));
  const attackDepth = new Int16Array(N),
    attackQueue = new Int16Array(N);
  let path = [],
    excursion = false,
    myTrail = [],
    landing = -1;
  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      pos = me.y * W + me.x,
      rev = (me.dir + 2) % 4;
    const enemies = players.filter((p) => p.alive && p.id !== id);
    const heads = enemies.map((p) => p.y * W + p.x);
    const lethal = new Set();
    for (let k = 0; k < heads.length; k++) {
      const h = heads[k],
        q = enemies[k];
      for (let d = 0; d < 4; d++)
        if (
          d !== (q.dir + 2) % 4 &&
          available(h, d) &&
          trail[h + delta[d]] !== q.id
        )
          lethal.add(h + delta[d]);
    }
    function enemyDist(i, exclude = 0) {
      let best = 150;
      for (let k = 0; k < heads.length; k++)
        if (enemies[k].id !== exclude)
          best = Math.min(best, distance(heads[k], i));
      return best;
    }
    function valid(d) {
      return (
        d >= 0 &&
        d < 4 &&
        d !== rev &&
        available(pos, d) &&
        trail[pos + delta[d]] !== id
      );
    }
    function safe(d) {
      return valid(d) && !lethal.has(pos + delta[d]);
    }
    function homeMove(d) {
      if (!safe(d)) return false;
      const i = pos + delta[d];
      if (owner[i] !== id || enemyDist(i) < 3) return false;
      for (let k = 0; k < 4; k++)
        if (
          k !== (d ^ 2) &&
          available(i, k) &&
          owner[i + delta[k]] === id &&
          enemyDist(i + delta[k]) >= 3
        )
          return true;
      return false;
    }
    function reconstruct(i) {
      const a = [];
      while (i !== pos) {
        const prev = parent[i];
        a.push(delta.indexOf(i - prev));
        i = prev;
      }
      return a.reverse();
    }
    // Shortest legal route for an exposed player to bank their trail.
    function returnTime(q, limit) {
      const start = q.y * W + q.x;
      attackDepth.fill(-1);
      attackQueue[0] = start;
      attackDepth[start] = 0;
      let end = 1;
      for (let j = 0; j < end; j++) {
        const i = attackQueue[j],
          n = attackDepth[i] + 1;
        if (n > limit) return n;
        for (let d = 0; d < 4; d++) {
          if ((!j && d === (q.dir + 2) % 4) || !available(i, d)) continue;
          const t = i + delta[d];
          if (trail[t] === q.id || attackDepth[t] >= 0) continue;
          if (owner[t] === q.id) return n;
          attackDepth[t] = n;
          attackQueue[end++] = t;
        }
      }
      return 150;
    }
    if (!me.out) {
      if (myTrail.length) path = [];
      myTrail = [];
    } else myTrail.push(pos);
    let budget = 150;
    for (const i of myTrail) budget = Math.min(budget, enemyDist(i));
    // A cut on the same tick as the opponent's return still scores.
    let cut = -1,
      cutScore = -Infinity;
    for (let d = 0; d < 4; d++)
      if (safe(d) && trail[pos + delta[d]]) {
        path = [];
        return d;
      }
    for (const q of enemies) {
      if (!q.out) continue;
      const head = q.y * W + q.x;
      if (distance(pos, head) > q.out + 14) continue;
      let nearest = 99,
        target = -1;
      // Walk the local window only; long speculative pursuits expose the trail.
      const radius = Math.min(12, budget);
      const lo = Math.max(0, me.x - radius),
        hi = Math.min(W - 1, me.x + radius);
      for (
        let y = Math.max(0, me.y - radius);
        y <= Math.min(H - 1, me.y + radius);
        y++
      ) {
        for (let x = lo, i = y * W + lo; x <= hi; x++, i++) {
          if (trail[i] !== q.id) continue;
          const n = Math.abs(x - me.x) + Math.abs(y - me.y);
          if (n < nearest) {
            nearest = n;
            target = i;
          }
        }
      }
      if (
        nearest > radius ||
        target < 0 ||
        enemyDist(target) <= nearest + 1 ||
        nearest > returnTime(q, nearest)
      )
        continue;
      for (let d = 0; d < 4; d++)
        if (safe(d)) {
          const next = pos + delta[d];
          if (distance(target, next) >= nearest) continue;
          if (
            owner[next] !== id &&
            (nearest >= enemyDist(next) || nearest >= budget)
          )
            continue;
          const s =
            10 - nearest + 0.3 * (owner[next] === id) + 0.1 * (me.dir === d);
          if (s > cutScore) {
            cut = d;
            cutScore = s;
          }
        }
    }
    if (cut >= 0) {
      path = [];
      return cut;
    }

    const lead = me.area - Math.max(...enemies.map((p) => p.area));
    const hold = lead > Math.min(650, 8 * (LIMIT - tick) + 10) && !me.out;
    if (hold) {
      let high = -Infinity,
        stay = -1;
      for (let d = 0; d < 4; d++)
        if (homeMove(d)) {
          const i = pos + delta[d];
          let cover = 0;
          for (let k = 0; k < 4; k++) {
            let t = i;
            for (let j = 0; j < 4 && available(t, k); j++) {
              t += delta[k];
              if (owner[t] !== id) break;
              cover++;
            }
          }
          const s = cover + Math.min(24, enemyDist(i)) + rng() * 2;
          if (s > high) {
            high = s;
            stay = d;
          }
        }
      if (stay >= 0) {
        path = [];
        return stay;
      }
    }
    if (path.length && safe(path[0])) {
      if (me.out && excursion && owner[landing] === id && budget > path.length)
        return path.shift();
      if (
        !me.out &&
        (excursion ? owner[pos + delta[path[0]]] !== id : homeMove(path[0]))
      )
        return path.shift();
    }
    path = [];
    // Search connected land for departure points, or open cells for a safe return.
    depth.fill(-1);
    queue[0] = pos;
    depth[pos] = 0;
    let end = 1,
      borders = [];
    for (let j = 0; j < end; j++) {
      const i = queue[j];
      let border = false;
      for (let d = 0; d < 4; d++) {
        if (
          !available(i, d) ||
          (!j &&
            (!safe(d) ||
              (!me.out && owner[i + delta[d]] === id && !homeMove(d))))
        )
          continue;
        const t = i + delta[d];
        if (trail[t] === id || depth[t] >= 0) continue;
        if (!me.out && owner[t] !== id) {
          border = true;
          continue;
        }
        depth[t] = depth[i] + 1;
        parent[t] = i;
        if (me.out && owner[t] === id) {
          path = reconstruct(t);
          excursion = true;
          landing = t;
          return path.shift();
        }
        queue[end++] = t;
      }
      if (border) borders.push(i);
    }
    if (!me.out && borders.length) {
      const rivalWeight = lead < -40 ? 7 : 3;
      const walkingCost = lead < -40 ? 2 : 1.15;
      danger.fill(150);
      for (const h of heads) danger[h] = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0, i = y * W; x < W; x++, i++) {
          if (x && danger[i - 1] + 1 < danger[i]) danger[i] = danger[i - 1] + 1;
          if (y && danger[i - W] + 1 < danger[i]) danger[i] = danger[i - W] + 1;
          const w =
            owner[i] === id
              ? 0
              : (owner[i] ? rivalWeight : 2) +
                Math.round(
                  (1 - Math.abs(x - 35.5) / 50) * (1 - Math.abs(y - 23.5) / 35),
                );
          const p = i + y + W + 2;
          weights[p] =
            weights[p - 1] + weights[p - W - 1] - weights[p - W - 2] + w;
        }
      for (let i = N - 1; i >= 0; i--) {
        if (i % W < W - 1 && danger[i + 1] + 1 < danger[i])
          danger[i] = danger[i + 1] + 1;
        if (i < N - W && danger[i + W] + 1 < danger[i])
          danger[i] = danger[i + W] + 1;
      }
      let score = -Infinity,
        choice;
      const stride = Math.max(1, Math.ceil(borders.length / 38)),
        offset = Math.floor(rng() * stride);
      for (let b = 0; b < borders.length; b++) {
        if (b > 4 && b % stride !== offset) continue;
        const start = borders[b],
          walk = depth[start],
          sx = start % W,
          sy = Math.floor(start / W);
        for (let d = 0; d < 4; d++) {
          if (!available(start, d) || (!walk && !safe(d))) continue;
          const inc = delta[d];
          let tip = start,
            firstSafe = 150;
          for (let a = 1; a <= 17 && available(tip, d); a++) {
            tip += inc;
            if (owner[tip] === id) break;
            firstSafe = Math.min(firstSafe, danger[tip]);
            if (a + 1 >= firstSafe) break;
            for (const side of [(d + 1) % 4, (d + 3) % 4]) {
              let corner = tip,
                safety = firstSafe;
              for (let w = 1; w <= 24 && available(corner, side); w++) {
                corner += delta[side];
                const inLand = owner[corner] === id;
                if (!inLand) safety = Math.min(safety, danger[corner]);
                if (a + w >= safety) break;
                let back = corner,
                  c = 0,
                  clear = safety;
                while (
                  owner[back] !== id &&
                  c <= a + 8 &&
                  a + w + c < clear &&
                  available(back, d ^ 2)
                ) {
                  back -= inc;
                  c++;
                  if (owner[back] !== id) clear = Math.min(clear, danger[back]);
                }
                let last = 0;
                if (owner[back] !== id && a + w + a + 1 < safety) {
                  back = corner;
                  c = 0;
                  clear = safety;
                  while (c < a && available(back, d ^ 2)) {
                    back -= inc;
                    c++;
                    if (owner[back] === id) break;
                    clear = Math.min(clear, danger[back]);
                  }
                  while (
                    c === a &&
                    last < w &&
                    owner[back] !== id &&
                    a + w + c + last < clear
                  ) {
                    back -= delta[side];
                    last++;
                    if (owner[back] !== id)
                      clear = Math.min(clear, danger[back]);
                  }
                }
                const len = a + w + c + last;
                if (
                  owner[back] === id &&
                  len < danger[back] &&
                  len < clear &&
                  len + walk <= LIMIT - tick
                ) {
                  const x = corner % W,
                    y = Math.floor(corner / W);
                  const x0 = Math.min(sx, x),
                    x1 = Math.max(sx, x) + 1;
                  const y0 = Math.min(sy, y) * (W + 1),
                    y1 = (Math.max(sy, y) + 1) * (W + 1);
                  const gain =
                    weights[y1 + x1] -
                    weights[y0 + x1] -
                    weights[y1 + x0] +
                    weights[y0 + x0];
                  const s =
                    ((gain + 0.5 * c) / (len + walk * walkingCost + 2)) *
                    (1 + 0.012 * Math.min(8, clear - len));
                  if (s > score) {
                    score = s;
                    choice = { start, d, a, side, w, c, last, back };
                  }
                }
                if (inLand) break;
              }
            }
          }
        }
      }
      if (choice) {
        const { start, d, a, side, w, c } = choice;
        if (start !== pos) {
          path = reconstruct(start);
          excursion = false;
        } else {
          landing = choice.back;
          path = [
            ...Array(a).fill(d),
            ...Array(w).fill(side),
            ...Array(c).fill(d ^ 2),
            ...Array(choice.last).fill(side ^ 2),
          ];
          excursion = true;
        }
        return path.shift();
      }
    }
    let best = -Infinity,
      move = me.dir;
    for (let d = 0; d < 4; d++)
      if (valid(d)) {
        const i = pos + delta[d];
        const score =
          (safe(d) ? 100 : 0) +
          (owner[i] === id ? 30 : 0) +
          Math.min(15, enemyDist(i)) +
          rng();
        if (score > best) {
          best = score;
          move = d;
        }
      }
    return move;
  };
}

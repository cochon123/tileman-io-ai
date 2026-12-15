export default function factory(rng, { W, H, LIMIT, walls, layout, count }) {
  const N = W * H;
  const offset = [-W, 1, W, -1];
  const xs = new Int16Array(N), ys = new Int16Array(N);
  const adj = new Int16Array(N * 4).fill(-1);
  for (let i = 0; i < N; i++) {
    const x = i % W, y = Math.floor(i / W);
    xs[i] = x;
    ys[i] = y;
    if (y && !walls[i - W]) adj[i * 4] = i - W;
    if (x + 1 < W && !walls[i + 1]) adj[i * 4 + 1] = i + 1;
    if (y + 1 < H && !walls[i + W]) adj[i * 4 + 2] = i + W;
    if (x && !walls[i - 1]) adj[i * 4 + 3] = i - 1;
  }

  const seen = new Int32Array(N * 4), previous = new Uint16Array(N * 4);
  const depth = new Uint8Array(N * 4);
  const queue = new Uint16Array(N * 4);
  const frontier = new Int32Array(N * 4);
  const arrivalSeen = new Int32Array(N), arrival = new Uint8Array(N);
  const enemyQueue = new Int16Array(N);
  const huntSeen = new Int32Array(N), huntDepth = new Uint8Array(N);
  const huntQueue = new Int16Array(N), huntCutoff = new Uint8Array(count + 1);
  const trails = Array.from({ length: count + 1 }, () => new Int16Array(N));
  const lengths = new Uint16Array(count + 1);
  const exposed = new Uint8Array(N * 4);
  const projected = new Int32Array(N);
  const homeRay = new Uint8Array(N * 4);
  const bridgeCells = new Int32Array(N), shorelineSeen = new Int32Array(N), openWater = new Int32Array(N);
  const shoreline = new Int16Array(N);
  const ownTrail = new Int16Array(N);
  const nextEnemy = new Int32Array(N);
  const side = W + 1;
  const prefix = new Int32Array(side * (H + 1));
  const weight = new Uint8Array(count + 1);
  let turn = 0, search = 0, huntSearch = 0, projection = 0;
  let route = [], routeIndex = 0, trailLength = 0, terrainTurn = 0;
  let owner, trail, me, pos, root, id, tick, opponents;
  let lastGrowth = 0, previousArea = 25, slack = 0, lastMargin = 255;
  let bridgeMark = 0;

  function distance(i) {
    if (terrainTurn === turn) return arrival[i];
    if (arrivalSeen[i] === turn) return arrival[i];
    let best = W + H;
    for (const q of opponents) {
      const x = xs[i] - q.x, y = ys[i] - q.y;
      let d = Math.abs(x) + Math.abs(y);
      if (d && ((x === 0 && (y > 0 ? q.dir === 0 : q.dir === 2)) ||
        (y === 0 && (x > 0 ? q.dir === 3 : q.dir === 1)))) d += 2;
      if (d < best) best = d;
    }
    arrivalSeen[i] = turn;
    arrival[i] = best;
    return best;
  }

  function terrainDistances() {
    if (layout === "open" || terrainTurn === turn) return;
    terrainTurn = turn;
    arrival.fill(255);
    let end = 0;
    for (const q of opponents) {
      const i = q.y * W + q.x;
      arrival[i] = 0;
    }
    for (const q of opponents) {
      const base = (q.y * W + q.x) * 4;
      for (let k = 0; k < 4; k++) {
        const p = adj[base + k];
        if (p < 0 || k === (q.dir ^ 2) || arrival[p] <= 1 || trail[p] === q.id) continue;
        arrival[p] = 1;
        enemyQueue[end++] = p;
      }
    }
    for (let j = 0; j < end; j++) {
      const i = enemyQueue[j], d = arrival[i] + 1, base = i * 4;
      for (let k = 0; k < 4; k++) {
        const p = adj[base + k];
        if (p < 0 || arrival[p] !== 255) continue;
        arrival[p] = d;
        enemyQueue[end++] = p;
      }
    }
  }

  function pathTo(state) {
    const path = [];
    while (state !== root) {
      path.push(state & 3);
      state = previous[state];
    }
    return path.reverse();
  }

  function beginSearch() {
    search++;
    seen[root] = search;
    depth[root] = 0;
    queue[0] = root;
  }

  function add(q, i, d, n, end) {
    const s = i * 4 + d;
    if (seen[s] !== search) {
      seen[s] = search;
      previous[s] = q;
      depth[s] = n;
      queue[end++] = s;
    }
    return end;
  }

  function hasExit(i, d) {
    for (let a = 0; a < 4; a++) {
      const j = adj[i * 4 + a];
      if (a !== (d ^ 2) && j >= 0 && trail[j] !== id && j !== pos) return true;
    }
    return false;
  }

  function earliestClose(start, dir, player, max, projectedTrail = 0) {
    huntSearch++;
    huntSeen[start] = huntSearch;
    huntDepth[start] = 0;
    huntQueue[0] = start;
    let end = 1;
    for (let j = 0; j < end; j++) {
      const p = huntQueue[j], n = huntDepth[p] + 1, a = p * 4;
      if (n > max) break;
      for (let d = 0; d < 4; d++) {
        if (j === 0 && d === (dir ^ 2)) continue;
        const i = adj[a + d];
        if (i < 0 || huntSeen[i] === huntSearch || trail[i] === player || (projectedTrail && projected[i] === projectedTrail)) continue;
        if (owner[i] === player) return n;
        if (n === max) continue;
        huntSeen[i] = huntSearch;
        huntDepth[i] = n;
        huntQueue[end++] = i;
      }
    }
    return max + 1;
  }

  function otherArrival(i, victim) {
    let near = 255;
    for (const q of opponents) {
      if (q.id === victim) continue;
      const d = Math.abs(xs[i] - q.x) + Math.abs(ys[i] - q.y);
      near = Math.min(near, d);
    }
    return near;
  }

  function validStrike(s, i, d, n) {
    if (distance(i) <= n || !hasExit(i, d)) return false;
    projection++;
    const victim = trail[i];
    let threat = otherArrival(i, victim);
    for (let j = 0; j < trailLength; j++) threat = Math.min(threat, otherArrival(ownTrail[j], victim));
    while (s !== root) {
      const p = s >> 2;
      if (owner[p] !== id) {
        projected[p] = projection;
        threat = Math.min(threat, otherArrival(p, victim));
      }
      s = previous[s];
    }
    if (threat <= n) return false;
    if (owner[i] === id) return true;
    const limit = Math.min(threat - n + 1, n + 10);
    const escape = earliestClose(i, d, id, limit, projection);
    return escape <= limit;
  }

  function attack() {
    for (let d = 0; d < 4; d++) {
      const i = adj[root - me.dir + d];
      if (d !== (me.dir ^ 2) && i >= 0 && trail[i] && trail[i] !== id &&
          nextEnemy[i] !== turn && hasExit(i, d)) return d;
    }
    const horizon = me.out ? 5 : 11;
    const x = me.x, y = me.y;
    let active = 0, lowerBound = horizon + 1;
    huntCutoff.fill(0);
    for (const q of opponents) {
      if (q.out < 2 || Math.abs(x - q.x) + Math.abs(y - q.y) > horizon + q.out) continue;
      const cells = trails[q.id], len = lengths[q.id];
      let near = horizon + 1;
      for (let j = 0; j < len; j++) {
        const i = cells[j];
        if (trail[i] !== q.id) continue;
        near = Math.min(near, Math.abs(x - xs[i]) + Math.abs(y - ys[i]));
      }
      if (near > horizon) continue;
      const close = earliestClose(q.y * W + q.x, q.dir, q.id, horizon);
      if (near > close) continue;
      huntCutoff[q.id] = close;
      lowerBound = Math.min(lowerBound, near);
      active++;
    }
    if (!active) return -1;
    let safe = 255;
    for (let j = 0; j < trailLength; j++) safe = Math.min(safe, distance(ownTrail[j]));
    if (safe <= lowerBound) return -1;
    beginSearch();
    exposed[root] = safe;
    let end = 1;
    for (let j = 0; j < end; j++) {
      const s = queue[j], p = s >> 2, n = depth[s] + 1;
      if (n > horizon) break;
      for (let d = 0; d < 4; d++) {
        if (d === ((s & 3) ^ 2)) continue;
        const i = adj[p * 4 + d];
        if (i < 0 || trail[i] === id || (n === 1 && nextEnemy[i] === turn)) continue;
        if (huntCutoff[trail[i]] >= n && validStrike(s, i, d, n)) {
          return (j ? pathTo(s)[0] : d);
        }
        if (n < horizon && exposed[s] > n + 1) {
          const s2 = i * 4 + d;
          const risk = owner[i] === id ? exposed[s] : Math.min(exposed[s], distance(i));
          if (risk > n + 1 && seen[s2] !== search) {
            exposed[s2] = risk;
            end = add(s, i, d, n, end);
          }
        }
      }
    }
    return -1;
  }

  function recovery() {
    beginSearch();
    let end = 1, best = -1, score = -10000, finish = 99;
    for (let j = 0; j < end; j++) {
      const s = queue[j], p = s >> 2, n = depth[s] + 1;
      if (n > finish + 2 || n > 32) break;
      for (let d = 0; d < 4; d++) {
        if (d === ((s & 3) ^ 2)) continue;
        const i = adj[p * 4 + d];
        if (i < 0 || trail[i] === id || (n === 1 && nextEnemy[i] === turn)) continue;
        if (owner[i] === id) {
          const value = -n * 4 + Math.min(10, distance(i) - n);
          if (value > score) {
            best = j ? pathTo(s)[0] : d;
            score = value;
          }
          finish = Math.min(finish, n);
        } else if (n <= finish) {
          end = add(s, i, d, n, end);
        }
      }
    }
    return best;
  }

  function rectangle(x0, y0, x1, y1) {
    const a = Math.min(x0, x1), b = Math.max(x0, x1) + 1;
    const c = Math.min(y0, y1), d = Math.max(y0, y1) + 1;
    return prefix[d * side + b] - prefix[d * side + a] - prefix[c * side + b] + prefix[c * side + a];
  }

  function bridgeGain(start, dir, length, minX, maxX, minY, maxY) {
    const step = offset[dir];
    const sideStep = offset[(dir + 1) & 3];
    bridgeMark++;
    let gain = 0, budget = 360;
    for (let j = 1, i = start + step; j < length; j++, i += step) {
      bridgeCells[i] = bridgeMark;
      gain += weight[owner[i]];
    }
    for (let j = 1, i = start + step; j < length; j++, i += step) {
      for (let side = -1; side <= 1; side += 2) {
        const first = i + side * sideStep;
        if (first < 0 || first >= N || Math.abs(xs[first] - xs[i]) + Math.abs(ys[first] - ys[i]) !== 1 || owner[first] === id || shorelineSeen[first] === bridgeMark) continue;
        let end = 1, extra = 0, rim = false;
        shoreline[0] = first;
        shorelineSeen[first] = bridgeMark;
        for (let n = 0; n < end; n++) {
          const p = shoreline[n], x = xs[p], y = ys[p];
          if (--budget <= 0 || x <= minX || x >= maxX || y <= minY || y >= maxY || openWater[p] === bridgeMark) {
            rim = true;
            break;
          }
          if (!walls[p]) extra += weight[owner[p]];
          for (const dif of offset) {
            const k = p + dif;
            if (openWater[k] === bridgeMark) {
              rim = true;
              break;
            }
            if (owner[k] === id || bridgeCells[k] === bridgeMark || shorelineSeen[k] === bridgeMark) continue;
            shorelineSeen[k] = bridgeMark;
            shoreline[end++] = k;
          }
          if (rim) break;
        }
        if (rim) {
          for (let n = 0; n < end; n++) openWater[shoreline[n]] = bridgeMark;
        } else {
          gain += extra;
        }
        if (!budget) return gain;
      }
    }
    return gain;
  }

  function buildRoute() {
    terrainDistances();
    let best = 0.12, bestPath = [];
    weight.fill(2);
    weight[id] = 0;
    const leader = opponents.reduce((area, q) => Math.max(area, q.area), 0);
    for (const q of opponents) weight[q.id] = tick > LIMIT * 0.65 && q.area >= leader * 0.85 ? 4 : 3;
    let minX = W, maxX = -1, minY = H, maxY = -1;
    for (let y = 0, i = 0; y < H; y++) {
      let row = 0;
      const a = y * side + 1, b = a + side;
      for (let x = 0; x < W; x++, i++) {
        if (!walls[i]) row += weight[owner[i]];
        if (owner[i] === id) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
        prefix[b + x] = prefix[a + x] + row;
        for (let d = 0; d < 4; d += 3) {
          const j = adj[i * 4 + d], ray = j < 0 ? 0 : homeRay[j * 4 + d];
          homeRay[i * 4 + d] = j < 0 ? 0 : owner[j] === id ? 1 : ray ? ray + 1 : 0;
        }
      }
    }
    for (let i = N - 1; i >= 0; i--) {
      for (let d = 1; d <= 2; d++) {
        const j = adj[i * 4 + d], ray = j < 0 ? 0 : homeRay[j * 4 + d];
        homeRay[i * 4 + d] = j < 0 ? 0 : owner[j] === id ? 1 : ray ? ray + 1 : 0;
      }
    }
    beginSearch();
    let end = 1;
    function consider(s, p, b, d, sideDir, l, w, k, u, threat, finish, staging) {
      const n = depth[s];
      const closing = Math.abs(k);
      const duration = n + l + w + closing + u;
      if (tick + duration > LIMIT) return;
      const commitment = staging + l + w + closing + u;
      let margin = threat - commitment + slack;
      if (margin < -2) return;
      const bulk = rectangle(xs[p], ys[p], xs[b], ys[b]);
      const gain = Math.max(l + w + closing + u - 1, bulk * 0.5);
      let rate = (gain + 1) / (duration + 4);
      if (margin < 3) rate *= 0.62 + margin * 0.095;
      if (rate <= best || !hasExit(finish, u ? sideDir ^ 2 : k > 0 ? d ^ 2 : k < 0 ? d : sideDir)) return;
      if (u > 1) {
        const sign = [ -W, 1, W, -1 ][sideDir];
        let start = finish + sign * (u - 1);
        for (let j = 1; j < u; j++, start -= sign) margin = Math.min(margin, distance(start) - commitment + slack);
        if (margin < -2) return;
        rate = (gain + 1) / (duration + 4) * (margin < 3 ? 0.62 + margin * 0.095 : 1);
        if (rate <= best) return;
      }
      best = rate;
      bestPath = pathTo(s);
      for (let j = 0; j < l; j++) bestPath.push(d);
      for (let j = 0; j < w; j++) bestPath.push(sideDir);
      for (let j = 0; j < closing; j++) bestPath.push(k > 0 ? d ^ 2 : d);
      for (let j = 0; j < u; j++) bestPath.push(sideDir ^ 2);
    }
    function detour(s, p, c, d, sideDir, l, w, k, threat, staging) {
      if (k === 0 || !walls[c - offset[d]]) return;
      const travel = l + w + k;
      for (let sign = 0; sign < 2; sign++) {
        const a = sign ? sideDir ^ 2 : sideDir;
        let z = c, risk = threat;
        for (let u = 1; u <= (sign ? Math.min(4, w - 1) : 4); u++) {
          z = adj[z * 4 + a];
          if (z < 0) break;
          const returnDir = d ^ 2;
          const r = owner[z] === id ? 0 : homeRay[z * 4 + returnDir];
          if (r || owner[z] === id) {
            const duration = depth[s] + travel + u + r;
            const close = z + offset[returnDir] * r;
            let margin = risk + slack - (staging + travel + u + r);
            const gain = Math.max(travel + u + r - 1, rectangle(xs[p], ys[p], xs[c - offset[returnDir] * k], ys[c - offset[returnDir] * k]) * 0.48);
            if (margin >= 0 && tick + duration <= LIMIT && (gain + 1) / (duration + 4) > best && hasExit(close, r ? returnDir : a)) {
              for (let j = 0, v = z; j < r; j++, v += offset[returnDir]) margin = Math.min(margin, distance(v) + slack - (staging + travel + u + r));
              const rate = (gain + 1) / (duration + 4) * (margin < 3 ? 0.62 + margin * 0.095 : 1);
              if (margin >= 0 && rate > best) {
                best = rate;
                bestPath = pathTo(s);
                for (let j = 0; j < l; j++) bestPath.push(d);
                for (let j = 0; j < w; j++) bestPath.push(sideDir);
                for (let j = 0; j < k; j++) bestPath.push(returnDir);
                for (let j = 0; j < u; j++) bestPath.push(a);
                for (let j = 0; j < r; j++) bestPath.push(returnDir);
              }
            }
            if (!r) break;
          }
          risk = Math.min(risk, distance(z));
        }
      }
    }
    let bridges = 0;
    for (let j = 0; j < end; j++) {
      const s = queue[j], p = s >> 2, n = depth[s];
      const staging = (n * 0.44) | 0;
      for (let d = 0; d < 4; d++) {
        if (d === ((s & 3) ^ 2)) continue;
        const first = adj[p * 4 + d];
        if (first < 0 || trail[first] === id || (n === 0 && nextEnemy[first] === turn)) continue;
        if (owner[first] === id) {
          if (n < 33 && (n < 12 || best < 1.30)) end = add(s, first, d, n + 1, end);
          continue;
        }
        const key = p * 4 + d;
        if (frontier[key] === turn) continue;
        frontier[key] = turn;
        const near = distance(first);
        const maxA = Math.min(32, Math.max(2, near - staging + 2 + slack));
        let a = first, threatA = near;
        for (let l = 1; l <= maxA; l++) {
          if (a < 0 || trail[a] === id) break;
          if (owner[a] === id) {
            const margin = threatA + slack - (staging + l);
            if (l > 1 && margin >= 1 && bridges < 20 && n + l + tick <= LIMIT && hasExit(a, d)) {
              bridges++;
              const rate = (bridgeGain(p, d, l, minX, maxX, minY, maxY) * 0.5 + 1) / (n + l + 4);
              if (rate > best) {
                best = rate;
                bestPath = pathTo(s);
                for (let z = 0; z < l; z++) bestPath.push(d);
              }
            }
            break;
          }
          threatA = Math.min(threatA, distance(a));
          for (let t = 1; t <= 3; t += 2) {
            const turnDir = (d + t) & 3, back = d ^ 2;
            let b = adj[a * 4 + turnDir], threatB = threatA;
            for (let w = 1; w <= 34; w++) {
              if (b < 0 || trail[b] === id) break;
              if (owner[b] !== id) threatB = Math.min(threatB, distance(b));
              if (threatB < staging + l + w - 2 - slack) break;
              const ray = homeRay[b * 4 + d];
              if (ray && ray < 7 && owner[b] !== id && (l + w + ray + 1) / (n + l + w + ray + 4) > best * 0.85) {
                let danger = threatB;
                for (let j = 1; j < ray; j++) danger = Math.min(danger, distance(b + offset[d] * j));
                consider(s, p, b + offset[d] * ray, d, turnDir, l, w, -ray, 0, danger, b + offset[d] * ray, staging);
              }
              let c = b, threat = threatB;
              const last = turnDir ^ 2;
              const sign = offset[last];
              for (let k = 0; c >= 0 && k <= l + 4; k++, c = adj[c * 4 + back]) {
                if (owner[c] === id) {
                  consider(s, p, b, d, turnDir, l, w, k, 0, threat, c, staging);
                  break;
                }
                if (trail[c] === id) break;
                threat = Math.min(threat, distance(c));
                const budget = threat - (staging + l + w + k) + 2 + slack;
                if (budget <= 0) break;
                if (layout !== "open" && best < 2.5 && adj[c * 4 + back] < 0) detour(s, p, c, d, turnDir, l, w, k, threat, staging);
                if (k === 0 || k + 3 < l) continue;
                const u = homeRay[c * 4 + last];
                if (u && u <= budget && (k >= l || u < w)) {
                  consider(s, p, b, d, turnDir, l, w, k, u, threat, c + sign * u, staging);
                }
              }
              if (owner[b] === id) break;
              b = adj[b * 4 + turnDir];
            }
          }
          a = adj[a * 4 + d];
        }
      }
    }
    return bestPath;
  }

  function fallback() {
    let best = -Infinity, move = me.dir;
    for (let d = 0; d < 4; d++) {
      const i = adj[root - me.dir + d];
      if (d === (me.dir ^ 2) || i < 0 || trail[i] === id) continue;
      const value = (nextEnemy[i] === turn ? -90 : 0) + (hasExit(i, d) ? 0 : -70) +
        (owner[i] === id ? 50 : 0) + Math.min(25, distance(i)) + rng() * 2;
      if (value > best) {
        best = value;
        move = d;
      }
    }
    return move;
  }

  return (obs) => {
    turn++;
    ({ me, owner, trail, tick } = obs);
    id = me.id;
    pos = me.y * W + me.x;
    root = pos * 4 + me.dir;
    opponents = [];
    let leader = 0;
    for (const q of obs.players) {
      if (!q.alive || q.id === id) continue;
      opponents.push(q);
      leader = Math.max(leader, q.area);
      const p = q.y * W + q.x;
      if (!q.out) lengths[q.id] = 0;
      else if (trail[p] === q.id) trails[q.id][lengths[q.id]++] = p;
      for (let d = 0; d < 4; d++) {
        const i = adj[p * 4 + d];
        if (d !== (q.dir ^ 2) && i >= 0) nextEnemy[i] = turn;
      }
    }
    if (!me.out) trailLength = 0;
    else if (trail[pos] === id && ownTrail[trailLength - 1] !== pos) ownTrail[trailLength++] = pos;
    if (me.area > previousArea) lastGrowth = tick;
    previousArea = me.area;
    slack = leader >= me.area && (tick > LIMIT * 0.91 || tick - lastGrowth > 42) ? 2 : 0;
    if (!me.out) lastMargin = 255;
    const hit = attack();
    if (hit >= 0) {
      route = [];
      return hit;
    }
    if (routeIndex < route.length) {
      const d = route[routeIndex], i = adj[pos * 4 + d];
      if (i >= 0 && trail[i] !== id && nextEnemy[i] !== turn && d !== (me.dir ^ 2)) {
        const remain = route.length - routeIndex;
        let danger = 255;
        if (owner[i] !== id) {
          danger = distance(i);
          for (let j = 0; j < trailLength; j++) danger = Math.min(danger, distance(ownTrail[j]));
          if (danger <= remain && layout !== "open") {
            terrainDistances();
            danger = distance(i);
            for (let j = 0; j < trailLength; j++) danger = Math.min(danger, distance(ownTrail[j]));
          }
        }
        const margin = danger - remain;
        if (owner[i] === id || margin > -(me.out ? slack : slack + 1) || (slack && margin > lastMargin && margin > -slack - 3)) {
          lastMargin = margin;
          routeIndex++;
          if (me.out && owner[i] === id) route = [];
          return d;
        }
      }
      route = [];
    }
    if (me.out || owner[pos] !== id) {
      const home = recovery();
      if (home >= 0) return home;
    } else {
      route = buildRoute();
      routeIndex = 0;
      if (route.length) return route[routeIndex++];
    }
    return fallback();
  };
}

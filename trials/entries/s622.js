export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H;
  const next = new Int16Array(4 * N).fill(-1);
  const floodNext = new Int16Array(4 * N).fill(-1);
  const xs = new Int16Array(N);
  const ys = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    const x = xs[i] = i % W;
    const y = ys[i] = (i / W) | 0;
    const options = [y ? i - W : -1, x < W - 1 ? i + 1 : -1,
      y < H - 1 ? i + W : -1, x ? i - 1 : -1];
    for (let d = 0; d < 4; d++) {
      const cell = options[d];
      floodNext[4 * i + d] = cell;
      if (cell >= 0 && !walls[cell] && !walls[i]) next[4 * i + d] = cell;
    }
  }

  const age = new Int32Array(N);
  const eta = new Uint8Array(N);
  const headEta = new Uint8Array(N);
  const collision = new Int32Array(N);
  const qx = new Int16Array(count * 3);
  const qy = new Int16Array(count * 3);
  const sameParity = new Uint8Array(count * 3);
  const seen = new Int32Array(N);
  const parent = new Int16Array(N);
  const heading = new Uint8Array(N);
  const depth = new Uint8Array(N);
  const queue = new Int16Array(N);
  const pathEta = new Uint8Array(N);
  const away = new Uint8Array(N);
  const enemyTrails = Array.from({ length: count + 1 }, () => []);
  const returnDue = new Uint8Array(count + 1);
  const otherSeen = new Int32Array(N);
  const otherQueue = new Int16Array(N);
  const otherDepth = new Uint8Array(N);
  const otherHeading = new Uint8Array(N);
  const prefix = new Int32Array((W + 1) * (H + 1));
  const stride = W + 1;
  const floodMark = new Int32Array(N);
  const floodQueue = new Int16Array(N);
  const claimWeight = new Uint8Array(count + 1).fill(4);
  const edge = new Uint8Array(N);
  for (let i = 0; i < N; i++) edge[i] = +(xs[i] === 0 || xs[i] === W - 1 || ys[i] === 0 || ys[i] === H - 1);
  let floodRun = 0;
  let timestamp = 0, search = 0, otherSearch = 0, enemyMoves = 0;
  let owner, trail, id, position, currentDirection, remaining;
  let route = [], routeAt = 0, activeTrail = [];
  let fallback = [];
  let extraTime = 6;
  const huntRange = 8;

  function enemyTime(i) {
    if (age[i] === timestamp) return eta[i];
    const x = xs[i], y = ys[i];
    let nearest = 90, head = 90;
    for (let j = 0; j < enemyMoves; j++) {
      const d = Math.abs(x - qx[j]) + Math.abs(y - qy[j]) + 1;
      if (d < nearest) nearest = d;
      if (sameParity[j] && d < head) head = d;
    }
    age[i] = timestamp;
    eta[i] = nearest;
    headEta[i] = head;
    return nearest;
  }

  function buildPrefix() {
    for (let y = 0; y < H; y++) {
      const row = y * W, up = y * stride, down = up + stride;
      let sum = 0;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        sum += walls[i] || owner[i] === id ? 0 : owner[i] ? 5 : 4;
        prefix[down + x + 1] = prefix[up + x + 1] + sum;
      }
    }
  }

  function rectangle(a, b) {
    const l = Math.min(xs[a], xs[b]), r = Math.max(xs[a], xs[b]) + 1;
    const t = Math.min(ys[a], ys[b]) * stride, u = (Math.max(ys[a], ys[b]) + 1) * stride;
    return (prefix[u + r] - prefix[t + r] - prefix[u + l] + prefix[t + l]) / 4;
  }

  function resetSearch() {
    search++;
    seen[position] = search;
    depth[position] = 0;
    parent[position] = -1;
    heading[position] = currentDirection;
    queue[0] = position;
  }

  function remember(i, from, d, steps) {
    seen[i] = search;
    parent[i] = from;
    heading[i] = d;
    depth[i] = steps;
  }

  function pathTo(i) {
    const path = [];
    while (i !== position) {
      path.push(i);
      i = parent[i];
    }
    return path.reverse();
  }

  function outline(base, normal, h, side, w, back, distance, tailDirection, tail) {
    const path = [];
    let i = base;
    for (let k = 0; k < h; k++) path.push(i = next[4 * i + normal]);
    for (let k = 0; k < w; k++) path.push(i = next[4 * i + side]);
    for (let k = 0; k < distance; k++) path.push(i = next[4 * i + back]);
    for (let k = 0; k < tail; k++) path.push(i = next[4 * i + tailDirection]);
    return path;
  }

  function captureValue(path) {
    floodRun += 4;
    const boundary = floodRun, reached = floodRun + 1, exterior = floodRun + 2;
    let gain = 0;
    for (let j = 0; j < path.length - 1; j++) {
      const i = path[j];
      floodMark[i] = boundary;
      gain += claimWeight[owner[i]];
    }
    for (let j = 0; j < path.length - 1; j++) {
      const i = path[j];
      for (let d = 0; d < 4; d++) {
        const seed = floodNext[4 * i + d];
        if (seed < 0 || owner[seed] === id || floodMark[seed] >= boundary) continue;
        floodQueue[0] = seed;
        floodMark[seed] = reached;
        let end = 1, leaked = false, captured = 0;
        for (let k = 0; k < end; k++) {
          const cell = floodQueue[k];
          if (edge[cell] || end > 510) {
            leaked = true;
            break;
          }
          if (!walls[cell]) captured += claimWeight[owner[cell]];
          for (let nd = 0; nd < 4; nd++) {
            const neighbor = floodNext[4 * cell + nd];
            if (neighbor < 0 || owner[neighbor] === id) continue;
            const state = floodMark[neighbor];
            if (state === exterior) leaked = true;
            if (state >= boundary) continue;
            floodMark[neighbor] = reached;
            floodQueue[end++] = neighbor;
          }
          if (leaked) break;
        }
        if (leaked) {
          for (let k = 0; k < end; k++) floodMark[floodQueue[k]] = exterior;
        } else {
          gain += captured;
        }
      }
    }
    return gain / 4;
  }

  function planExpansion(maxTransit) {
    resetSearch();
    buildPrefix();
    let end = 1;
    const options = [];
    const different = [];
    const maxDepth = Math.min(17, 7 + ((W + H) / 18 | 0));
    for (let j = 0; j < end; j++) {
      const a = queue[j], time = depth[a], turn = (heading[a] + 2) & 3;
      for (let normal = 0; normal < 4; normal++) {
        if (normal === turn) continue;
        const first = next[4 * a + normal];
        if (first < 0 || trail[first] === id || (!time && collision[first] === timestamp)) continue;
        if (owner[first] === id) {
          if (time < maxTransit && seen[first] !== search) {
            remember(first, a, normal, time + 1);
            queue[end++] = first;
          }
          continue;
        }
        const back = (normal + 2) & 3;
        let outward = first, outerEta = enemyTime(first);
        for (let h = 1; h <= maxDepth && outward >= 0; h++) {
          if (owner[outward] === id || trail[outward] === id) break;
          outerEta = Math.min(outerEta, enemyTime(outward));
          if (time + h + 2 >= outerEta + extraTime || time + h + 2 > remaining) break;
          const release = next[4 * outward + normal];
          for (let sign = 1; sign <= 3; sign += 2) {
            const side = (normal + sign) & 3;
            let outerCorner = outward, sideEta = outerEta;
            let floor = a, continuous = true;
            for (let w = 1; w <= 16; w++) {
              outerCorner = next[4 * outerCorner + side];
              if (outerCorner < 0 || trail[outerCorner] === id) break;
              if (floor >= 0) floor = next[4 * floor + side];
              continuous &&= floor >= 0 && owner[floor] === id;
              const travel = time + h + w;
              let landing = outerCorner, distance = 0, cutoff = sideEta;
              let tail = 0, tailDirection = side;
              if (owner[outerCorner] !== id) {
                sideEta = cutoff = Math.min(sideEta, enemyTime(outerCorner));
                if (travel + 1 >= sideEta + extraTime || travel + 1 > remaining) break;
                landing = next[4 * outerCorner + back];
                distance++;
                let pivot = outerCorner;
                while (landing >= 0 && trail[landing] !== id && owner[landing] !== id &&
                    distance <= h + 2 && travel + distance < cutoff + extraTime) {
                  cutoff = Math.min(cutoff, enemyTime(landing));
                  pivot = landing;
                  landing = next[4 * landing + back];
                  distance++;
                }
                if ((landing < 0 || owner[landing] !== id || distance > h + 2) && distance > 1 &&
                    travel + distance + 1 < cutoff + extraTime) {
                  for (let turn = 0; turn < 2 && !tail; turn++) {
                    const d = (side + 2 * turn) & 3;
                    const limit = turn ? Math.min(4, w - 1) : 4;
                    let cell = pivot, eta = cutoff;
                    for (let step = 1; step <= limit; step++) {
                      cell = next[4 * cell + d];
                      if (cell < 0 || trail[cell] === id || travel + distance + step - 1 >= eta + extraTime) break;
                      if (owner[cell] === id) {
                        landing = cell;
                        cutoff = eta;
                        tail = step;
                        tailDirection = d;
                        distance--;
                        break;
                      }
                      eta = Math.min(eta, enemyTime(cell));
                    }
                  }
                }
              }
              const full = travel + distance + tail;
              if (landing >= 0) enemyTime(landing);
              const margin = landing < 0 ? -90 : Math.min(cutoff, headEta[landing]) - full;
              if (landing >= 0 && owner[landing] === id && distance <= h + 2 &&
                  full <= remaining && margin > -extraTime &&
                  (time || enemyTime(first) > 3)) {
                const line = h + w + distance + tail - 1;
                const box = rectangle(a, outerCorner);
                const fill = continuous && !tail;
                const gain = Math.max(line, fill ? box : line + (box - line) * 0.25);
                const room = release < 0 ? 0.15 : 0;
                const cost = 4 + full + time * 0.31;
                const quality = Math.min(margin, 7) * 0.032 + Math.min(0, margin) * 0.035 + room;
                const score = gain / cost + quality + rng() * 0.006;
                const limit = 5;
                if (options.length < limit || score > options[options.length - 1].score) {
                  let index = options.findIndex(p => p.base === a && p.normal === normal && p.side === side);
                  if (index < 0 || score > options[index].score) {
                    if (index >= 0) options.splice(index, 1);
                    const option = { base: a, normal, h, side, w, back, distance, tailDirection, tail, cost, quality, score };
                    index = options.findIndex(p => p.score < score);
                    if (index < 0) index = options.length;
                    options.splice(index, 0, option);
                    if (options.length > limit) options.pop();
                  }
                }
                if (!fill) {
                  const hope = (line * 0.25 + box * 0.90) / cost + quality;
                  const index = (normal + (sign === 1 ? 0 : 4));
                  if (!different[index] || hope > different[index].hope) {
                    different[index] = { base: a, normal, h, side, w, back, distance, tailDirection, tail, cost, quality, score, hope };
                  }
                }
              }
              if (!distance) break;
            }
          }
          outward = release;
        }
      }
    }
    if (!options.length) return [];
    const alternatives = different.filter(Boolean).sort((a, b) => b.hope - a.hope).slice(0, 2);
    let best = -Infinity, selected = [];
    for (const p of options.concat(alternatives)) {
      const path = outline(p.base, p.normal, p.h, p.side, p.w, p.back, p.distance, p.tailDirection, p.tail);
      const score = captureValue(path) / p.cost + p.quality + p.score * 0.05;
      if (score > best) {
        best = score;
        selected = pathTo(p.base).concat(path);
      }
    }
    return selected;
  }

  function emergency(isOutside, trailTime) {
    resetSearch();
    let end = 1, choice = -1, best = -Infinity;
    const limit = isOutside ? 22 : 7;
    for (let j = 0; j < end && j < 560; j++) {
      const i = queue[j], steps = depth[i], turn = (heading[i] + 2) & 3;
      if (steps >= limit) break;
      for (let d = 0; d < 4; d++) {
        if (d === turn) continue;
        const cell = next[4 * i + d];
        if (cell < 0 || trail[cell] === id || seen[cell] === search ||
            (!steps && collision[cell] === timestamp)) continue;
        const travel = steps + 1;
        remember(cell, i, d, travel);
        const time = enemyTime(cell);
        if (trail[cell] && trail[cell] !== id && time > travel) return pathTo(cell);
        if (isOutside && owner[cell] === id) {
          if (travel < trailTime && time > travel) return pathTo(cell);
          const score = 100 - travel * 3 + Math.min(10, time) * 0.25;
          if (score > best) {
            best = score;
            choice = cell;
          }
        } else {
          queue[end++] = cell;
          if (steps < 3 && best < 95) {
            let exits = 0;
            for (let k = 0; k < 4; k++) {
              if (k === ((d + 2) & 3)) continue;
              const onward = next[4 * cell + k];
              exits += onward >= 0 && trail[onward] !== id;
            }
            const score = (owner[cell] === id ? 20 : 0) + Math.min(time, 20) * 1.1 +
              exits * 3 - travel * 3;
            if (score > best) {
              best = score;
              choice = cell;
            }
          }
        }
      }
    }
    if (choice >= 0) return pathTo(choice);
    return [];
  }

  function follow(path, at, outside, trailTime) {
    if (at >= path.length) return false;
    let cutoff = trailTime;
    for (let j = at; j < path.length; j++) {
      const cell = path[j];
      const time = j - at + 1;
      if (trail[cell] === id || (time === 1 && collision[cell] === timestamp)) return false;
      if (owner[cell] === id) {
        if (outside) {
          enemyTime(cell);
          return time < cutoff && time < headEta[cell];
        }
      } else {
        outside = true;
        cutoff = Math.min(cutoff, enemyTime(cell));
      }
    }
    return false;
  }

  function hasReturn(first, firstDirection, trailTime) {
    if (first < 0 || collision[first] === timestamp || trail[first] === id) return false;
    if (owner[first] === id) {
      if (trailTime <= 1) return false;
      fallback = [];
      return true;
    }
    const firstEta = Math.min(trailTime, enemyTime(first));
    if (firstEta < 3) return false;
    search++;
    seen[first] = search;
    if (trail[position] === id) seen[position] = search;
    queue[0] = first;
    depth[first] = 1;
    heading[first] = firstDirection;
    pathEta[first] = firstEta;
    let end = 1;
    const budget = Math.min(remaining, firstEta - 1, 16);
    for (let j = 0; j < end && j < 350; j++) {
      const i = queue[j], travel = depth[i] + 1;
      if (travel > budget) break;
      const reverse = (heading[i] + 2) & 3;
      const routeEta = pathEta[i];
      for (let d = 0; d < 4; d++) {
        const cell = next[4 * i + d];
        if (d === reverse || cell < 0 || trail[cell] === id || seen[cell] === search) continue;
        const time = enemyTime(cell);
        if (owner[cell] === id) {
          if (travel < routeEta && travel < headEta[cell]) {
            const reversal = [cell];
            for (let at = i; at !== first; at = parent[at]) reversal.push(at);
            reversal.push(first);
            fallback = reversal.reverse();
            return true;
          }
          continue;
        }
        const cutoff = Math.min(time, routeEta);
        if (travel + 1 >= cutoff) continue;
        remember(cell, i, d, travel);
        pathEta[cell] = cutoff;
        queue[end++] = cell;
      }
    }
    return false;
  }

  function opponentReturn(p) {
    otherSearch++;
    const start = p.y * W + p.x;
    otherQueue[0] = start;
    otherSeen[start] = otherSearch;
    otherDepth[start] = 0;
    otherHeading[start] = p.dir;
    let end = 1;
    for (let j = 0; j < end; j++) {
      const i = otherQueue[j], travel = otherDepth[i] + 1;
      if (travel > huntRange) break;
      const reverse = (otherHeading[i] + 2) & 3;
      for (let d = 0; d < 4; d++) {
        const cell = next[4 * i + d];
        if (d === reverse || cell < 0 || trail[cell] === p.id || otherSeen[cell] === otherSearch) continue;
        if (owner[cell] === p.id) return travel;
        otherSeen[cell] = otherSearch;
        otherQueue[end++] = cell;
        otherDepth[cell] = travel;
        otherHeading[cell] = d;
      }
    }
    return huntRange + 1;
  }

  function hunt(players, trailTime, outside) {
    if (trailTime < 3) return -1;
    let reachable = false;
    const x = xs[position], y = ys[position];
    const range = Math.min(remaining, huntRange);
    for (const p of players) {
      returnDue[p.id] = 0;
      if (p.id === id || !p.alive || !p.out) continue;
      for (const cell of enemyTrails[p.id]) {
        if (Math.abs(x - xs[cell]) + Math.abs(y - ys[cell]) <= range) {
          reachable = true;
          returnDue[p.id] = 255;
          break;
        }
      }
    }
    if (!reachable) return -1;

    resetSearch();
    pathEta[position] = trailTime;
    away[position] = outside ? 1 : 0;
    let end = 1, best = 0, target = -1;
    for (let j = 0; j < end; j++) {
      const i = queue[j], travel = depth[i] + 1;
      if (travel > range) break;
      const reverse = (heading[i] + 2) & 3;
      for (let d = 0; d < 4; d++) {
        const cell = next[4 * i + d];
        if (d === reverse || cell < 0 || trail[cell] === id || seen[cell] === search ||
            (travel === 1 && collision[cell] === timestamp)) continue;
        const atHome = owner[cell] === id;
        const enemy = trail[cell];
        const time = enemyTime(cell);
        const exposure = pathEta[i];
        const awaySteps = atHome ? 0 : away[i] + 1;
        if (exposure <= travel || (!atHome && headEta[cell] <= travel)) continue;
        if (enemy && returnDue[enemy]) {
          const p = players[enemy - 1];
          if (returnDue[enemy] === 255) returnDue[enemy] = opponentReturn(p);
          const late = travel - returnDue[enemy];
          if (late <= (awaySteps <= 2 ? 2 : 0) && awaySteps <= 5) {
            const slack = exposure - travel;
            const score = (9 + Math.min(6, p.out) * 0.33) / (travel + 3) -
              Math.max(0, late) * 0.48 - awaySteps * 0.10 + Math.min(5, slack) * 0.065;
            if (score > best) {
              best = score;
              remember(cell, i, d, travel);
              target = cell;
            }
          }
          continue;
        }
        if (awaySteps > 4 || (!atHome && time <= travel + 1)) continue;
        remember(cell, i, d, travel);
        pathEta[cell] = atHome ? 90 : Math.min(exposure, time);
        away[cell] = awaySteps;
        queue[end++] = cell;
      }
    }
    if (target < 0) return -1;
    const first = pathTo(target)[0];
    const d = directionTo(first);
    return hasReturn(first, d, trailTime) ? d : -1;
  }

  function directionTo(cell) {
    for (let d = 0; d < 4; d++) if (next[4 * position + d] === cell) return d;
    return currentDirection;
  }

  return (obs) => {
    const { me, players, tick } = obs;
    owner = obs.owner;
    trail = obs.trail;
    id = me.id;
    position = me.y * W + me.x;
    currentDirection = me.dir;
    remaining = LIMIT - tick;
    timestamp++;
    enemyMoves = 0;
    const parity = (me.x + me.y) & 1;
    let rivalArea = 0, pressure = 0;
    for (const p of players) {
      if (p.id === id) continue;
      if (!p.alive || !p.out) enemyTrails[p.id].length = 0;
      if (!p.alive) continue;
      rivalArea = Math.max(rivalArea, p.area);
      const separation = Math.abs(p.x - me.x) + Math.abs(p.y - me.y);
      if (separation < 21 && p.out > 5 && (p.out * p.out > p.area * 0.8 || p.kills >= 2)) pressure++;
      const start = p.y * W + p.x;
      if (p.out) enemyTrails[p.id].push(start);
      const reverse = (p.dir + 2) & 3;
      for (let d = 0; d < 4; d++) {
        const cell = next[4 * start + d];
        if (d === reverse || cell < 0) continue;
        collision[cell] = timestamp;
        if (trail[cell] === p.id) continue;
        qx[enemyMoves] = xs[cell];
        sameParity[enemyMoves] = +(((p.x + p.y) & 1) === parity);
        qy[enemyMoves++] = ys[cell];
      }
    }

    let trailTime = 90;
    if (me.out) {
      activeTrail.push(position);
      for (const cell of activeTrail) {
        if (trail[cell] === id) trailTime = Math.min(trailTime, enemyTime(cell));
      }
    } else {
      activeTrail.length = 0;
    }
    const protectLead = remaining < 100 && me.area > rivalArea * 1.32;
    extraTime = protectLead ? 3 : pressure ? 5 : 9;
    claimWeight[id] = 0;
    for (const p of players) {
      if (p.id !== id) claimWeight[p.id] = 5 + Math.round(2 * p.area / Math.max(1, rivalArea));
    }

    for (let d = 0; d < 4; d++) {
      if (d === ((me.dir + 2) & 3)) continue;
      const i = next[4 * position + d];
      if (i >= 0 && trail[i] && trail[i] !== id && collision[i] !== timestamp) {
        route = [];
        return d;
      }
    }

    const strike = protectLead ? -1 : hunt(players, trailTime, !!me.out);
    if (strike >= 0) {
      route = [];
      return strike;
    }

    if (routeAt < route.length && routeAt && route[routeAt - 1] === position) {
      const cell = route[routeAt];
      const d = directionTo(cell);
      if (follow(route, routeAt, !!me.out, trailTime)) {
        fallback = [];
        routeAt++;
        return d;
      }
      if (hasReturn(cell, d, trailTime)) {
        routeAt++;
        return d;
      }
    }
    if (me.out && fallback[0] === position && follow(fallback, 1, true, trailTime)) {
      route = fallback;
      fallback = [];
      routeAt = 2;
      return directionTo(route[1]);
    }
    fallback = [];
    route = me.out ? emergency(true, trailTime) : planExpansion(5);
    if (!me.out && (!route.length || !hasReturn(route[0], directionTo(route[0]), trailTime))) {
      const relaxed = extraTime;
      extraTime = 0;
      route = planExpansion(9);
      extraTime = relaxed;
      if (!route.length) route = emergency(false, trailTime);
    }
    routeAt = 0;
    if (route.length) return directionTo(route[routeAt++]);
    for (let d = 0; d < 4; d++) {
      const cell = next[4 * position + d];
      if (d !== ((me.dir + 2) & 3) && cell >= 0 && trail[cell] !== id) return d;
    }
    return me.dir;
  };
}

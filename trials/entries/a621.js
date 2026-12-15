export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H;
  const step = [-W, 1, W, -1];
  const adj = Array.from({ length: 4 }, () => new Int16Array(N).fill(-1));
  const x = new Uint8Array(N), y = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    x[i] = i % W; y[i] = Math.floor(i / W);
    if (walls[i]) continue;
    for (let d = 0; d < 4; d++) {
      const j = i + step[d];
      if (j >= 0 && j < N && (d % 2 === 0 || Math.abs(x[i] - (j % W)) === 1) && !walls[j]) adj[d][i] = j;
    }
  }

  const run = Array.from({ length: 4 }, () => new Uint8Array(N));
  const price = new Uint8Array(count+1), access = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    let room = 0;
    for (let yy = Math.max(0,y[i]-7); yy <= Math.min(H-1,y[i]+7); yy+=2)
      for (let xx = Math.max(0,x[i]-7); xx <= Math.min(W-1,x[i]+7); xx+=2)
        if (!walls[yy*W+xx]) room++;
    access[i] = room;
  }
  const mass = new Int32Array(N), treeMass = new Int32Array(N);
  const prefix = new Int32Array((W + 1) * (H + 1));
  const queue = new Int16Array(N);
  const homeDepth = new Int16Array(N), parent = new Int8Array(N);
  const danger = new Int16Array(N);
  const marks = new Int32Array(N), dist = new Int16Array(N), first = new Int8Array(N);
  const routeParent = new Int8Array(N), canClose = new Uint8Array(count + 1);
  let pursuing = 0, attackTarget = 0, catchLimit = 0, speculative = false;
  let strike = null, focus = 0, moveTick = 0, mappedTick = -1;
  let reserve = [], reserveIndex = 0, reserveLand = -1;
  const escapeDist = new Int16Array(N);
  const forecast = new Int16Array(N), barrier = new Int32Array(N);
  const floodSeen = new Int32Array(N), rim = [];
  let floodTag = 0, forecastTick = -100, protectedID = -1, fallbackLanding = -1;
  for (let i = 0; i < N; i++) if (x[i] === 0 || y[i] === 0 || x[i] === W-1 || y[i] === H-1) rim.push(i);
  const histories = Array.from({ length: count + 1 }, () => new Int16Array(N));
  const heads = new Int16Array(count + 1);
  let stamp = 0, plan = [], planIndex = 0, stage = 0, flight = null, review = 0;
  let owner, trail, me, pos, remaining, foes, id;
  const taxi = (a, b) => Math.abs(x[a] - x[b]) + Math.abs(y[a] - y[b]);

  function collision(i) {
    for (const p of foes) {
      const h = heads[p.id];
      if (taxi(h, i) !== 1 || trail[i] === p.id) continue;
      if (adj[(p.dir + 2) & 3][h] !== i) return true;
    }
    return false;
  }

  function dangerMap() {
    if (mappedTick === moveTick) return;
    mappedTick = moveTick;
    danger.fill(30000);
    let end = 0;
    for (const p of foes) {
      const h = heads[p.id];
      for (let d = 0; d < 4; d++) {
        const a = adj[d][h];
        if (a < 0 || d === ((p.dir + 2) & 3) || trail[a] === p.id || danger[a] === 1) continue;
        danger[a] = 1; queue[end++] = a;
      }
    }
    for (let k = 0; k < end; k++) {
      const h = queue[k], t = danger[h] + 1;
      for (let d = 0; d < 4; d++) {
        const a = adj[d][h];
        if (a >= 0 && danger[a] > t) { danger[a] = t; queue[end++] = a; }
      }
    }
  }
  function estimateCaptures() {
    if (moveTick - forecastTick < 3) return;
    forecastTick = moveTick; forecast.fill(30000);
    for (const q of foes) {
      if (q.out < 3) continue;
      const head = heads[q.id];
      if (taxi(head,pos) > 56 && (reserveLand < 0 || taxi(head,reserveLand) > 44)) continue;
      const path = histories[q.id];
      let close = 999;
      for (let m = 0; m < q.out; m += 2) close = Math.min(close,taxi(path[m],pos));
      if (close > Math.min(40, q.out+15)) continue;
      const tag = ++stamp;
      queue[0] = head; marks[head] = tag; dist[head] = 0;
      let end = 1, landing = -1;
      for (let k = 0; k < end && landing < 0; k++) {
        const i = queue[k];
        if (dist[i] >= 34) break;
        for (let m = 0; m < 4; m++) {
          const d = (q.dir + [0,1,3,2][m])&3, j = adj[d][i];
          if (j < 0 || marks[j] === tag || trail[j] === q.id || (k === 0 && m === 3)) continue;
          marks[j] = tag; routeParent[j] = d; dist[j] = dist[i]+1;
          if (owner[j] === q.id) {landing = j; break;}
          queue[end++] = j;
        }
      }
      if (landing < 0) continue;
      const at = moveTick+dist[landing], mark = ++floodTag;
      for (let a = landing; a !== head; a -= step[routeParent[a]]) barrier[a] = mark;
      for (let m = 0; m < q.out; m++) barrier[path[m]] = mark;
      end = 0;
      function push(i) {
        if (floodSeen[i] === mark || barrier[i] === mark || owner[i] === q.id) return;
        floodSeen[i] = mark; queue[end++] = i;
      }
      for (const i of rim) push(i);
      for (let k = 0; k < end; k++) {
        const i = queue[k];
        if (x[i]) push(i-1);
        if (x[i]+1<W) push(i+1);
        if (y[i]) push(i-W);
        if (y[i]+1<H) push(i+W);
      }
      for (let i = 0; i < N; i++) {
        if (owner[i] === id && floodSeen[i] !== mark && at < forecast[i]) forecast[i] = at;
      }
    }
  }

  function prepare() {
    dangerMap(); estimateCaptures();
    const stride = W + 1;
    for (let row = 0, i = 0; row < H; row++) {
      let sum = 0;
      for (let col = 0; col < W; col++, i++) {
        if (!walls[i] && owner[i] !== id) sum += price[owner[i]] + Math.floor(access[i] / 12);
        const j = (row + 1) * stride + col + 1;
        prefix[j] = prefix[j - stride] + sum;
      }
    }
    for (let i = 0, j = 0; i < N; i++, j++) {
      if (i && x[i] === 0) j++;
      mass[i] = prefix[j] + prefix[j + 1] + prefix[j + stride] + prefix[j + stride + 1];
    }
    for (let d = 0; d < 4; d++) {
      const forward = step[d] < 0, inc = forward ? 1 : -1;
      for (let k = 0, i = forward ? 0 : N - 1; k < N; k++, i += inc) {
        const a = adj[d][i];
        run[d][i] = a >= 0 && owner[a] !== id ? 1 + run[d][a] : 0;
      }
    }
  }

  function generate(airborne = false, strict = false) {
    prepare();
    const traversed = airborne ? planIndex - stage : 0;
    const launch = [];
    const base = airborne ? flight.i : pos;
    if (owner[base] !== id) return false;
    homeDepth.fill(-1);
    queue[0] = base; homeDepth[base] = 0; treeMass[base] = 0;
    let end = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k], t = homeDepth[i];
      for (let d = 0; d < 4; d++) {
        const j = adj[d][i];
        if (j < 0 || (!airborne && k === 0 && (d === ((me.dir + 2) & 3) || collision(j)))) continue;
        if (owner[j] === id) {
          if (homeDepth[j] < 0) {
            homeDepth[j] = t + 1; parent[j] = d; queue[end++] = j;
            treeMass[j] = treeMass[i] + (d & 1 ? mass[j] - mass[i] : 0);
          }
        } else if (!airborne && t < 64 && t + 2 <= remaining) {
          const space = Math.min(16, run[d][i]);
          const priority = Math.min(40, danger[j]) * 0.55 + space * 0.48 - t * 0.8 + rng() * 11;
          launch.push({ i, d, t, priority });
        }
      }
    }
    if (airborne) launch.push({i:flight.i, d:flight.d, t: -traversed, priority:0});
    else launch.sort((a, b) => b.priority - a.priority);
    let bestScore = -1, best = null;
    const stride = W + 1;
    for (let k = 0; k < Math.min(56, launch.length); k++) {
      const {i, d, t} = launch[k];
      const f = step[d], d2 = (d + 2) & 3, initial = i + f;
      const riskDelay = t < 0 ? t : Math.min(3, Math.floor(t * 0.28));
      const budget = Math.min(114, remaining - t, strict ? danger[initial] - riskDelay - 1 : Math.floor((danger[initial] - riskDelay - 1) * 1.65) + 4);
      const fixedA = airborne && traversed > flight.a;
      const firstLength = airborne ? Math.min(traversed, flight.a) : 1;
      if (budget < 2) continue;
      // The weighted line integral around a proposed trail and its home connection
      // gives the enclosed value, even when the home coast bends around an obstacle.
      function candidate(e, a, b, c, z, finalD = d2) {
        const duration = a + b + c + z;
        if (duration > budget || duration <= traversed) return;
        const corner = i + a*f, side = corner + b*step[e];
        const last = side + c*step[finalD], land = last - z*step[e];
        if (homeDepth[land] < 0 || owner[land] !== id || forecast[land] <= moveTick+duration+Math.max(0,t)+3) return;
        const startTime = Math.max(0,riskDelay);
        const exposure = strict ? duration+riskDelay : startTime + Math.max(1, Math.floor((duration + Math.min(0,riskDelay)) * 0.60) - 1);
        if (danger[corner] <= exposure || danger[side] <= exposure ||
            danger[last] <= exposure || danger[land] <= exposure) return;
        const arc = (d & 1 ? mass[corner] - mass[i] + mass[last] - mass[side]
                         : mass[side] - mass[corner] + mass[land] - mass[last]);
        const gain = Math.abs(treeMass[i] - treeMass[land] + arc) * 0.25 + (duration - 1) * 9.4;
        const expected = Math.max(1,duration + Math.min(t,0));
        const slack = Math.min(danger[initial],danger[corner],danger[side],danger[last],danger[land]) - expected - startTime;
        const confidence = slack >= 1 ? 1 : Math.max(0.69, 1 + (slack-1)*0.015);
        const score = gain * confidence / (duration + Math.max(t,0) * 0.95 + 7);
        if (score <= bestScore) return;
        let cell = i;
        for (const [dir, len] of [[d,a],[e,b],[finalD,c],[(e+2)&3,z]]) {
          for (let m = 0; m < len; m++) {
            cell += step[dir];
            if (danger[cell] <= exposure || (canClose[owner[cell]] && danger[cell] <= exposure+3)) return;
          }
        }
        bestScore = score; best = {i, d, e, a, b, c, z, finalD};
      }
      const straight = run[d][i], turnLimit = Math.min(44, straight, budget - 1);
      if (!fixedA && straight + 1 <= budget && adj[d][i + straight*f] >= 0)
        candidate((d+1)&3,straight+1,0,0,0);
      for (let a = firstLength, maxA = fixedA ? flight.a : turnLimit; a <= maxA;
           a = a === maxA ? maxA+1 : Math.min(maxA,a+(a < 8 ? 1 : a < 20 ? 2 : 4))) {
        const corner = i + a * f;
        for (let turn = 1; turn <= 3; turn += 2) {
          const e = (d + turn) & 3, g = step[e], e2 = (e + 2) & 3;
          if (fixedA && e !== flight.e) continue;
          const minB = fixedA ? traversed - flight.a : 1;
          const avail = run[e][corner], maxB = Math.min(48, avail + 1, budget - a);
          for (let b = minB; b <= maxB; b = b === maxB ? maxB + 1 : Math.min(maxB, b + (b < 10 ? 1 : b < 22 ? 2 : 4))) {
            const side = corner + b * g;
            if (b > avail) {
              if (adj[e][side - g] >= 0) candidate(e,a,b,0,0);
              break;
            }
            const back = run[d2][side], backEnd = side - back * f;
            if (adj[d2][backEnd] >= 0) candidate(e,a,b,back+1,0);
            const forth = run[d][side], forthEnd = side + forth * f;
            if (adj[d][forthEnd] >= 0) candidate(e,a,b,forth+1,0,d);
            if (back < a || a+a+b >= budget) continue;
            const lastCorner = side-a*f, across = run[e2][lastCorner];
            if (across < b && adj[e2][lastCorner-across*g] >= 0) candidate(e,a,b,a,across+1);
          }
        }
      }
    }
    if (!best && airborne) return false;
    plan = []; planIndex = 0; stage = 0; flight = null;
    if (best) {
      const {i,d,e,a,b,c,z} = best;
      if (!airborne) {
        let h = i;
        while (h !== pos) { plan.push(parent[h]); h -= step[parent[h]]; }
        plan.reverse(); stage = plan.length;
      }
      flight = best;
      for (const [dir, len] of [[d,a],[e,b],[best.finalD,c],[(e+2)&3,z]]) {
        for (let j = 0; j < len; j++) plan.push(dir);
      }
      if (airborne) planIndex = traversed;
      review = traversed + (traversed < 3 ? 3 : 4);
      return true;
    }
    return false;
  }

  // Shortest legal route from the head. A shortest simple path cannot fold onto its own new trail.
  function search(goal, limit) {
    const tag = ++stamp;
    queue[0] = pos; marks[pos] = tag; dist[pos] = 0;
    let end = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k];
      if (dist[i] >= limit) continue;
      for (let offset = 0; offset < 4; offset++) {
        const d = (me.dir + offset) & 3, a = adj[d][i];
        if (a < 0 || marks[a] === tag || trail[a] === id ||
          (k === 0 && (offset === 2 || collision(a)))) continue;
        marks[a] = tag; dist[a] = dist[i] + 1; first[a] = k === 0 ? d : first[i];
        routeParent[a] = d;
        if (goal(a, dist[a])) { strike = a; return first[a]; }
        queue[end++] = a;
      }
    }
    return -1;
  }

  function hunt() {
    let target = -1, best = 0, maxRange = 0;
    attackTarget = 0; speculative = false;
    for (const p of foes) {
      if (!p.out) continue;
      let nearest = 999;
      const path = histories[p.id];
      for (let j = 0; j < p.out; j++) {
        const a = path[j], dt = taxi(pos, a);
        if (dt < nearest && trail[a] === p.id) { nearest = dt; }
      }
      if (nearest > 32 || nearest === 0) continue;
      const head = heads[p.id];
      // Distance to the earliest legal return. Expand only as far as the contemplated attack.
      const tag = ++stamp;
      queue[0] = head; marks[head] = tag; dist[head] = 0;
      let end = 1, home = 99;
      for (let k = 0; k < end && home === 99; k++) {
        const i = queue[k], t = dist[i];
        if (t >= nearest + 2) break;
        for (let d = 0; d < 4; d++) {
          const a = adj[d][i];
          if (a < 0 || marks[a] === tag || trail[a] === p.id || (k === 0 && d === ((p.dir + 2) & 3))) continue;
          if (owner[a] === p.id) { home = t + 1; break; }
          marks[a] = tag; dist[a] = t + 1; queue[end++] = a;
        }
      }
      const pressure = Math.min(8, 2 + Math.floor(p.out/5) + (pursuing === p.id ? 2 : 0));
      if (nearest > home+pressure || (nearest > home && nearest > 13)) continue;

      const gain = (nearest <= home ? 90 : 30) / (nearest+1) + Math.min(8,home-nearest)*0.6 +
        (pursuing === p.id ? 3 : 0) + (p.id === focus ? 1 : 0);
      if (gain > best) { best = gain; target = p.id; maxRange = Math.min(nearest+3,home+pressure); catchLimit = home; }
    }
    if (target < 0) return -1;
    const shot = search(a => trail[a] === target, maxRange);
    if (shot < 0) return -1;
    const path = [];
    for (let a = strike; a !== pos; a -= step[routeParent[a]]) path.push(a);
    const length = path.length;
    if (me.out && target !== pursuing && length > 1 && (foes.length > 1 || length>4)) return -1;
    speculative = length > catchLimit;
    if (speculative && owner[adj[shot][pos]] !== id &&
        (length > 8 || length > catchLimit+4 || (me.out && target !== pursuing))) return -1;
    if (speculative && owner[adj[shot][pos]] === id && flight && planIndex >= stage && length > 6) return -1;
    // A cut only pays off if our path stays intact long enough to deliver it.
    for (const q of foes) {
      const head = heads[q.id];
      let near = 999;
      for (let m = 0; m < me.out; m++) near = Math.min(near, taxi(histories[id][m], head));
      for (let m = 0; m < path.length; m++) {
        const cell = path[m];
        if (owner[cell] !== id && (q.id !== target || m !== 0)) near = Math.min(near, taxi(cell, head));
      }
      if (q.id === target) {
        if (near <= length) return -1;
      } else if (near <= length + (me.out ? Math.min(9,me.out) : length) + 2) return -1;
    }
    attackTarget = target;
    return shot;
  }

  // For each step of a speculative loop, keep a certified return path. The enemy
  // distance field bounds arrival at both old trail cells and future trail cells.
  function insured(dir) {
    const next = adj[dir][pos];
    if (next < 0) return false;
    estimateCaptures();
    if (owner[next] === id) {
      if (forecast[next] <= moveTick+2) return false;
      let exits = 0;
      for (let e = 0; e < 4; e++) if (e !== ((dir+2)&3) && owner[adj[e][next]] === id) exits++;
      if (!exits && foes.some(q => taxi(heads[q.id],next) <= 6)) return false;
      reserve = []; reserveIndex = 0; reserveLand = -1; return true;
    }
    if (reserve[reserveIndex] === dir && owner[reserveLand] === id && forecast[reserveLand] > moveTick+reserve.length-reserveIndex+2) {
      reserveIndex++; return true;
    }
    dangerMap();
    let bound = remaining+1;
    for (let j = 0; j < me.out; j++) bound = Math.min(bound, danger[histories[id][j]]);
    bound = Math.min(bound, danger[next]);
    if (bound <= 2) return false;
    let cell = pos, minimum = bound;
    const start = planIndex;
    if (plan[start] === dir) {
      for (let m = start; m < plan.length; m++) {
        cell = adj[plan[m]][cell];
        if (cell < 0 || trail[cell] === id) break;
        minimum = Math.min(minimum,danger[cell]);
        if (minimum <= m-start+1) break;
        if (owner[cell] === id) {
          if (forecast[cell] <= moveTick+m-start+4) break;
          reserve = plan; reserveIndex = start+1; reserveLand = cell;
          return true;
        }
      }
    }
    // Search for the shortest return consistent with the proposed first step.
    const tag = ++stamp;
    queue[0] = next; marks[pos] = tag; marks[next] = tag; dist[next] = 1; escapeDist[next] = bound;
    let end = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k], t = dist[i]+1;
      if (t >= bound || t >= escapeDist[i]) continue;
      for (let d = 0; d < 4; d++) {
        const j = adj[d][i];
        if (j < 0 || (marks[j] === tag && dist[j] !== t) || j === pos || trail[j] === id || danger[j] <= t) continue;
        const cap = Math.min(escapeDist[i],danger[j]);
        if (marks[j] === tag && cap <= escapeDist[j]) continue;
        if (marks[j] !== tag) queue[end++] = j;
        marks[j] = tag; dist[j] = t; escapeDist[j] = cap; routeParent[j] = d;
        if (owner[j] !== id || forecast[j] <= moveTick+t+3) continue;
        reserve = []; reserveLand = j;
        for (let a = j; a !== next; a -= step[routeParent[a]]) reserve.push(routeParent[a]);
        reserve.reverse(); reserveIndex = 0; return true;
      }
    }
    return false;
  }

  return obs => {
    ({ me, owner, trail } = obs);
    id = me.id; pos = me.y * W + me.x; remaining = LIMIT - obs.tick;
    moveTick = obs.tick; focus = 0; let leaderArea = -1;
    foes = []; canClose.fill(0);
    for (const p of obs.players) {
      if (!p.alive) continue;
      const h = p.y * W + p.x; heads[p.id] = h;
      if (p.out) histories[p.id][p.out - 1] = h;
      if (p.id !== id) {
        foes.push(p);
        if (p.area > leaderArea) { leaderArea = p.area; focus = p.id; }
        if (p.out) {
          for (let d = 0; d < 4; d++) {
            if (d !== ((p.dir+2)&3) && owner[adj[d][h]] === p.id) canClose[p.id] = 1;
          }
        }
      }
    }
    price[0] = 15;
    for (const q of foes) price[q.id] = foes.length === 1 ? 34 :
      Math.round(13 + 13 * Math.pow(q.area / Math.max(leaderArea,1),3) / Math.min(3,foes.length*0.45));
    let attack = hunt();
    if (!me.out) { reserve = []; reserveIndex = 0; reserveLand = -1; }
    estimateCaptures();
    if (attack >= 0 && speculative && !insured(attack)) attack = -1;
    if (attack < 0) pursuing = 0;
    if (forecast[pos] <= moveTick + 8 && attack < 0) {
      const shelter = search((a,t) => owner[a] === id && forecast[a] > moveTick + t + 12, 36);
      if (shelter >= 0) { plan = []; flight = null; reserve = []; return shelter; }
    }
    if (attack >= 0) {
      pursuing = attackTarget;
      if (!speculative) reserve = [];
      if (plan[planIndex] === attack) planIndex++;
      else { plan = []; flight = null; }
      return attack;
    }
    if (flight && planIndex < plan.length) {
      const flown = planIndex - stage;
      if ((stage > 0 && flown === 0) || (flown > 0 && !me.out) ||
          (flown < 0 && owner[adj[plan[planIndex]][pos]] !== id)) {
        if (flown !== 0) { plan = []; flight = null; }
      } else if (flown > 0 && me.out === flown && flown <= flight.a + flight.b &&
                 (flown >= review || flown === flight.a || flown === flight.a + flight.b)) {
        if (!generate(true)) {
          review = flown + 3;
          let cell = pos, unsafe = false;
          for (let m = planIndex; m < plan.length; m++) {
            cell = adj[plan[m]][cell];
            if (cell < 0 || (danger[cell] <= plan.length - planIndex || (m === plan.length - 1 && owner[cell] !== id))) {unsafe = true; break;}
          }
          if (unsafe) {plan = []; flight = null;}
        }
      }
    }
    let d = plan[planIndex];
    function valid(dir) {
      if (dir === undefined || dir === ((me.dir + 2) & 3)) return false;
      const a = adj[dir][pos];
      return a >= 0 && trail[a] !== id && !collision(a);
    }
    if (!valid(d)) {
      plan = []; planIndex = 0;
      if (owner[pos] === id) { generate(); d = plan[0]; }
      else d = undefined;
    }
    if (valid(d)) {
      if (insured(d)) { planIndex++; return d; }
      const flown = planIndex - stage;
      const canRevise = me.out ? flight && flown === me.out && flown <= flight.a+flight.b : owner[pos] === id;
      if (canRevise && generate(!!me.out,true)) {
        d = plan[planIndex];
        if (valid(d) && insured(d)) { planIndex++; return d; }
      }
      plan = []; flight = null;
    }
    if (owner[reserveLand] === id && forecast[reserveLand] > moveTick+reserve.length-reserveIndex && valid(reserve[reserveIndex])) {
      d = reserve[reserveIndex++];
      plan = reserve; planIndex = reserveIndex; stage = 0; flight = null;
      return d;
    }
    if (me.out || owner[pos] !== id) {
      const back = search((a,t) => owner[a] === id && forecast[a] > moveTick+t+2, N);
      if (back >= 0) return back;
    }
    let pick = me.dir, best = -1e9;
    for (let d = 0; d < 4; d++) {
      const a = adj[d][pos];
      if (d === ((me.dir + 2) & 3) || a < 0 || trail[a] === id) continue;
      let s = rng() + (owner[a] === id ? 100 : 0) + (collision(a) ? -1000 : 0);
      if (forecast[a] <= moveTick+3) s -= 50;
      if (owner[a] !== id) {
        let near = 100;
        for (const q of foes) near = Math.min(near,taxi(heads[q.id],a));
        s += Math.min(12,near);
      }
      for (let e = 0; e < 4; e++) {
        const b = adj[e][a];
        if (b >= 0 && b !== pos && trail[b] !== id) s += owner[b] === id ? 3 : 0.5;
      }
      if (s > best) {best = s; pick = d;}
    }
    return pick;
  };
}

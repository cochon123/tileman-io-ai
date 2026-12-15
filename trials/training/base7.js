// Meridian. All state is local to a match.
export default function factory(rng, { W, H, LIMIT, count, walls, layout }) {
  // Policy network. Inputs at the start of a loop are fed into fourteen
  // state-dependent heads that parameterize the route objective.
  const P = /*weights*/ [-0.4984,-0.4233,0.1421,0.855,0.0884,1.7236,-0.0535,1.559,0.0598,0.7567,-0.1121,-1.0027,0.3709,0.3718,0.0689,1.9206,0.2018,-2.0059,0.9094,0.8131,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]; // trained
  const N = W * H, nb = new Int32Array(N * 4).fill(-1);
  const delta = [-W, 1, W, -1];
  for (let i = 0; i < N; i++) {
    if (walls[i]) continue;
    for (let d = 0; d < 4; d++) {
      const j = i + delta[d];
      if (j >= 0 && j < N && !walls[j] && (d !== 1 || j % W) && (d !== 3 || i % W))
        nb[4*i+d] = j;
    }
  }
  const rim = new Float32Array(N), pay = new Float64Array(count+1);
  for (let i = 0; i < N; i++) {
    const x = i%W, y = i/W|0;
    rim[i] = 1-Math.min(12,x,y,W-x-1,H-y-1)/12;
  }
  const queue = new Int32Array(N), seen = new Int32Array(N), dist = new Int16Array(N);
  const parent = new Int32Array(N), danger = new Int16Array(N), blocked = new Int32Array(N);
  const histories = Array.from({length: count + 1}, () => []);
  let stamp = 0, mark = 0, plan = [], target = 0;
  let anchor = -1, lastSearch = -10;
  let me, id, here, owner, trail, foes, remaining;
  const pos = p => p.y * W + p.x;
  const man = (i, j) => Math.abs(i % W - j % W) + Math.abs((i / W | 0) - (j / W | 0));
  const direction = (i, j) => j-i === 1 ? 1 : j-i === -1 ? 3 : j > i ? 2 : 0;

  // Avoid returning to cells underneath another player's pending fill.
  // Track the occupied rectangle incrementally. The extra cell on every
  // side accounts for the unknown final bend and the approach to land.
  const rectangles = Array.from({length:count+1},()=>new Int16Array(4));
  const risk = new Uint8Array(N);
  function exposure() {
    risk.fill(0);
    for (const q of foes) {
      if (!q.out) continue;
      const a = rectangles[q.id];
      const x0 = Math.max(0,a[0]-1), x1 = Math.min(W,a[1]+2);
      const y1 = Math.min(H,a[3]+2);
      for (let y = Math.max(0,a[2]-1); y < y1; y++) risk.fill(1,y*W+x0,y*W+x1);
    }
  }
  function threatened(i) {
    const x = i%W, y = i/W|0;
    for (const q of foes) {
      if (!q.out) continue;
      const a = rectangles[q.id];
      if (x >= a[0] && x <= a[1] && y >= a[2] && y <= a[3]) return true;
    }
    return false;
  }
  // A notched map can contain an entirely isolated spawn.
  let capacity = 0;
  function reachable() {
    seen[here] = ++stamp;
    queue[0] = here;
    let n = 1;
    for (let k = 0; k < n; k++) {
      for (let d = 0; d < 4; d++) {
        const i = nb[4*queue[k]+d];
        if (i >= 0 && seen[i] !== stamp) {
          seen[i] = stamp;
          queue[n++] = i;
        }
      }
    }
    return n;
  }
  // Earliest arrival of any rival through the static terrain.
  function distances() {
    danger.fill(30000);
    let end = 0;
    for (const q of foes) {
      const s = pos(q);
      for (let d = 0; d < 4; d++) {
        const i = nb[4*s+d];
        if (d !== (q.dir^2) && i >= 0 && danger[i] > 1) {
          danger[i] = 1;
          queue[end++] = i;
        }
      }
    }
    for (let k = 0; k < end; k++) {
      const i = queue[k], t = danger[i] + 1;
      for (let d = 0; d < 4; d++) {
        const n = nb[4*i+d];
        if (n >= 0 && danger[n] > t) {
          danger[n] = t;
          queue[end++] = n;
        }
      }
    }
  }
  function path(s, goal) {
    const a = [];
    for (let i = goal; i !== s; i = parent[i]) a.push(i);
    return a.reverse();
  }
  function home(s, who, rev, limit, forbidden = -1) {
    if (owner[s] === who) return s;
    seen[s] = ++stamp;
    queue[0] = s;
    dist[s] = 0;
    let end = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k], t = dist[i] + 1;
      if (t > limit) break;
      for (let d = 0; d < 4; d++) {
        const j = nb[4*i+d];
        if (j < 0 || (!k && d === rev) || seen[j] === stamp ||
            trail[j] === who || blocked[j] === forbidden) continue;
        seen[j] = stamp;
        parent[j] = i;
        dist[j] = t;
        if (owner[j] === who) return j;
        queue[end++] = j;
      }
    }
    return -1;
  }
  function attack() {
    let best = 0, route;
    for (const q of foes) {
      if (!q.out) continue;
      let min = 999;
      for (const i of histories[q.id]) {
        const m = man(i, here);
        if (m < min && i !== here + delta[me.dir ^ 2]) min = m;
      }
      if (min > 20 || min > remaining || min > q.out + 2) continue;
      if (min > 1 && home(pos(q), q.id, q.dir ^ 2, min - 1) >= 0) continue;
      let hit = -1;
      seen[here] = ++stamp;
      queue[0] = here;
      dist[here] = 0;
      let end = 1;
      search: for (let k = 0; k < end; k++) {
        const i = queue[k], t = dist[i] + 1;
        if (t > min + 4) break;
        for (let l = 0; l < 4; l++) {
          const d = (l + me.dir) & 3, j = nb[4*i+d];
          if (j < 0 || (!k && l === 2) || seen[j] === stamp || trail[j] === id) continue;
          seen[j] = stamp;
          dist[j] = t;
          parent[j] = i;
          if (trail[j] === q.id) { hit = j; break search; }
          queue[end++] = j;
        }
      }
      if (hit < 0) continue;
      const a = path(here, hit), steps = a.length;
      if (steps > remaining || (steps > min && home(pos(q), q.id, q.dir ^ 2, steps-1) >= 0)) continue;
      let slack = 999;
      for (const i of histories[id]) slack = Math.min(slack, man(i, pos(q)));
      ++mark;
      for (const i of a) {
        if (owner[i] !== id) {
          blocked[i] = mark;
          if (trail[i] !== q.id) slack = Math.min(slack, man(i, pos(q)));
        }
      }
      if (slack <= steps) continue;
      if (foes.length === 1) { target = q.id; return a; }
      if (owner[hit] !== id) {
        const dest = home(hit, id, direction(hit, a.at(-2) ?? here), 45, mark);
        if (dest < 0) continue;
        a.push(...path(hit,dest));
      }
      let dangerTime = 999;
      for (const r of foes) {
        if (r === q) continue;
        const j = pos(r);
        for (const i of histories[id]) dangerTime = Math.min(dangerTime, man(i,j));
        for (const i of a) dangerTime = Math.min(dangerTime, man(i,j));
      }
      if (dangerTime <= Math.min(a.length, remaining)) continue;
      const score = (100 + q.area) / (3 + a.length);
      if (score > best) { best = score; route = a; target = q.id; }
    }
    return route;
  }

  // Weighted lattice area. Integrate the row prefix along vertical edges.
  // Average over four tiny diagonal offsets. A straight trail vertex thus
  // contributes half its weight. At corners correct by a signed quarter.
  // Completing with a path inside the same component of owned land costs
  // zero boundary weight, so a BFS tree supplies its integral for free.
  const mass = new Float64Array(N), col = new Float64Array(N), flow = new Float64Array(N);
  const prefix = new Float64Array(N), frontier = new Int32Array(N);
  const ray = new Int16Array(4*N), rayCost = new Int16Array(4*N);
  const rayFlow = new Float64Array(4*N), rayMass = new Float64Array(4*N);
  const rayEnd = new Int32Array(4*N);
  const integral = (i,d) => d === 2 ? flow[i] : d === 0 ? -flow[i-W] : 0;
  function build(value, root) {
    for (let y = 0; y < N; y += W) {
      let total = 0;
      for (let i = y; i < y+W; i++) {
        const w = mass[i] = walls[i] || owner[i] === id ? 0 : value(i);
        col[i] = total + .5*w;
        if (y) flow[i-W] = .5*(col[i]+col[i-W]);
        total += w;
      }
    }
    ray.fill(0);
    seen[root] = ++stamp;
    queue[0] = root;
    dist[root] = prefix[root] = 0;
    let end = 1, starts = 0;
    for (let k = 0; k < end; k++) {
      const i = queue[k], t = dist[i];
      let launch = false;
      for (let d = 0; d < 4; d++) {
        let j = nb[4*i+d];
        if (j < 0) continue;
        if (owner[j] === id) {
          if (seen[j] !== stamp && (me.out || k || (d !== (me.dir ^ 2) && danger[j] > 1))) {
            seen[j] = stamp;
            dist[j] = t + 1;
            parent[j] = i;
            prefix[j] = prefix[i] + integral(i,d);
            queue[end++] = j;
          }
          continue;
        }
        launch = true;
        // Project potential return segments outwards from each shore.
        const b = d^2;
        let a = -prefix[i], sum = 0, deadline = danger[i]-1;
        for (let m = 1; j >= 0 && owner[j] !== id && trail[j] !== id && m < deadline; m++, j = nb[4*j+d]) {
          const l = 4*j+b;
          ray[l] = m;
          rayEnd[l] = i;
          rayFlow[l] = a += integral(j,b);
          rayMass[l] = sum;
          rayCost[l] = deadline;
          deadline = Math.min(deadline,danger[j]-1);
          sum += mass[j];
        }
      }
      if (launch && (t < 18 || starts < 6)) frontier[starts++] = i;
    }
    return starts;
  }
  function expand() {
    let max = 0, lead = 0;
    for (const q of foes) if (q.area > max) { max = q.area; lead = q.id; }
    const urgency = Math.max(0,1 - remaining / 220);
    const ahead = Math.max(-1,Math.min(1,(me.area-max)/(max+50)*2));
    const density = Math.min(1,Math.sqrt(foes.length/8)*60/Math.sqrt(N));
    const head = k => Math.tanh(P[k]+P[k+1]*urgency+P[k+2]*ahead+P[k+3]*density);
    const steal = .65 + 1.05*head(0), leader = 1.4*head(4);
    const bias = 1.1 + 5*head(8), delay = 1 + .85*head(12);
    const greed = .3 * head(16);
    // Relative value of each player's land and of geographical control.
    const rivalry = .9*head(20), edge = .36*head(24), proximity = .32*head(28);
    const outside = 1.6 + 1.25*head(32), border = .23*head(36);
    const clearance = .28*head(40), length = .28*head(44);
    const end = Math.max(0,1-remaining/60);
    const finish = end * .85*head(48);
    const front = .3*head(52);
    pay[0] = 1;
    for (const q of foes) pay[q.id] = Math.max(.35,1+steal+(q.id===lead ? leader : 0)+rivalry*(q.area/(max+1)-.6));
    const value = i => pay[owner[i]] * (1 + edge*(rim[i]-.4) + proximity*(Math.min(40,danger[i])/24-.8));
    const rate = (area,travel,steps,goal) => area * (risk[goal] ? .52 : 1) / (me.out*outside + steps + delay*travel + Math.max(-1.95,bias)) * (Math.max(.25,1 + greed*(Math.min(35,danger[goal]-travel-steps)/18 - .5)
        + border*(rim[goal]-.4) + clearance*(Math.min(40,danger[goal])/22-.8)
        + length*(Math.min(40,steps+me.out)/20-1)
        + finish*((steps+travel)/remaining-.5)
        + front*(Math.min(25,man(goal,here))/14-.7)));
    exposure();
    distances();
    let budget = Math.min(remaining,56), current = -1;
    if (me.out) {
      if (anchor < 0 || owner[anchor] !== id) return plan;
      for (const i of histories[id]) budget = Math.min(budget,danger[i]-1);
      if (budget <= plan.length && plan.length <= 10 && !risk[plan.at(-1)]) return plan;
    }
    let num = build(value, me.out ? anchor : here);
    let best = -1, result, base = 0, prev = 0;
    if (me.out) {
      // At a turn we may have gained room. Re-evaluate the unpainted
      // part of the circuit and keep the old route as an explicit option.
      let a = 0, sum = 0, j = anchor, d = -1;
      for (const i of histories[id]) {
        const e = direction(j,i);
        if (d !== -1 && d !== e) a += (((e-d)&3)===1 ? .25 : -.25)*mass[j];
        a += integral(j,e);
        sum += mass[i];
        j = i;
        d = e;
      }
      base = sum;
      prefix[here] = a;
      frontier[0] = here;
      dist[here] = 0;
      num = 1;
      for (const i of plan) {
        const e = direction(j,i);
        if (d !== e) a += (((e-d)&3)===1 ? .25 : -.25)*mass[j];
        a += integral(j,e);
        sum += mass[i];
        j = i;
        d = e;
      }
      if (seen[j] !== stamp) return plan;
      current = Math.abs(a - prefix[j]) + .5*sum;
      best = rate(current,0,plan.length,j) * 1.012;
    }
    function consider(i, r, side, bend, s, d, u, v, w, a, sum, limit, travel) {
      const l = 4*i+r, z = ray[l];
      if (!z) return;
      const steps = u+v+w+z;
      if (steps > limit || steps+travel > rayCost[l]) return;
      const area = Math.abs(a + rayFlow[l] + bend * .25 * mass[i]) + .5*(sum+rayMass[l]);
      const score = rate(area,travel,steps,rayEnd[l]);
      if (score > best) { best = score; result = [s,d,u,side,v,w,r,z]; }
    }
    for (let l = 0; l < num; l++) {
      const s = frontier[l], travel = dist[s];
      const rev = s === here ? me.dir^2 : direction(s,parent[s]);
      for (let d = 0; d < 4; d++) {
        let i = nb[4*s+d];
        if (i < 0 || rev === d || owner[i] === id) continue;
        let limit = budget - travel, a = prefix[s], sum = base;
        if (me.out && d !== me.dir) a += (((d-me.dir)&3)===1 ? .25 : -.25)*mass[here];
        for (let u = 1; i >= 0 && owner[i] !== id && trail[i] !== id; u++, i = nb[4*i+d]) {
          limit = Math.min(limit,danger[i]-1-travel);
          if (u+1 > limit) break;
          a += integral(i-delta[d],d);
          sum += mass[i];
          if (u === 1) consider(i,d,0,0,s,d,u,0,0,a,sum,limit,travel);
          for (let turn = -1; turn <= 1; turn += 2) {
            const side = (d+turn)&3, b = d^2;
            let bound = limit, j = nb[4*i+side];
            let area = a+.25*turn*mass[i], weight = sum;
            consider(i,side,side,turn,s,d,u,0,0,a,sum,limit,travel);
            for (let v = 1; j >= 0 && owner[j] !== id && trail[j] !== id; v++, j = nb[4*j+side]) {
              bound = Math.min(bound,danger[j]-1-travel);
              if (u+v+1 > bound) break;
              area += integral(j-delta[side],side);
              weight += mass[j];
              consider(j,b,side,turn,s,d,u,v,0,area,weight,bound,travel);
              // Go behind the starting point and return along the adjacent face.
              if (u+v+1+Math.max(u,v-4) > bound) continue;
              let x = j, budget = bound, part = area+.25*turn*mass[j], line = weight;
              for (let w = 1; u+v+w+1 <= budget; w++) {
                x = nb[4*x+b];
                if (x < 0 || owner[x] === id || trail[x] === id) break;
                budget = Math.min(budget,danger[x]-1-travel);
                part += integral(x-delta[b],b);
                line += mass[x];
                const z = ray[4*x+(side^2)];
                if (z && (w > u || z < v))
                  consider(x,side^2,side,turn,s,d,u,v,w,part,line,budget,travel);
              }
            }
          }
        }
      }
    }
    if (result) {
      let [s,d,u,side,v,w,r,z] = result;
      const a = path(here,s);
      for (let i = 0; i < u; i++) a.push(s += delta[d]);
      for (let i = 0; i < v; i++) a.push(s += delta[side]);
      for (let i = 0; i < w; i++) a.push(s -= delta[d]);
      for (let i = 0; i < z; i++) a.push(s += delta[r]);
      return a;
    }
    return me.out ? plan : [];
  }
  // Emergency close. The planned shore can be swallowed by someone
  // else's loop, even if a direct trail cut is impossible.
  const slack = new Int16Array(N);
  function rescue(fallback) {
    distances();
    exposure();
    let safe = remaining;
    for (const j of histories[id]) safe = Math.min(safe,danger[j]-1);
    let best = -1e8, cell = -1;
    seen[here] = ++stamp;
    queue[0] = here;
    dist[here] = 0;
    slack[here] = safe;
    let end = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k], t = dist[i]+1;
      if (cell >= 0 && t > dist[cell]+9) break;
      for (let d = 0; d < 4; d++) {
        const j = nb[4*i+d];
        if (j < 0 || (k === 0 && d === (me.dir^2)) || trail[j] === id) continue;
        const bound = Math.min(slack[i],danger[j]-1);
        if (seen[j] === stamp) {
          if (dist[j] !== t || slack[j] >= bound) continue;
        } else {
          seen[j] = stamp;
          if (owner[j] !== id) queue[end++] = j;
        }
        parent[j] = i;
        dist[j] = t;
        slack[j] = bound;
        if (owner[j] !== id) continue;
        let score = -t + Math.min(0,bound-t)*21 + Math.min(10,danger[j])*.3;
        if (risk[j]) score -= threatened(j) ? 25 : 4;
        if (trail[j]) score += t === 1 ? 60 : -20;
        if (score > best) { best = score; cell = j; }
      }
    }
    return cell < 0 ? fallback : path(here,cell);
  }
  function evade() {
    let best = -1e9, choice = me.dir;
    for (let d = 0; d < 4; d++) {
      const i = nb[4*here+d];
      if (d === (me.dir ^ 2) || i < 0 || trail[i] === id) continue;
      let close = 100, ways = 0;
      for (const q of foes) {
        if (pos(q) === i && trail[i]) continue;
        const t = man(i, pos(q));
        if (t === 1 && i === pos(q) + delta[q.dir ^ 2]) continue;
        close = Math.min(close, t);
      }
      for (let j = 0; j < 4; j++) {
        const z = nb[4*i+j];
        if (z >= 0 && z !== here && trail[z] !== id) ways++;
      }
      const score = (owner[i] === id ? 120 : 0) + (trail[i] ? 45 : 0) +
        (close === 1 ? -500 : Math.min(20,close)) + (!ways ? -200 : 0) + rng() * 2;
      if (score > best) { best = score; choice = d; }
    }
    return choice;
  }
  return obs => {
    ({me, owner, trail} = obs);
    id = me.id;
    here = pos(me);
    remaining = LIMIT - obs.tick;
    foes = [];
    for (const q of obs.players) {
      if (!q.alive) continue;
      if (q.id !== id) foes.push(q);
      if (q.out) {
        histories[q.id].push(pos(q));
        const a = rectangles[q.id];
        if (q.out === 1) { a[0] = a[1] = q.x; a[2] = a[3] = q.y; }
        else {
          a[0] = Math.min(a[0],q.x); a[1] = Math.max(a[1],q.x);
          a[2] = Math.min(a[2],q.y); a[3] = Math.max(a[3],q.y);
        }
      }
      else histories[q.id].length = 0;
    }
    if (!capacity) capacity = reachable();
    if (capacity === me.area && !me.out) return evade();
    if (!me.out) anchor = here;
    if (target && (!obs.players[target-1].alive || !obs.players[target-1].out)) target = 0;
    if (!target) {
      const a = attack();
      if (a) plan = a;
    }
    if (!target && plan.length && owner[plan.at(-1)] !== id) plan = [];
    if (me.out && !target && plan.length && threatened(plan.at(-1))) {
      plan = rescue(plan);
      lastSearch = obs.tick;
    }
    if (me.out && !target && plan.length && obs.tick > lastSearch + 1 &&
        plan.length < remaining && me.out < 72 &&
        ((obs.tick-lastSearch >= 4 && plan.length >= 2) ||
         (direction(here,plan[0]) !== me.dir && plan.length >= 3))) {
      plan = expand();
      lastSearch = obs.tick;
    }
    if (!plan.length) {
      if (me.out) {
        plan = rescue([]);
      } else { plan = expand(); lastSearch = obs.tick; }
    }
    if (plan.length && !me.out) {
      for (const q of foes) {
        const j = pos(q);
        if (man(j, plan[0]) === 1 && plan[0] !== j + delta[q.dir ^ 2]) {
          plan = [];
          target = 0;
          return evade();
        }
      }
    }
    if (plan.length) return direction(here,plan.shift());
    return evade();
  };
}

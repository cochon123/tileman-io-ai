// haiku2: threat-aware territory bot.
// Each tick: score the three legal non-reversing moves by survival, a return-home
// distance field, the danger that enemy heads pose to our open trail, a bonus for
// cutting enemy trails, and a free-area lookahead that favours expansion.
export default function factory(rng, { W, H, walls }) {
  const N = W * H;
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];
  const dist = new Int16Array(N);
  const q = new Int32Array(N);
  // Trail length that triggers a return home; varied per bot via the seeded rng.
  const target = 8 + Math.floor(rng() * 8);

  function returnField(owner, trail, id) {
    dist.fill(-1);
    let h = 0,
      t = 0;
    for (let i = 0; i < N; i++)
      if (owner[i] === id) {
        dist[i] = 0;
        q[t++] = i;
      }
    while (h < t) {
      const i = q[h++];
      const cx = i % W;
      const nd = dist[i] + 1;
      const nb = [
        cx > 0 ? i - 1 : -1,
        cx < W - 1 ? i + 1 : -1,
        i >= W ? i - W : -1,
        i < N - W ? i + W : -1,
      ];
      for (const n of nb)
        if (n >= 0 && dist[n] < 0 && !walls[n] && trail[n] !== id) {
          dist[n] = nd;
          q[t++] = n;
        }
    }
  }

  function freeAround(owner, trail, id, x, y) {
    let c = 0;
    for (let b = y - 3; b <= y + 3; b++) {
      if (b < 0 || b >= H) continue;
      for (let a = x - 3; a <= x + 3; a++) {
        if (a < 0 || a >= W) continue;
        const i = b * W + a;
        if (!walls[i] && owner[i] !== id && !trail[i]) c++;
      }
    }
    return c;
  }

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir;
    const enemies = players.filter((p) => p.alive && p.id !== id);

    // Our own open trail: cells that die if an enemy steps on them.
    let myTrail = [];
    if (me.out) for (let i = 0; i < N; i++) if (trail[i] === id) myTrail.push(i);

    // Closest approach of any enemy head to our trail (threat level).
    let danger = 99;
    for (const e of enemies)
      for (const i of myTrail) {
        const v =
          Math.abs((i % W) - e.x) + Math.abs(((i / W) | 0) - e.y);
        if (v < danger) danger = v;
      }

    returnField(owner, trail, id);
    const urgent = me.out > 0 && (danger <= 5 || me.out > 12);
    const cands = [];
    for (const dir of [d, (d + 1) % 4, (d + 3) % 4]) {
      const a = x + DX[dir],
        b = y + DY[dir];
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const c = b * W + a;
      if (walls[c] || trail[c] === id) continue;
      if (enemies.some((e) => e.x === a && e.y === b)) continue;
      cands.push({ dir, a, b, c });
    }
    if (!cands.length) return d;

    let best = cands[0],
      bs = -1e18;
    for (const o of cands) {
      let s = 0;
      // Head-on risk: an enemy head next to this cell may step into it too.
      for (const e of enemies) {
        const m = Math.abs(e.x - o.a) + Math.abs(e.y - o.b);
        if (m === 1) s -= e.out ? 200 : 500;
        else if (m === 2) s -= 20;
      }
      const hitEnemy = trail[o.c] && trail[o.c] !== id;
      if (hitEnemy) s += 400; // cut an enemy trail: they die, we survive
      const home = owner[o.c] === id;
      const R = dist[o.c];
      if (me.out) {
        if (urgent || myTrail.length >= target) {
          // Head home: closer is better, faster when threatened.
          s -= (R < 0 ? 300 : R) * (urgent ? 90 : 25);
          if (home) s += 500 + myTrail.length * 4; // cash in the trail
        } else {
          // Keep expanding; stay within a short hop of home so we can return.
          s -= (R < 0 ? 300 : Math.max(0, R - 4)) * 60;
          if (home) s -= 200;
          s += (danger > 6 ? 30 : 0);
        }
      } else if (home) {
        // Inside our land: favour cells on the frontier (adjacent to free area).
        s += 0;
      } else {
        // Stepping out: only when the return path is comfortably short.
        if (R < 0) s -= 400;
        s -= Math.max(0, (R < 0 ? 0 : R) - 2) * 15;
        s += Math.min(danger, 10) * 6 - (danger <= 2 ? 300 : 0);
      }
      // Expansion lookahead.
      s += freeAround(owner, trail, id, o.a, o.b) * (me.out ? 5 : 6);
      if (o.dir === d) s += 6;
      s += rng() * 0.5;
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    return best.dir;
  };
}

// Original policy "haiku1": slack-budgeted excursions with a home-distance field.
const DX = [0, 1, 0, -1],
  DY = [-1, 0, 1, 0];

export default function factory(rng, { W, H, walls }) {
  const N = W * H;
  const dist = new Int16Array(N),
    q = new Int32Array(N);

  // Count unclaimed open cells in a (2r+1)^2 window around a cell.
  function unclaimedAround(c, owner, trail, id, r) {
    const cx = c % W,
      cy = (c / W) | 0;
    let n = 0;
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
        const i = y * W + x;
        if (!walls[i] && owner[i] === 0 && trail[i] === 0) n++;
      }
    return n;
  }

  let lastDir = -1,
    run = 0;
  return ({ me, players, owner, trail }) => {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir,
      out = me.out;
    // Straight-run length since the last turn: turning in squares closes loops.
    if (d === lastDir) run++;
    else run = 0;
    lastDir = d;

    // Distance from every cell to our land, never crossing walls or our trail.
    dist.fill(-1);
    let h = 0,
      t = 0;
    for (let i = 0; i < N; i++)
      if (owner[i] === id) {
        dist[i] = 0;
        q[t++] = i;
      }
    while (h < t) {
      const i = q[h++],
        cx = i % W,
        cy = (i / W) | 0,
        nd = dist[i] + 1;
      for (let k = 0; k < 4; k++) {
        const nx = cx + DX[k],
          ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (dist[n] < 0 && !walls[n] && trail[n] !== id) {
          dist[n] = nd;
          q[t++] = n;
        }
      }
    }

    const en = players.filter((p) => p.alive && p.id !== id);
    // Enemies nearby decide how long we dare to stay out.
    let near = 0;
    for (const e of en)
      if (Math.abs(e.x - x) + Math.abs(e.y - y) <= 12) near++;
    const maxOut = near >= 2 ? 12 : near === 1 ? 18 : 26;

    const cands = [];
    for (let dir = 0; dir < 4; dir++) {
      if (dir === (d + 2) % 4) continue;
      const a = x + DX[dir],
        b = y + DY[dir];
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const c = b * W + a;
      if (walls[c] || trail[c] === id) continue;
      let danger = 0,
        threat = 99;
      for (const e of en) {
        const m = Math.abs(e.x - a) + Math.abs(e.y - b);
        if (m <= 1) danger++;
        if (m < threat) threat = m;
      }
      cands.push({
        dir,
        c,
        a,
        b,
        home: owner[c] === id,
        R: owner[c] === id ? 0 : dist[c] < 0 ? 999 : dist[c],
        danger,
        threat,
        hitEnemy: trail[c] !== 0 && trail[c] !== id,
      });
    }
    if (!cands.length) return d;

    let best = null,
      bs = -Infinity;
    for (const o of cands) {
      let s = rng() * 0.5;
      // Never walk into a cell an enemy can reach this tick.
      s -= o.danger * 600;
      if (o.hitEnemy) s += 250;
      if (o.dir === d) s += 2;

      if (out) {
        const slack = maxOut - (out + 1 + o.R);
        if (o.R >= 999) s -= 2000;
        if (slack < 0) s -= 300 + -slack * 60 + o.R * 10;
        else s += Math.min(slack, 4) * 3;
        // Our trail is cuttable: stay away from enemy heads while out.
        if (o.threat <= 2) s -= (3 - o.threat) * 40;
        if (o.home) s += 30; // closing a loop captures the enclosed area
        else s += unclaimedAround(o.c, owner, trail, id, 2) * 1.0;
        if (o.dir !== d) s += run >= 4 ? 8 : -6; // turn after a full side, never mid-side
      } else {
        if (o.home) {
          // Walk along our land toward the frontier where unclaimed cells sit.
          s += unclaimedAround(o.c, owner, trail, id, 2) * 0.8;
        } else {
          // Launch an excursion toward open unclaimed ground, away from enemies.
          const open = unclaimedAround(o.c, owner, trail, id, 2);
          s += 10 + open * 1.2;
          if (o.threat <= 3) s -= (4 - o.threat) * 50;
        }
      }
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    return best.dir;
  };
}

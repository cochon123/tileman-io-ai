// haiku4 policy: one-step lookahead over bounded reachability, with a
// home-distance pull once the trail grows and head-on collision avoidance.
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const DEFAULTS = {
  reachW: 1.5,
  reachWOut: 0.3,
  headOn: 35,
  cut: 30,
  pullLo: 2,
  pullHi: 10,
  outHi: 20,
  homeBonus: 60,
  expand: 2,
  straight: 2,
  cap: 320,
};

function make(P = DEFAULTS) {
  return function factory(rng, { W, H, walls }) {
    const N = W * H;
    const seen = new Uint32Array(N);
    const dist = new Int32Array(N);
    const queue = new Int32Array(N);
    let stamp = 0;

    // Count claimable cells reachable from `start` (bounded BFS).
    function reach(start, meId, owner, trail) {
      stamp++;
      let head = 0,
        tail = 0,
        score = 0,
        visited = 0;
      queue[tail++] = start;
      seen[start] = stamp;
      while (head < tail && visited < P.cap) {
        const i = queue[head++];
        visited++;
        if (owner[i] !== meId) score++;
        const x = i % W,
          y = (i - x) / W;
        for (let k = 0; k < 4; k++) {
          const nx = x + DX[k],
            ny = y + DY[k];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (seen[j] === stamp || walls[j] || trail[j] === meId) continue;
          seen[j] = stamp;
          queue[tail++] = j;
        }
      }
      return score;
    }

    // Distance (in steps) from every cell to my nearest owned cell.
    function homeDistance(meId, owner, trail) {
      dist.fill(-1);
      let head = 0,
        tail = 0;
      for (let i = 0; i < N; i++)
        if (owner[i] === meId) {
          dist[i] = 0;
          queue[tail++] = i;
        }
      while (head < tail) {
        const i = queue[head++];
        const x = i % W,
          y = (i - x) / W;
        for (let k = 0; k < 4; k++) {
          const nx = x + DX[k],
            ny = y + DY[k];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (dist[j] !== -1 || walls[j] || trail[j] === meId) continue;
          dist[j] = dist[i] + 1;
          queue[tail++] = j;
        }
      }
    }

    return ({ me, players, owner, trail }) => {
      const meId = me.id;
      const enemies = players.filter((q) => q.alive && q.id !== meId);
      const returning = me.out > 0;
      if (returning) homeDistance(meId, owner, trail);
      const d = me.dir;
      let best = -Infinity,
        bestDir = d;
      for (const dir of [d, (d + 1) % 4, (d + 3) % 4]) {
        const a = me.x + DX[dir],
          b = me.y + DY[dir];
        if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const i = b * W + a;
        if (walls[i] || trail[i] === meId) continue;
        let s = 0;
        // Enemy heads adjacent to this cell could move into it (head-on = both die).
        for (const q of enemies)
          if (Math.abs(q.x - a) + Math.abs(q.y - b) === 1) s -= P.headOn;
        // Stepping onto an enemy trail eliminates that enemy and spares me.
        if (trail[i]) s += P.cut;
        const r = reach(i, meId, owner, trail);
        if (returning) {
          s += r * P.reachWOut;
          const dh = dist[i];
          const pull = me.out > P.outHi ? P.pullHi : P.pullLo;
          s -= (dh < 0 ? 200 : dh) * pull;
          if (owner[i] === meId) s += P.homeBonus;
        } else {
          s += r * P.reachW;
          if (owner[i] === 0) s += P.expand;
        }
        if (dir === d) s += P.straight;
        s += rng() * 0.5;
        if (s > best) {
          best = s;
          bestDir = dir;
        }
      }
      return bestDir;
    };
  };
}

export default make(DEFAULTS);

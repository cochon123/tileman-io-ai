import { W, H } from "../game.js";

// Haiku bot: short trails, close loops, stay near home.
// Trails are only lethal to their owner, so crossing an opponent's trail is a kill.
// Opponents hunt and cut trails, so long excursions die; tuning favoured very short ones.
// Scores are computed from the observation alone; rng is accepted but unused (fully deterministic).

const N = W * H;
const DX = [0, 1, 0, -1],
  DY = [-1, 0, 1, 0];
const SIDE = 1; // steps per leg of a loop before turning
const BUDGET = 4; // trail length before heading home
const CAP = 200; // flood-fill node cap for space/unowned estimate
const HOME_W = 10; // pull toward home once budget is spent
const KILL = 30; // stepping onto an opponent trail kills its owner
const COLLIDE = -90; // an opponent may move into the same cell this tick
const TRAP = -400; // very little room to move from the candidate cell
const EARLY_HOME = -70; // closing a loop before the budget is spent
const STRAIGHT = 4;
const TURN = 6;
const PROX_R = 3; // opponent heads within this Manhattan distance are penalised
const PROX = 12;

export default function factory(rng) {
  const mark = new Uint32Array(N);
  const hmark = new Uint32Array(N);
  const dist = new Int32Array(N);
  const queue = new Uint16Array(N);
  const danger = new Uint8Array(N);
  let stamp = 0,
    hstamp = 0,
    prevDir = -1,
    legLen = 0,
    unowned = 0;

  function explore(start, id, trail, owner) {
    stamp++;
    let head = 0,
      tail = 0,
      reach = 0;
    unowned = 0;
    queue[tail++] = start;
    mark[start] = stamp;
    while (head < tail && reach < CAP) {
      const i = queue[head++];
      reach++;
      if (owner[i] === 0) unowned++;
      const x = i % W,
        y = (i - x) / W;
      for (let k = 0; k < 4; k++) {
        const a = x + DX[k],
          b = y + DY[k];
        if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const j = b * W + a;
        if (mark[j] !== stamp && trail[j] !== id && !(danger[j] & 2)) {
          mark[j] = stamp;
          queue[tail++] = j;
        }
      }
    }
    return reach;
  }

  return function ({ me, players, owner, trail }) {
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir,
      out = me.out;
    if (d !== prevDir) {
      legLen = 0;
      prevDir = d;
    } else legLen++;
    if (out === 0) legLen = 0;

    danger.fill(0);
    for (const q of players) {
      if (q.id === id || !q.alive) continue;
      danger[q.y * W + q.x] |= 1;
      for (let k = 0; k < 4; k++) {
        if (k === (q.dir + 2) % 4) continue;
        const a = q.x + DX[k],
          b = q.y + DY[k];
        if (a >= 0 && b >= 0 && a < W && b < H) danger[b * W + a] |= 2;
      }
    }

    // Distance to nearest owned cell, only needed while on a trail.
    if (out > 0) {
      hstamp++;
      let head = 0,
        tail = 0;
      for (let i = 0; i < N; i++)
        if (owner[i] === id) {
          hmark[i] = hstamp;
          dist[i] = 0;
          queue[tail++] = i;
        }
      while (head < tail) {
        const i = queue[head++];
        const cx = i % W,
          cy = (i - cx) / W;
        for (let k = 0; k < 4; k++) {
          const a = cx + DX[k],
            b = cy + DY[k];
          if (a < 0 || b < 0 || a >= W || b >= H) continue;
          const j = b * W + a;
          if (hmark[j] !== hstamp && trail[j] !== id) {
            hmark[j] = hstamp;
            dist[j] = dist[i] + 1;
            queue[tail++] = j;
          }
        }
      }
    }

    let bestS = -Infinity,
      bestK = d;
    const opts = [d, (d + 1) % 4, (d + 3) % 4];
    for (const k of opts) {
      const a = x + DX[k],
        b = y + DY[k];
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const c = b * W + a;
      if (trail[c] === id) continue;
      let s = 0;
      if (trail[c]) s += KILL;
      if (danger[c] & 2) s += COLLIDE;
      const reach = explore(c, id, trail, owner);
      if (reach < 20) s += TRAP;
      // Opponents hunt and cut trails; keep clear of nearby heads.
      for (const q of players) {
        if (q.id === id || !q.alive) continue;
        const md = Math.abs(q.x - a) + Math.abs(q.y - b);
        if (md <= PROX_R) s -= (PROX_R + 1 - md) * PROX;
      }
      if (out === 0) {
        s += unowned + (k === d ? STRAIGHT : 0);
      } else if (out < BUDGET) {
        if (owner[c] === id) s += EARLY_HOME;
        s += unowned * 0.5;
        if (legLen < SIDE && k === d) s += STRAIGHT;
        if (legLen >= SIDE && k !== d) s += TURN;
      } else {
        const hd = hmark[c] === hstamp ? dist[c] : 60;
        s -= HOME_W * hd;
      }
      if (s > bestS) {
        bestS = s;
        bestK = k;
      }
    }
    return bestK;
  };
}

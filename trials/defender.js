// Practice-only adaptation of the earlier rectangle policy (96298b6).
export default function defender(rng, { W, H }) {
  const N = W * H,
    DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0];
  const HUNT = 5,
    MAXL = 13,
    SAFE_OFF = 2,
    DIV = 2.5;

  // Safe rectangle grabber: leaves home on short loops whose return time always
  // beats every enemy's distance to our trail, and steps on enemy trails when it can.

  const dist = new Int16Array(N),
    q = new Int16Array(N);
  let plan = null;
  return (obs) => {
    const { me, players, owner, trail } = obs;
    const id = me.id,
      x = me.x,
      y = me.y,
      d = me.dir;
    const mt = [];
    if (me.out) {
      for (let i = 0; i < N; i++) if (trail[i] === id) mt.push(i);
    }
    if (!me.out) plan = null;
    const en = players.filter((p) => p.alive && p.id !== id);
    // distance from each enemy head to our current trail
    const et = en.map((e) => {
      let m = 1e9;
      for (const i of mt) {
        const v = Math.abs((i % W) - e.x) + Math.abs(((i / W) | 0) - e.y);
        if (v < m) m = v;
      }
      return m;
    });
    // BFS distance to own land, our trail blocks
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
        nd = dist[i] + 1;
      if (cx > 0 && dist[i - 1] < 0 && trail[i - 1] !== id) {
        dist[i - 1] = nd;
        q[t++] = i - 1;
      }
      if (cx < W - 1 && dist[i + 1] < 0 && trail[i + 1] !== id) {
        dist[i + 1] = nd;
        q[t++] = i + 1;
      }
      if (i >= W && dist[i - W] < 0 && trail[i - W] !== id) {
        dist[i - W] = nd;
        q[t++] = i - W;
      }
      if (i < N - W && dist[i + W] < 0 && trail[i + W] !== id) {
        dist[i + W] = nd;
        q[t++] = i + W;
      }
    }
    const wallDist = (cx, cy, dir) =>
      dir === 0 ? cy : dir === 1 ? W - 1 - cx : dir === 2 ? H - 1 - cy : cx;
    // nearest enemy trail cell (for hunting)
    let hunt = -1,
      hd = 1e9;
    for (const e of en)
      if (e.out) {
        const r = Math.abs(e.x - x) + Math.abs(e.y - y);
        if (r <= HUNT + 1 && r < hd) {
          hd = r;
          hunt = e.y * W + e.x;
        }
      }
    const cands = [];
    for (const dir of [d, (d + 1) % 4, (d + 3) % 4]) {
      const a = x + DX[dir],
        b = y + DY[dir];
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const c = b * W + a;
      if (trail[c] === id) continue;
      const home = owner[c] === id;
      let R = 0;
      const path = [];
      if (!home) {
        // walk the return path down the distance field (no reversal on the first step)
        R = 999;
        let cur = c,
          pa = a,
          pb = b,
          back = (dir + 2) % 4;
        path.push(c);
        for (let g = 0; g < 200; g++) {
          let bn = -1,
            bv = 1e9;
          for (let k = 0; k < 4; k++) {
            if (k === back) continue;
            const na = pa + DX[k],
              nb = pb + DY[k];
            if (na < 0 || nb < 0 || na >= W || nb >= H) continue;
            const n = nb * W + na;
            if (trail[n] === id || n === c) continue;
            const v = dist[n];
            if (v >= 0 && v < bv) {
              bv = v;
              bn = k;
            }
          }
          if (bn < 0) break;
          pa += DX[bn];
          pb += DY[bn];
          cur = pb * W + pa;
          back = -1;
          if (bv === 0) {
            R = g + 1;
            break;
          }
          path.push(cur);
        }
      }
      const victim = trail[c] && trail[c] !== id ? trail[c] : 0;
      let thr = 1e9,
        head = 0,
        near = 0;
      en.forEach((e, k) => {
        if (e.id === victim) return;
        const m = Math.abs(e.x - a) + Math.abs(e.y - b);
        if (m === 1 && !(a === e.x - DX[e.dir] && b === e.y - DY[e.dir]))
          head = Math.max(
            head,
            a === e.x + DX[e.dir] && b === e.y + DY[e.dir] ? 4000 : 1500,
          );
        else if (m === 2) near++;
        let v = et[k];
        for (const i of path) {
          const u = Math.abs((i % W) - e.x) + Math.abs(((i / W) | 0) - e.y);
          if (u < v) v = u;
        }
        if (!home || mt.length) {
          if (v < thr) thr = v;
        }
      });
      const safe = home && !mt.length ? 99 : thr - R - 2;
      cands.push({ dir, a, b, c, home, R, safe, victim, head, near });
    }
    if (!cands.length) return d;
    let best = null,
      bs = -1e18;
    const preferred = plan ? plan.dirNow() : -1;
    for (const o of cands) {
      let s = 0;
      s -= o.head + o.near * 40;
      if (o.safe < 0) s -= 2000 + -o.safe * 50;
      if (o.victim) s += 3000;
      if (me.out) {
        // returning or continuing the plan
        if (plan && !plan.ret && o.dir === preferred && o.safe >= 1) s += 500;
        s -= o.R * 20;
        if (o.safe >= 1) s += Math.min(o.safe, 4) * 10;
      } else if (o.home) {
        // walk across our land toward a good exit
        let k = 0,
          cx = o.a,
          cy = o.b;
        while (
          cx >= 0 &&
          cy >= 0 &&
          cx < W &&
          cy < H &&
          owner[cy * W + cx] === id
        ) {
          cx += DX[o.dir];
          cy += DY[o.dir];
          k++;
        }
        const room = wallDist(o.a, o.b, o.dir) - k;
        s -= k * 3;
        if (room < 3) s -= 200;
        else s += Math.min(room, 10);
      } else {
        // stepping off our land
        const room = Math.min(
          wallDist(o.a, o.b, o.dir),
          Math.max(
            wallDist(o.a, o.b, (o.dir + 1) % 4),
            wallDist(o.a, o.b, (o.dir + 3) % 4),
          ),
        );
        s += Math.min(room, 10) * 3;
        if (o.safe < SAFE_OFF) s -= 1000 + (SAFE_OFF - o.safe) * 600;
      }
      if (hunt >= 0 && o.safe >= 1) {
        const r = Math.abs((hunt % W) - o.a) + Math.abs(((hunt / W) | 0) - o.b);
        s += (HUNT + 2 - r) * 40;
      }
      if (o.dir === d) s += 3;
      s += rng() * 0.5;
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    if (!me.out && !best.home) {
      // new expedition: out L, sideways Wd, then home
      const de = en.reduce(
        (m, e) => Math.min(m, Math.abs(e.x - best.a) + Math.abs(e.y - best.b)),
        99,
      );
      const r1 = wallDist(best.a, best.b, (best.dir + 1) % 4),
        r3 = wallDist(best.a, best.b, (best.dir + 3) % 4);
      const side = r1 >= r3 ? (best.dir + 1) % 4 : (best.dir + 3) % 4;
      let L = Math.max(
        2,
        Math.min(
          MAXL,
          ((de - 4) / DIV) | 0,
          wallDist(best.a, best.b, best.dir) - 1,
        ),
      );
      let Wd = Math.max(2, Math.min(L + 2, Math.max(r1, r3) - 1));
      const legs = [
        [best.dir, L],
        [side, Wd],
      ];
      let step = 1;
      plan = {
        ret: false,
        dirNow() {
          let s = step,
            li = 0;
          while (li < legs.length && s >= legs[li][1]) {
            s -= legs[li][1];
            li++;
          }
          if (li >= legs.length) {
            this.ret = true;
            return -1;
          }
          return legs[li][0];
        },
        adv() {
          step++;
        },
      };
    } else if (plan && best.dir === plan.dirNow()) plan.adv();
    else if (plan && me.out && !best.home) plan.ret = true;
    return best.dir;
  };
}

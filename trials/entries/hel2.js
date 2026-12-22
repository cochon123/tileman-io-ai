const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const INF = 1000000;

export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H;

  // Preallocated per-match buffers (no global state, minimal GC)
  const eDist = new Int32Array(N);
  const eStamp = new Int32Array(N);
  const eQ = new Int32Array(N);
  const eDanger1 = new Int32Array(N);

  const myDist = new Int32Array(N);
  const myStamp = new Int32Array(N);
  const myQ = new Int32Array(N);
  const myFirst = new Int8Array(N);

  const rDist = new Int32Array(N);
  const rStamp = new Int32Array(N);
  const rQ = new Int32Array(N);

  const hDist = new Int32Array(N);
  const hStamp = new Int32Array(N);
  const hQ = new Int32Array(N);

  const bDist = new Int32Array(N);
  const bStamp = new Int32Array(N);
  const bQ = new Int32Array(N);

  const myTrail = new Int32Array(N);
  const enemyTrailCells = Array.from({ length: count + 1 }, () => []);
  const enemyById = new Array(count + 1);

  let stamp = 0;
  function nextStamp() {
    stamp++;
    if (stamp > 1000000000) {
      eStamp.fill(0);
      eDanger1.fill(0);
      myStamp.fill(0);
      rStamp.fill(0);
      hStamp.fill(0);
      bStamp.fill(0);
      stamp = 1;
    }
    return stamp;
  }

  let plan = null; // { idx, pts: [{x, y}, ...] }

  function inBounds(x, y) {
    return x >= 0 && y >= 0 && x < W && y < H;
  }

  return function decide({ me, players, owner, trail, tick }) {
    const { id: myId, x: mx, y: my, dir: md, out: myOut, area: myArea } = me;
    const remTicks = LIMIT - tick;

    // 1. Index alive players & scan trail once
    let aliveCount = 0;
    let maxEnemyArea = 0;
    let leaderId = 0;
    for (let i = 0; i < count; i++) {
      const p = players[i];
      enemyById[p.id] = p;
      enemyTrailCells[p.id].length = 0;
      if (p.alive) {
        aliveCount++;
        if (p.id !== myId && p.area > maxEnemyArea) {
          maxEnemyArea = p.area;
          leaderId = p.id;
        }
      }
    }

    let myTrailLen = 0;
    let anyEnemyOut = false;
    let tCx = 0, tCy = 0;
    for (let i = 0; i < N; i++) {
      const t = trail[i];
      if (t) {
        if (t === myId) {
          myTrail[myTrailLen++] = i;
          const tx = i % W;
          tCx += tx;
          tCy += (i - tx) / W;
        } else {
          const ep = enemyById[t];
          if (ep && ep.alive) {
            enemyTrailCells[t].push(i);
            anyEnemyOut = true;
          }
        }
      }
    }
    if (myTrailLen > 0) {
      tCx /= myTrailLen;
      tCy /= myTrailLen;
    }

    const isBehind = aliveCount >= 2 && myArea < maxEnemyArea * 0.98;
    const isFarAhead = aliveCount >= 2 && myArea > maxEnemyArea * 1.25 && remTicks < 140;
    // Dynamic aggression: smaller maps or behind -> leaner margin buffer when planning
    const smallMap = N <= 2600;
    const planBuf = isFarAhead ? 2 : (isBehind || smallMap) ? 0 : 1;

    // 2. Multi-source enemy BFS (exact step 1 respecting enemy non-reversal)
    const eS = nextStamp();
    const d1S = eS;
    let eHead = 0, eTail = 0;
    const MAX_EDIST = 26;

    for (let i = 0; i < count; i++) {
      const q = players[i];
      if (!q.alive || q.id === myId) continue;
      const qd = q.dir;
      for (let k = 0; k < 3; k++) {
        const nd = k === 0 ? qd : k === 1 ? (qd + 1) & 3 : (qd + 3) & 3;
        const nx = q.x + DX[nd], ny = q.y + DY[nd];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (walls[ni]) continue;
        eDanger1[ni] = d1S;
        // Enemies hitting their own trail die on tick+1, so can't continue past it
        if (trail[ni] === q.id) continue;
        if (eStamp[ni] !== eS) {
          eStamp[ni] = eS;
          eDist[ni] = 1;
          eQ[eTail++] = ni;
        }
      }
    }

    while (eHead < eTail) {
      const u = eQ[eHead++];
      const du = eDist[u];
      if (du >= MAX_EDIST) break;
      const nd = du + 1;
      const ux = u % W;
      if (ux > 0) {
        const v = u - 1;
        if (!walls[v] && eStamp[v] !== eS) { eStamp[v] = eS; eDist[v] = nd; eQ[eTail++] = v; }
      }
      if (ux < W - 1) {
        const v = u + 1;
        if (!walls[v] && eStamp[v] !== eS) { eStamp[v] = eS; eDist[v] = nd; eQ[eTail++] = v; }
      }
      if (u >= W) {
        const v = u - W;
        if (!walls[v] && eStamp[v] !== eS) { eStamp[v] = eS; eDist[v] = nd; eQ[eTail++] = v; }
      }
      if (u < N - W) {
        const v = u + W;
        if (!walls[v] && eStamp[v] !== eS) { eStamp[v] = eS; eDist[v] = nd; eQ[eTail++] = v; }
      }
    }

    function getEDist(idx) {
      return eStamp[idx] === eS ? eDist[idx] : INF;
    }

    let minEnemyTrailDist = INF;
    for (let i = 0; i < myTrailLen; i++) {
      const d = getEDist(myTrail[i]);
      if (d < minEnemyTrailDist) minEnemyTrailDist = d;
    }

    // Helper: check if a safe return path of length <= maxK exists with margin >= reqM
    // Strict theorem: closing at tick t+1+k is guaranteed safe with margin >= reqM iff:
    //   minEnemyTrailDist >= k + 1 + reqM,
    //   eDist[ni] >= k + 1 + reqM,
    //   every intermediate non-home cell c has eDist[c] >= k + 1 + reqM,
    //   and closing home cell h has eDist[h] !== k + 1.
    function hasSafeReturn(ni, rev, reqM, maxK) {
      const baseE = Math.min(minEnemyTrailDist, getEDist(ni));
      const reqE = maxK + 1 + reqM;
      if (baseE < reqE) return false;
      const sS = nextStamp();
      let sh = 0, st = 0;
      rStamp[ni] = sS;
      rDist[ni] = 0;
      rQ[st++] = ni;
      while (sh < st) {
        const u = rQ[sh++];
        const du = rDist[u];
        if (du >= maxK) break;
        const ux = u % W, uy = (u - ux) / W;
        const nd = du + 1;
        for (let d = 0; d < 4; d++) {
          if (du === 0 && d === rev) continue;
          const vx = ux + DX[d], vy = uy + DY[d];
          if (vx < 0 || vy < 0 || vx >= W || vy >= H) continue;
          const v = vy * W + vx;
          if (walls[v] || trail[v] === myId) continue;
          const vE = getEDist(v);
          if (owner[v] === myId) {
            if (vE !== nd + 1) return true;
            continue;
          }
          if (vE < reqE) continue;
          if (rStamp[v] !== sS) {
            rStamp[v] = sS;
            rDist[v] = nd;
            rQ[st++] = v;
          }
        }
      }
      return false;
    }

    // Exact evaluation of return path from (nx, ny) moving in dir
    function evalReturn(nx, ny, dir, isOnHome) {
      const ni = ny * W + nx;
      if (isOnHome) {
        if (myTrailLen === 0) return { rawDist: 0, safeMargin: INF };
        return { rawDist: 0, safeMargin: minEnemyTrailDist - 1 };
      }
      const niE = getEDist(ni);
      const rev = (dir + 2) & 3;
      const rS = nextStamp();
      let head = 0, tail = 0;
      rStamp[ni] = rS;
      rDist[ni] = 0;
      rQ[tail++] = ni;
      let rawDist = INF;
      const MAX_R = 42;

      while (head < tail) {
        const u = rQ[head++];
        const du = rDist[u];
        if (du >= MAX_R) break;
        const ux = u % W, uy = (u - ux) / W;
        const nd = du + 1;
        for (let d = 0; d < 4; d++) {
          if (du === 0 && d === rev) continue;
          const vx = ux + DX[d], vy = uy + DY[d];
          if (vx < 0 || vy < 0 || vx >= W || vy >= H) continue;
          const v = vy * W + vx;
          if (walls[v] || trail[v] === myId) continue;
          if (owner[v] === myId) {
            rawDist = nd;
            break;
          }
          if (rStamp[v] !== rS) {
            rStamp[v] = rS;
            rDist[v] = nd;
            rQ[tail++] = v;
          }
        }
        if (rawDist < INF) break;
      }

      if (rawDist === INF) return { rawDist: INF, safeMargin: -INF };

      const baseE = Math.min(minEnemyTrailDist, niE);
      const upperM = baseE - (rawDist + 1);
      if (upperM <= 0) return { rawDist, safeMargin: upperM };

      // Verify exact path safety against intercepts/cutoffs for key margins!
      // Check from high margin down (cap check at 5 since >=5 is plenty safe)
      const capCheck = Math.min(upperM, 5);
      for (let m = capCheck; m >= 1; m--) {
        // Allow small detour (+1 or +2) if it maintains margin m
        const maxK = Math.min(rawDist + 2, baseE - 1 - m, MAX_R);
        if (maxK < rawDist) continue;
        if (hasSafeReturn(ni, rev, m, maxK)) {
          return { rawDist, safeMargin: m === capCheck && upperM > 5 ? upperM : m };
        }
      }
      return { rawDist, safeMargin: 0 };
    }

    // Count safe exit neighbors from (x, y) to avoid walking into dead-end corners
    function openNeighbors(x, y, enterDir) {
      const rev = (enterDir + 2) & 3;
      let cnt = 0;
      for (let d = 0; d < 4; d++) {
        if (d === rev) continue;
        const vx = x + DX[d], vy = y + DY[d];
        if (vx < 0 || vy < 0 || vx >= W || vy >= H) continue;
        const vi = vy * W + vx;
        if (!walls[vi] && trail[vi] !== myId) cnt++;
      }
      return cnt;
    }

    // 3. Evaluate the 3 effective candidate moves
    const dirs = [md, (md + 1) & 3, (md + 3) & 3];
    const cands = [];
    for (let k = 0; k < 3; k++) {
      const dir = dirs[k];
      const nx = mx + DX[dir], ny = my + DY[dir];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (walls[ni] || trail[ni] === myId) continue;
      const isHome = owner[ni] === myId;
      const isKill = trail[ni] !== 0 && trail[ni] !== myId;
      const headOn = eDanger1[ni] === d1S;
      const ret = evalReturn(nx, ny, dir, isHome);
      cands.push({
        dir, nx, ny, ni, isHome, isKill, headOn,
        rawDist: ret.rawDist,
        safeMargin: ret.safeMargin,
        eDistNi: getEDist(ni),
        open: openNeighbors(nx, ny, dir),
      });
    }

    if (cands.length === 0) return md;
    if (cands.length === 1) { plan = null; return cands[0].dir; }

    const nonHeadOn = cands.filter(c => !c.headOn);
    const pool0 = nonHeadOn.length ? nonHeadOn : cands;
    const nonTrap = pool0.filter(c => c.rawDist < INF);
    const legal = nonTrap.length ? nonTrap : pool0;

    // 4. Priority 1: Immediate guaranteed free kill (safe & non-head-on)
    const kills = legal.filter(c => c.isKill);
    if (kills.length) {
      kills.sort((a, b) => (b.safeMargin - a.safeMargin) || (a.rawDist - b.rawDist));
      const bestK = kills[0];
      if (bestK.safeMargin >= 1 || (bestK.isHome && minEnemyTrailDist > 1)) {
        plan = null;
        return bestK.dir;
      }
      if (myTrailLen === 0 && bestK.safeMargin >= 0 && !bestK.headOn) {
        plan = null;
        return bestK.dir;
      }
    }

    // 5. Priority 2: Timeout closing! Must bank trail before tick === LIMIT
    if (myOut > 0 && legal.some(c => c.rawDist + 2 >= remTicks)) {
      const closing = legal.filter(c => c.safeMargin >= 1);
      const cp = closing.length ? closing : legal;
      cp.sort((a, b) => (a.rawDist - b.rawDist) || (b.safeMargin - a.safeMargin));
      if (cp[0].rawDist <= remTicks) {
        plan = null;
        return cp[0].dir;
      }
    }

    // 6. Priority 3: Exact safety survival check when outside home
    const safeMoves = legal.filter(c => c.safeMargin >= 1);
    const verySafeMoves = legal.filter(c => c.safeMargin >= 2);

    if (myOut > 0) {
      let maxMargin = -INF;
      for (let i = 0; i < legal.length; i++) {
        if (legal[i].safeMargin > maxMargin) maxMargin = legal[i].safeMargin;
      }
      const closingMove = legal.find(c => c.isHome);
      if (closingMove && closingMove.safeMargin >= 1 && (maxMargin <= 1 || minEnemyTrailDist <= 3 || remTicks <= 4)) {
        plan = null;
        return closingMove.dir;
      }
      if (maxMargin <= 1) {
        plan = null;
        legal.sort((a, b) => (b.safeMargin - a.safeMargin) || (a.rawDist - b.rawDist) || (b.eDistNi - a.eDistNi));
        return legal[0].dir;
      }
    }

    // 7. Priority 4: Hunting overextended enemies (guaranteed trail cut or safe pressure)
    const huntPool = myOut > 0 ? verySafeMoves : legal.filter(c => c.safeMargin >= 2);
    if (anyEnemyOut && huntPool.length > 0 && remTicks > 6) {
      const mS = nextStamp();
      let mh = 0, mt = 0;
      const MAX_MYDIST = myOut > 0 ? 12 : 20;
      for (let i = 0; i < huntPool.length; i++) {
        const c = huntPool[i];
        if (myStamp[c.ni] !== mS) {
          myStamp[c.ni] = mS;
          myDist[c.ni] = 1;
          myFirst[c.ni] = c.dir;
          myQ[mt++] = c.ni;
        }
      }
      while (mh < mt) {
        const u = myQ[mh++];
        const du = myDist[u];
        if (du >= MAX_MYDIST) break;
        const ux = u % W;
        const nd = du + 1;
        const fd = myFirst[u];
        if (ux > 0) {
          const v = u - 1;
          if (!walls[v] && trail[v] !== myId && myStamp[v] !== mS) {
            myStamp[v] = mS; myDist[v] = nd; myFirst[v] = fd; myQ[mt++] = v;
          }
        }
        if (ux < W - 1) {
          const v = u + 1;
          if (!walls[v] && trail[v] !== myId && myStamp[v] !== mS) {
            myStamp[v] = mS; myDist[v] = nd; myFirst[v] = fd; myQ[mt++] = v;
          }
        }
        if (u >= W) {
          const v = u - W;
          if (!walls[v] && trail[v] !== myId && myStamp[v] !== mS) {
            myStamp[v] = mS; myDist[v] = nd; myFirst[v] = fd; myQ[mt++] = v;
          }
        }
        if (u < N - W) {
          const v = u + W;
          if (!walls[v] && trail[v] !== myId && myStamp[v] !== mS) {
            myStamp[v] = mS; myDist[v] = nd; myFirst[v] = fd; myQ[mt++] = v;
          }
        }
      }

      let bestHunt = -1;
      let bestHuntScore = -INF;
      for (let i = 0; i < count; i++) {
        const q = players[i];
        if (!q.alive || q.id === myId || q.out === 0) continue;
        const tCells = enemyTrailCells[q.id];
        if (!tCells.length) continue;
        let minD = INF, targetDir = -1;
        for (let j = 0; j < tCells.length; j++) {
          const tc = tCells[j];
          if (myStamp[tc] === mS && myDist[tc] < minD) {
            minD = myDist[tc];
            targetDir = myFirst[tc];
          }
        }
        if (minD === INF || minD > MAX_MYDIST) continue;
        const cand = huntPool.find(c => c.dir === targetDir);
        if (!cand) continue;
        if (myOut > 0 && cand.safeMargin < 3 && minD > 2) continue;

        const hS = nextStamp();
        let hh = 0, ht = 0;
        const qi = q.y * W + q.x;
        let qHome = INF;
        const cap = minD + 3;
        hStamp[qi] = hS;
        hDist[qi] = 0;
        hQ[ht++] = qi;
        while (hh < ht) {
          const u = hQ[hh++];
          const du = hDist[u];
          if (du >= cap) break;
          const ux = u % W, uy = (u - ux) / W;
          const nd = du + 1;
          for (let d = 0; d < 4; d++) {
            if (du === 0 && d === ((q.dir + 2) & 3)) continue;
            const vx = ux + DX[d], vy = uy + DY[d];
            if (vx < 0 || vy < 0 || vx >= W || vy >= H) continue;
            const v = vy * W + vx;
            if (walls[v] || trail[v] === q.id) continue;
            if (owner[v] === q.id) { qHome = nd; break; }
            if (hStamp[v] !== hS) { hStamp[v] = hS; hDist[v] = nd; hQ[ht++] = v; }
          }
          if (qHome < INF) break;
        }

        const isGuaranteed = minD <= qHome;
        // Also safely pressure overextended enemies when we are at home and close
        const isPressure = myOut === 0 && minD <= qHome + 1 && minD <= 8 && cand.safeMargin >= 4 && !isFarAhead;
        if (isGuaranteed || isPressure) {
          const leaderBonus = q.id === leaderId ? 60 : 0;
          const sc = (isGuaranteed ? 1000 : 400) - minD * 20 + (qHome - minD) * 18 + leaderBonus + Math.min(40, q.area * 0.04);
          if (sc > bestHuntScore) {
            bestHuntScore = sc;
            bestHunt = targetDir;
          }
        }
      }
      if (bestHunt !== -1) {
        plan = null;
        return bestHunt;
      }
    }

    const activePool = verySafeMoves.length ? verySafeMoves : (safeMoves.length ? safeMoves : legal);

    // 8. Priority 5: Follow active planned loop if safe and still productive
    if (plan && myOut > 0) {
      while (plan.idx < plan.pts.length && mx === plan.pts[plan.idx].x && my === plan.pts[plan.idx].y) {
        plan.idx++;
      }
      if (plan.idx < plan.pts.length) {
        const tgt = plan.pts[plan.idx];
        const tdx = Math.sign(tgt.x - mx);
        const tdy = Math.sign(tgt.y - my);
        let wantDir = -1;
        if (tdx === 1 && tdy === 0) wantDir = 1;
        else if (tdx === -1 && tdy === 0) wantDir = 3;
        else if (tdx === 0 && tdy === 1) wantDir = 2;
        else if (tdx === 0 && tdy === -1) wantDir = 0;
        if (wantDir !== -1) {
          const match = activePool.find(c => c.dir === wantDir && c.safeMargin >= 2);
          if (match && match.rawDist + 3 < remTicks) {
            return match.dir;
          }
        }
      }
      plan = null;
    }

    // 9. Outside home without a valid plan:
    // If very safe and short trail, opportunistically steer toward a rich extension before closing!
    if (myOut > 0) {
      const canExtend = myOut < 10 && remTicks > 18 && !isFarAhead &&
        activePool.some(c => !c.isHome && c.safeMargin >= 4 && c.open >= 2);
      if (canExtend) {
        // Score non-home extensions that stay far from own trail centroid and capture rich space
        let bestExt = null;
        let bestExtSc = -INF;
        for (let i = 0; i < activePool.length; i++) {
          const c = activePool[i];
          if (c.isHome || c.safeMargin < 4 || c.open < 2 || c.rawDist + 5 >= remTicks) continue;
          const o = owner[c.ni];
          if (o === myId) continue;
          // Local 3x3 richness around c
          let rich = 0;
          for (let oy = Math.max(0, c.ny - 2); oy <= Math.min(H - 1, c.ny + 2); oy++) {
            const row = oy * W;
            for (let ox = Math.max(0, c.nx - 2); ox <= Math.min(W - 1, c.nx + 2); ox++) {
              const oo = owner[row + ox];
              if (oo !== myId && !walls[row + ox]) rich += oo === leaderId ? 2 : (oo ? 1.5 : 1);
            }
          }
          // Prefer moving perpendicular/outward from trail centroid to bulge area
          const centDist = Math.abs(c.nx - tCx) + Math.abs(c.ny - tCy);
          const sc = rich * 0.4 + Math.min(centDist, 8) * 0.8 + Math.min(c.safeMargin, 8) * 0.6 - c.rawDist * 0.7;
          if (sc > bestExtSc) {
            bestExtSc = sc;
            bestExt = c;
          }
        }
        if (bestExt && bestExtSc > 8.5) {
          return bestExt.dir;
        }
      }

      // Close cleanly: prefer home directly if safe & urgent, else shortest safe path curving outside trail
      const closeChoices = activePool.slice();
      closeChoices.sort((a, b) => {
        if (a.isHome !== b.isHome) return b.isHome - a.isHome;
        if (a.rawDist !== b.rawDist) return a.rawDist - b.rawDist;
        // Tie-break: richer non-owned cell & further from trail centroid to scoop extra cells
        const ao = owner[a.ni], bo = owner[b.ni];
        const av = (ao === leaderId ? 2 : ao && ao !== myId ? 1.5 : ao === 0 ? 1 : 0);
        const bv = (bo === leaderId ? 2 : bo && bo !== myId ? 1.5 : bo === 0 ? 1 : 0);
        if (av !== bv) return bv - av;
        const ad = Math.abs(a.nx - tCx) + Math.abs(a.ny - tCy);
        const bd = Math.abs(b.nx - tCx) + Math.abs(b.ny - tCy);
        return (bd - ad) || (b.safeMargin - a.safeMargin);
      });
      return closeChoices[0].dir;
    }

    // 10. At HOME (myOut === 0): Plan the highest-efficiency safe rectangular/strip loop!
    const outCands = activePool.filter(c => !c.isHome && c.safeMargin >= 2);

    if (outCands.length > 0 && remTicks >= 6) {
      let bestLoopScore = -INF;
      let bestLoopDir = -1;
      let bestLoopPlan = null;

      let maxLocalE = 0;
      for (let i = 0; i < outCands.length; i++) {
        if (outCands[i].eDistNi > maxLocalE) maxLocalE = outCands[i].eDistNi;
      }

      const dCandidates = [1, 2, 3, 4, 5, 6, 8];
      const wCandidates = [2, 3, 4, 5, 6, 8, 10, 12];
      const hardEdgeCap = Math.min(26, remTicks - 2);

      for (let ci = 0; ci < outCands.length; ci++) {
        const c = outCands[ci];
        const outDir = c.dir;
        // Maximum loop perimeter allowed by enemy distance at launch cell
        const localMaxEdge = Math.min(hardEdgeCap, c.eDistNi - planBuf);
        if (localMaxEdge < 4) continue;

        for (let tIdx = 0; tIdx < 2; tIdx++) {
          const sweepDir = (outDir + (tIdx === 0 ? 1 : 3)) & 3;
          const backDir = (outDir + 2) & 3;

          for (let di = 0; di < dCandidates.length; di++) {
            const dLen = dCandidates[di];
            if (dLen * 2 + 2 > localMaxEdge) break;

            // Pre-trace Leg 1
            let blocked1 = false;
            let minE1 = INF;
            let hitHome1 = false;
            let c1x = mx, c1y = my;
            for (let s = 1; s <= dLen; s++) {
              const px = mx + DX[outDir] * s, py = my + DY[outDir] * s;
              if (!inBounds(px, py)) { blocked1 = true; break; }
              const pi = py * W + px;
              if (walls[pi] || trail[pi] === myId) { blocked1 = true; break; }
              const pe = getEDist(pi);
              if (pe < minE1) minE1 = pe;
              c1x = px; c1y = py;
              if (owner[pi] === myId) { hitHome1 = true; break; }
            }
            if (blocked1 || hitHome1) continue;
            if (minE1 < dLen + 2 + planBuf) continue;

            for (let wi = 0; wi < wCandidates.length; wi++) {
              const wLen = wCandidates[wi];
              if (dLen * 2 + wLen > localMaxEdge + 2) break;

              // Leg 2: c1 -> c2 (allow early hitHome on concave pockets!)
              let blocked2 = false;
              let minEdgeE = minE1;
              let edgeLen = dLen;
              let hitHome = false;
              let c2x = c1x, c2y = c1y;
              let b3x = c1x, b3y = c1y;
              let usedLeg2 = 0;
              for (let s = 1; s <= wLen; s++) {
                const px = c1x + DX[sweepDir] * s, py = c1y + DY[sweepDir] * s;
                if (!inBounds(px, py)) { blocked2 = true; break; }
                const pi = py * W + px;
                if (walls[pi] || trail[pi] === myId) { blocked2 = true; break; }
                edgeLen++;
                usedLeg2 = s;
                const pe = getEDist(pi);
                if (pe < minEdgeE) minEdgeE = pe;
                c2x = px; c2y = py;
                if (owner[pi] === myId) {
                  hitHome = true;
                  b3x = px; b3y = py;
                  break;
                }
              }
              if (blocked2) break; // longer wLen will also hit same wall/OOB
              if (edgeLen > hardEdgeCap) break;

              // Leg 3: c2 -> home along backDir (if not already closed on Leg 2)
              if (!hitHome) {
                let blocked3 = false;
                for (let s = 1; s <= dLen + 2; s++) {
                  const px = c2x + DX[backDir] * s, py = c2y + DY[backDir] * s;
                  if (!inBounds(px, py)) { blocked3 = true; break; }
                  const pi = py * W + px;
                  if (walls[pi] || trail[pi] === myId) { blocked3 = true; break; }
                  edgeLen++;
                  const pe = getEDist(pi);
                  if (pe < minEdgeE) minEdgeE = pe;
                  if (owner[pi] === myId) {
                    hitHome = true;
                    b3x = px; b3y = py;
                    break;
                  }
                }
                if (blocked3 || !hitHome) continue;
              }

              // Exact safety check: enemy cannot reach ANY cell on the loop before or on close tick!
              if (edgeLen > hardEdgeCap) continue;
              if (minEdgeE < edgeLen + 1 + planBuf) continue;

              // Score interior value (exact for small bboxes, stride 2 for huge)
              const x0 = Math.min(mx, c1x, c2x, b3x), x1 = Math.max(mx, c1x, c2x, b3x);
              const y0 = Math.min(my, c1y, c2y, b3y), y1 = Math.max(my, c1y, c2y, b3y);
              const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
              const step = bw * bh > 80 ? 2 : 1;
              const wt = step * step;
              let val = 0;
              for (let py = y0; py <= y1; py += step) {
                const row = py * W;
                for (let px = x0; px <= x1; px += step) {
                  const o = owner[row + px];
                  if (o !== myId && !walls[row + px]) {
                    val += o === leaderId ? 2.1 * wt : o !== 0 ? 1.65 * wt : wt;
                  }
                }
              }
              if (val <= 0) continue;

              const eff = val / edgeLen;
              // Slightly favor larger captures, clean margins, and closing along the frontier
              const slack = Math.min(6, (minEdgeE - edgeLen - 1) * 0.35);
              // Bonus for open neighbors at launch (avoid notch traps)
              const openBonus = c.open >= 2 ? 0.5 : -4;
              const sc = eff * 12 + Math.min(10, val * 0.14) + slack + openBonus + rng() * 0.01;
              if (sc > bestLoopScore) {
                bestLoopScore = sc;
                bestLoopDir = outDir;
                bestLoopPlan = {
                  idx: 0,
                  pts: usedLeg2 < wLen && hitHome && b3x === c2x && b3y === c2y
                    ? [{ x: c1x, y: c1y }, { x: b3x, y: b3y }]
                    : [{ x: c1x, y: c1y }, { x: c2x, y: c2y }, { x: b3x, y: b3y }],
                };
              }
              if (hitHome && usedLeg2 < wLen) break; // already hit home early
            }
          }
        }
      }

      if (bestLoopPlan !== null) {
        // Also check: if the best loop here is super tiny (eff < 1.1) and we're safe at home,
        // still take it if no better quick step exists — otherwise launch!
        plan = bestLoopPlan;
        return bestLoopDir;
      }

      // Quick safe nibble if enemy is too close for a 2x2 loop
      outCands.sort((a, b) => {
        if (a.open !== b.open && (a.open < 2 || b.open < 2)) return b.open - a.open;
        const ao = owner[a.ni], bo = owner[b.ni];
        const av = ao === leaderId ? 2 : ao ? 1.5 : 1;
        const bv = bo === leaderId ? 2 : bo ? 1.5 : 1;
        return (b.safeMargin - a.safeMargin) || (bv - av) || (a.rawDist - b.rawDist);
      });
      if (outCands[0].safeMargin >= 2 && outCands[0].open >= 2) {
        return outCands[0].dir;
      }
    }

    // 11. Inside home: BFS to the NEAREST safe border cell (heavily penalize wasted transit!)
    const bS = nextStamp();
    let bh = 0, bt = 0;
    for (let i = 0; i < activePool.length; i++) {
      const c = activePool[i];
      if (bStamp[c.ni] !== bS) {
        bStamp[c.ni] = bS;
        bDist[c.ni] = 1;
        myFirst[c.ni] = c.dir;
        bQ[bt++] = c.ni;
      }
    }
    let bestBorderScore = -INF;
    let bestBorderDir = activePool[0].dir;
    let found = 0;
    const MAX_BDIST = 45;

    while (bh < bt) {
      const u = bQ[bh++];
      const du = bDist[u];
      if (du >= MAX_BDIST) break;
      if (found >= 20 && du > 8) break;
      const ux = u % W, uy = (u - ux) / W;
      const fd = myFirst[u];
      const nd = du + 1;
      for (let d = 0; d < 4; d++) {
        const vx = ux + DX[d], vy = uy + DY[d];
        if (vx < 0 || vy < 0 || vx >= W || vy >= H) continue;
        const v = vy * W + vx;
        if (walls[v]) continue;
        if (owner[v] !== myId) {
          const ve = getEDist(v);
          // Count nearby open cells to avoid dead-end walls
          let freeAround = 0;
          if (vx > 0 && !walls[v - 1]) freeAround++;
          if (vx < W - 1 && !walls[v + 1]) freeAround++;
          if (vy > 0 && !walls[v - W]) freeAround++;
          if (vy < H - 1 && !walls[v + W]) freeAround++;
          const o = owner[v];
          const landBonus = o === leaderId ? 4 : o !== 0 ? 2.5 : 1;
          const safeBonus = ve >= 7 ? Math.min(ve, 16) * 0.45 : -12 + ve * 1.1;
          // STRONG distance penalty so we stop wasting ticks walking inside our own land!
          const sc = safeBonus + landBonus + freeAround * 0.7 - du * 2.8 + rng() * 0.05;
          if (sc > bestBorderScore) {
            bestBorderScore = sc;
            bestBorderDir = fd;
          }
          found++;
          continue;
        }
        if (bStamp[v] !== bS) {
          bStamp[v] = bS;
          bDist[v] = nd;
          myFirst[v] = fd;
          bQ[bt++] = v;
        }
      }
    }

    plan = null;
    return bestBorderDir;
  };
}

export default function factory(rng, { W, H, LIMIT, count }) {
  const N = W * H;
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];
  const DSTEP = [-W, 1, W, -1];
  const INF = 30000;

  // Preallocated per-instance buffers (zero allocations per tick)
  const distHome = new Int16Array(N);
  const bfsQ = new Uint16Array(N);

  const inDist = new Int16Array(N);
  const inFirstDir = new Int8Array(N);
  const inQ = new Uint16Array(N);

  const dirSeen = new Uint32Array(4 * N);
  let dirStamp = 1;
  const heapCap = 4096;
  const heapNode = new Int32Array(heapCap);
  const heapG = new Int16Array(heapCap);
  const heapF = new Int16Array(heapCap);

  const myTrailX = new Int16Array(N);
  const myTrailY = new Int16Array(N);

  const otherTrailIdx = new Uint16Array(N);
  const otherTrailId = new Uint8Array(N);

  const enemyHomeDist = new Int16Array(count + 1);
  const eIdx = new Int16Array(count);
  const eX = new Int16Array(count);
  const eY = new Int16Array(count);
  const eDir = new Int8Array(count);
  const eOut = new Int16Array(count);
  const eArea = new Int32Array(count);

  const candDirs = new Int8Array(3);
  const candTHome = new Int16Array(3);
  const candMargin = new Int16Array(3);
  const candHeadOn = new Uint8Array(3);
  const candKill = new Uint8Array(3);
  const candScore = new Float64Array(3);

  // Persistent excursion state inside this instance's closure
  let lastOut = 0;
  let phase = 0; // 0 = inside, 1 = outward, 2 = orbit, 3 = return
  let spin = 1; // +1 or -1
  let outDir = 0;
  let targetD = 4;
  let targetW = 6;
  let sweepSteps = 0;
  let prevX = 0;
  let prevY = 0;
  let curTHome = 0;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function effEnemyDist(qx, qy, qdir, tx, ty) {
    const adx = tx > qx ? tx - qx : qx - tx;
    const ady = ty > qy ? ty - qy : qy - ty;
    let d = adx + ady;
    if (d === 0) return 0;
    // Check if target is strictly behind enemy heading (requires 2 turns = +2 steps)
    const vx = tx - qx;
    const vy = ty - qy;
    if (
      (qdir === 0 && vy > 0 && vx === 0) ||
      (qdir === 1 && vx < 0 && vy === 0) ||
      (qdir === 2 && vy < 0 && vx === 0) ||
      (qdir === 3 && vx > 0 && vy === 0)
    ) {
      d += 2;
    }
    return d;
  }

  function directedDistHome(
    startIdx,
    startDir,
    owner,
    trail,
    myId,
    allowSelfStart,
  ) {
    if (owner[startIdx] === myId) return 0;
    let h0 = distHome[startIdx];
    if (h0 < 0) {
      if (!allowSelfStart) return INF;
      h0 = 1;
    }

    dirStamp++;
    if (dirStamp >= 0x7fffffff) {
      dirSeen.fill(0);
      dirStamp = 1;
    }
    const stamp = dirStamp;

    let size = 1;
    heapNode[1] = (startIdx << 2) | startDir;
    heapG[1] = 0;
    heapF[1] = h0;

    let pops = 0;
    while (size > 0) {
      const u = heapNode[1];
      const g = heapG[1];

      // Pop min
      const lastU = heapNode[size];
      const lastG = heapG[size];
      const lastF = heapF[size];
      size--;
      if (size > 0) {
        let i = 1;
        while (true) {
          let left = i << 1;
          if (left > size) break;
          let right = left + 1;
          let smallest = left;
          if (right <= size && heapF[right] < heapF[left]) smallest = right;
          if (lastF <= heapF[smallest]) break;
          heapNode[i] = heapNode[smallest];
          heapG[i] = heapG[smallest];
          heapF[i] = heapF[smallest];
          i = smallest;
        }
        heapNode[i] = lastU;
        heapG[i] = lastG;
        heapF[i] = lastF;
      }

      if (dirSeen[u] === stamp) continue;
      dirSeen[u] = stamp;
      pops++;
      if (pops > 1200) {
        return h0 + 2;
      }

      const c = u >> 2;
      const d = u & 3;
      const cx = c % W;
      const cy = (c - cx) / W;
      const ng = g + 1;

      for (let t = 0; t < 3; t++) {
        const nd = t === 0 ? d : t === 1 ? (d + 1) & 3 : (d + 3) & 3;
        const nx = cx + DX[nd];
        const ny = cy + DY[nd];
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const nc = c + DSTEP[nd];
        if (owner[nc] === myId) return ng;
        if (trail[nc] === myId) continue;
        const nh = distHome[nc];
        if (nh < 0) continue;
        const nu = (nc << 2) | nd;
        if (dirSeen[nu] === stamp) continue;

        if (size + 1 < heapCap) {
          size++;
          let idx = size;
          const nf = ng + nh;
          while (idx > 1) {
            const parent = idx >> 1;
            if (heapF[parent] <= nf) break;
            heapNode[idx] = heapNode[parent];
            heapG[idx] = heapG[parent];
            heapF[idx] = heapF[parent];
            idx = parent;
          }
          heapNode[idx] = nu;
          heapG[idx] = ng;
          heapF[idx] = nf;
        }
      }
    }
    return INF;
  }

  function scanRaySpace(sx, sy, dir, maxLen, myId, owner, eCount) {
    let score = 0;
    let x = sx;
    let y = sy;
    let steps = 0;
    let hitWall = false;
    for (let s = 1; s <= maxLen; s++) {
      x += DX[dir];
      y += DY[dir];
      if (x < 0 || x >= W || y < 0 || y >= H) {
        hitWall = true;
        break;
      }
      const idx = y * W + x;
      const ow = owner[idx];
      if (ow === myId) break;
      steps++;
      let localVal = ow === 0 ? 1.0 : 1.45;
      // Discount if near an enemy head
      for (let k = 0; k < eCount; k++) {
        const md =
          (x > eX[k] ? x - eX[k] : eX[k] - x) +
          (y > eY[k] ? y - eY[k] : eY[k] - y);
        if (md <= s + 1) {
          localVal *= 0.25;
          break;
        }
      }
      score += localVal;
    }
    return { score, steps, hitWall };
  }

  return function move({ me, players, owner, trail, tick }) {
    const myId = me.id;
    const mx = me.x;
    const my = me.y;
    const mdir = me.dir;
    const myIdx = my * W + mx;
    const ticksLeft = LIMIT - tick;

    // Collect alive enemies
    let eCount = 0;
    let aliveCount = 1;
    let leaderArea = me.area;
    for (let i = 0; i <= count; i++) enemyHomeDist[i] = INF;

    for (let i = 0; i < count; i++) {
      const p = players[i];
      if (!p.alive || p.id === myId) continue;
      aliveCount++;
      if (p.area > leaderArea) leaderArea = p.area;
      eIdx[eCount] = p.id;
      eX[eCount] = p.x;
      eY[eCount] = p.y;
      eDir[eCount] = p.dir;
      eOut[eCount] = p.out;
      eArea[eCount] = p.area;
      eCount++;
    }

    // Single linear scan of the grid: distHome seeds, enemyHomeDist, trail lists
    distHome.fill(-1);
    let qHead = 0;
    let qTail = 0;
    let myTrailLen = 0;
    let otherTrailLen = 0;

    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        const ow = owner[i];
        if (ow === myId) {
          distHome[i] = 0;
          // Border owned cell check
          if (
            (x > 0 && owner[i - 1] !== myId && trail[i - 1] !== myId) ||
            (x + 1 < W && owner[i + 1] !== myId && trail[i + 1] !== myId) ||
            (y > 0 && owner[i - W] !== myId && trail[i - W] !== myId) ||
            (y + 1 < H && owner[i + W] !== myId && trail[i + W] !== myId)
          ) {
            bfsQ[qTail++] = i;
          }
        } else if (ow > 0) {
          const qp = players[ow - 1];
          if (qp.alive && qp.out > 0) {
            const md =
              (x > qp.x ? x - qp.x : qp.x - x) +
              (y > qp.y ? y - qp.y : qp.y - y);
            if (md < enemyHomeDist[ow]) enemyHomeDist[ow] = md;
          }
        }

        const tr = trail[i];
        if (tr > 0) {
          if (tr === myId) {
            myTrailX[myTrailLen] = x;
            myTrailY[myTrailLen] = y;
            myTrailLen++;
          } else {
            otherTrailIdx[otherTrailLen] = i;
            otherTrailId[otherTrailLen] = tr;
            otherTrailLen++;
          }
        }
      }
    }

    // Multi-source BFS for distHome (bounded radius with fallback if head neighbors unreached)
    const maxBfsDist =
      me.out === 0 ? 14 : Math.min(48, Math.max(24, me.out + 16));
    while (qHead < qTail) {
      const c = bfsQ[qHead];
      const cd = distHome[c];
      if (cd >= maxBfsDist) break;
      qHead++;
      const nd = cd + 1;
      const cx = c % W;
      const cy = (c - cx) / W;
      if (cx > 0) {
        const nc = c - 1;
        if (distHome[nc] === -1 && trail[nc] !== myId) {
          distHome[nc] = nd;
          bfsQ[qTail++] = nc;
        }
      }
      if (cx + 1 < W) {
        const nc = c + 1;
        if (distHome[nc] === -1 && trail[nc] !== myId) {
          distHome[nc] = nd;
          bfsQ[qTail++] = nc;
        }
      }
      if (cy > 0) {
        const nc = c - W;
        if (distHome[nc] === -1 && trail[nc] !== myId) {
          distHome[nc] = nd;
          bfsQ[qTail++] = nc;
        }
      }
      if (cy + 1 < H) {
        const nc = c + W;
        if (distHome[nc] === -1 && trail[nc] !== myId) {
          distHome[nc] = nd;
          bfsQ[qTail++] = nc;
        }
      }
    }

    // If outside and all head neighbors are unreached (e.g., nearby land stolen), continue uncapped BFS
    if (me.out > 0 && qHead < qTail) {
      let headReachable = false;
      if (mx > 0 && distHome[myIdx - 1] >= 0) headReachable = true;
      else if (mx + 1 < W && distHome[myIdx + 1] >= 0) headReachable = true;
      else if (my > 0 && distHome[myIdx - W] >= 0) headReachable = true;
      else if (my + 1 < H && distHome[myIdx + W] >= 0) headReachable = true;

      if (!headReachable) {
        while (qHead < qTail) {
          const c = bfsQ[qHead++];
          const nd = distHome[c] + 1;
          const cx = c % W;
          const cy = (c - cx) / W;
          if (cx > 0) {
            const nc = c - 1;
            if (distHome[nc] === -1 && trail[nc] !== myId) {
              distHome[nc] = nd;
              bfsQ[qTail++] = nc;
            }
          }
          if (cx + 1 < W) {
            const nc = c + 1;
            if (distHome[nc] === -1 && trail[nc] !== myId) {
              distHome[nc] = nd;
              bfsQ[qTail++] = nc;
            }
          }
          if (cy > 0) {
            const nc = c - W;
            if (distHome[nc] === -1 && trail[nc] !== myId) {
              distHome[nc] = nd;
              bfsQ[qTail++] = nc;
            }
          }
          if (cy + 1 < H) {
            const nc = c + W;
            if (distHome[nc] === -1 && trail[nc] !== myId) {
              distHome[nc] = nd;
              bfsQ[qTail++] = nc;
            }
          }
        }
      }
    }

    // Candidate 3 legal directions
    candDirs[0] = mdir;
    candDirs[1] = (mdir + 1) & 3;
    candDirs[2] = (mdir + 3) & 3;

    // Precompute nearest enemy distance to head
    let headEnemyDist = INF;
    for (let k = 0; k < eCount; k++) {
      const d = effEnemyDist(eX[k], eY[k], eDir[k], mx, my);
      if (d < headEnemyDist) headEnemyDist = d;
    }

    // Update persistent excursion state
    if (me.out === 0) {
      lastOut = 0;
      phase = 0;
      sweepSteps = 0;
      curTHome = 0;
    } else {
      if (lastOut === 0) {
        // Just stepped outside on the previous tick!
        phase = 1;
        outDir = mdir;
        sweepSteps = 0;

        // Choose spin (+1 right or -1 left relative to outDir), avoiding nearby enemies
        const rightDir = (outDir + 1) & 3;
        const leftDir = (outDir + 3) & 3;
        const rRay = scanRaySpace(mx, my, rightDir, 15, myId, owner, eCount);
        const lRay = scanRaySpace(mx, my, leftDir, 15, myId, owner, eCount);
        let rEnemyPen = 0;
        let lEnemyPen = 0;
        const rx = mx + DX[rightDir] * 4;
        const ry = my + DY[rightDir] * 4;
        const lx = mx + DX[leftDir] * 4;
        const ly = my + DY[leftDir] * 4;
        for (let k = 0; k < eCount; k++) {
          const dr =
            (rx > eX[k] ? rx - eX[k] : eX[k] - rx) +
            (ry > eY[k] ? ry - eY[k] : eY[k] - ry);
          const dl =
            (lx > eX[k] ? lx - eX[k] : eX[k] - lx) +
            (ly > eY[k] ? ly - eY[k] : eY[k] - ly);
          if (dr < 18) rEnemyPen += (18 - dr) * 2.2;
          if (dl < 18) lEnemyPen += (18 - dl) * 2.2;
        }
        spin = rRay.score - rEnemyPen >= lRay.score - lEnemyPen ? 1 : -1;

        // Compute adaptive targetD and targetW
        const avgSpace = N / Math.max(2, aliveCount);
        let baseD = Math.round(Math.sqrt(avgSpace) * 0.22);
        baseD = clamp(baseD, 3, 9);

        // Adapt to lead/deficit in mid-late game
        if (
          tick > LIMIT * 0.78 &&
          me.area > leaderArea * 1.5 &&
          aliveCount >= 2
        ) {
          baseD = Math.min(baseD, 4);
        } else if (tick > LIMIT * 0.55) {
          if (me.area > leaderArea * 1.35 && aliveCount >= 3) {
            baseD = Math.max(3, baseD - 1);
          } else if (me.area < leaderArea * 0.95) {
            baseD = Math.min(10, baseD + 1);
          }
        }

        // Cap by nearest enemy distance and remaining ticks
        const safeCap = Math.max(2, Math.floor((headEnemyDist - 4) * 0.45));
        const timeCap = Math.max(2, Math.floor((ticksLeft - 3) * 0.35));
        targetD = clamp(baseD, 2, Math.min(safeCap, timeCap));
        targetW = clamp(Math.round(targetD * 1.6), 4, 16);
        if (tick > LIMIT * 0.78 && me.area > leaderArea * 1.5) {
          targetW = Math.min(targetW, 7);
        }
      }
      lastOut = me.out;
      curTHome = directedDistHome(myIdx, mdir, owner, trail, myId, true);
    }

    // Evaluate all 3 candidate moves for safety, T_home, headOn, immediate kills
    for (let t = 0; t < 3; t++) {
      const d = candDirs[t];
      const nx = mx + DX[d];
      const ny = my + DY[d];
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) {
        candTHome[t] = INF;
        candMargin[t] = -INF;
        candHeadOn[t] = 0;
        candKill[t] = 0;
        candScore[t] = -1e9;
        continue;
      }
      const ni = ny * W + nx;
      if (trail[ni] === myId) {
        candTHome[t] = INF;
        candMargin[t] = -INF;
        candHeadOn[t] = 0;
        candKill[t] = 0;
        candScore[t] = -1e9;
        continue;
      }

      const th =
        owner[ni] === myId
          ? 0
          : directedDistHome(ni, d, owner, trail, myId, false);
      candTHome[t] = th;

      const killedId = trail[ni] > 0 && trail[ni] !== myId ? trail[ni] : 0;
      candKill[t] = killedId;

      // Head-on check: can any enemy legally step onto (nx, ny) on tick T+1?
      let headOn = 0;
      for (let k = 0; k < eCount; k++) {
        const qx = eX[k];
        const qy = eY[k];
        const md =
          (nx > qx ? nx - qx : qx - nx) + (ny > qy ? ny - qy : qy - ny);
        if (md === 1) {
          const qd = eDir[k];
          // Not directly behind enemy
          if (nx !== qx - DX[qd] || ny !== qy - DY[qd]) {
            // Enemy wouldn't intentionally step onto its own trail
            if (trail[ni] !== eIdx[k]) {
              headOn = 1;
              break;
            }
          }
        }
      }
      candHeadOn[t] = headOn;

      // Safety margin: min_q (dist_q(to trail U {(nx,ny)}) - closeTicks)
      const closeTicks = th >= INF ? INF : 1 + th;
      let minMargin = INF;
      for (let k = 0; k < eCount; k++) {
        const qid = eIdx[k];
        const qx = eX[k];
        const qy = eY[k];
        const qd = eDir[k];

        let minQDist = effEnemyDist(qx, qy, qd, nx, ny);
        for (let m = 0; m < myTrailLen; m++) {
          const td = effEnemyDist(qx, qy, qd, myTrailX[m], myTrailY[m]);
          if (td < minQDist) minQDist = td;
        }

        if (qid === killedId) {
          // Enemy dies on T+1, so only threat if they hit our trail ON T+1
          const margin = minQDist <= 1 ? -1 : INF;
          if (margin < minMargin) minMargin = margin;
        } else {
          const margin = minQDist - closeTicks;
          if (margin < minMargin) minMargin = margin;
        }
      }
      candMargin[t] = minMargin;
    }

    // -----------------------------------------------------------------
    // MODE A: INSIDE OWN TERRITORY (me.out === 0)
    // -----------------------------------------------------------------
    if (me.out === 0 && distHome[myIdx] === 0) {
      // Final tick: stay safely inside own territory if possible
      if (ticksLeft <= 1) {
        let bestT = 0;
        let bestS = -1e10;
        for (let t = 0; t < 3; t++) {
          if (candTHome[t] >= INF) continue;
          const nx = mx + DX[candDirs[t]];
          const ny = my + DY[candDirs[t]];
          const ni = ny * W + nx;
          let s = owner[ni] === myId ? 1000 : 0;
          if (candHeadOn[t]) s -= 500;
          if (s > bestS) {
            bestS = s;
            bestT = t;
          }
        }
        prevX = mx;
        prevY = my;
        return candDirs[bestT];
      }

      // Check immediate 1-step kill right outside our border!
      for (let t = 0; t < 3; t++) {
        if (candKill[t] && candMargin[t] >= 1 && !candHeadOn[t]) {
          prevX = mx;
          prevY = my;
          return candDirs[t];
        }
      }

      // BFS through our own territory to find best exit cell
      inDist.fill(-1);
      let iqH = 0;
      let iqT = 0;
      inDist[myIdx] = 0;

      // Seed the 3 initial valid directions inside our territory
      for (let t = 0; t < 3; t++) {
        const d = candDirs[t];
        const nx = mx + DX[d];
        const ny = my + DY[d];
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        if (owner[ni] === myId) {
          inDist[ni] = 1;
          inFirstDir[ni] = t;
          inQ[iqT++] = ni;
        }
      }

      let bestExitScore = -1e9;
      let bestFirstT = -1;

      // First evaluate stepping directly outside from current position (distance 0)
      for (let t = 0; t < 3; t++) {
        const d = candDirs[t];
        const nx = mx + DX[d];
        const ny = my + DY[d];
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        if (owner[ni] !== myId && trail[ni] !== myId) {
          let es = scoreExit(
            nx,
            ny,
            d,
            0,
            myId,
            owner,
            trail,
            eCount,
            otherTrailLen,
            ticksLeft,
          );
          if (candHeadOn[t]) es -= 8000;
          if (candMargin[t] <= 1) es -= 8000;
          else if (candMargin[t] === 2) es -= 1500;
          if (candTHome[t] >= 3 && candMargin[t] <= 3) es -= 2500;
          if (es > bestExitScore) {
            bestExitScore = es;
            bestFirstT = t;
          }
        }
      }

      // Precompute first-step safety penalty inside territory (avoid walking into head-on or 1-wide tips near enemies)
      const stepPen = [0, 0, 0];
      for (let t = 0; t < 3; t++) {
        const d = candDirs[t];
        const nx = mx + DX[d];
        const ny = my + DY[d];
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) {
          stepPen[t] = -100000;
          continue;
        }
        const ni = ny * W + nx;
        if (candHeadOn[t]) stepPen[t] -= 6000;
        if (owner[ni] === myId) {
          // Check if ni is a forced-exit tip (no forward owned neighbor)
          let fwdOwned = 0;
          for (let k = 0; k < 3; k++) {
            const nd = k === 0 ? d : k === 1 ? (d + 1) & 3 : (d + 3) & 3;
            const ax = nx + DX[nd];
            const ay = ny + DY[nd];
            if (
              ax >= 0 &&
              ax < W &&
              ay >= 0 &&
              ay < H &&
              owner[ay * W + ax] === myId
            ) {
              fwdOwned++;
            }
          }
          // Distance from ni to nearest enemy
          let minD = INF;
          for (let k = 0; k < eCount; k++) {
            const ed = effEnemyDist(eX[k], eY[k], eDir[k], nx, ny);
            if (ed < minD) minD = ed;
          }
          if (fwdOwned === 0 && minD <= 5) stepPen[t] -= 4000;
          else if (minD <= 3) stepPen[t] -= (4 - minD) * 400;
        }
      }

      // BFS inside own territory to find better / safer exits (bounded once safe exit found)
      while (iqH < iqT) {
        const c = inQ[iqH++];
        const cd = inDist[c];
        if (cd >= 20 && bestExitScore > 10) continue;
        const ft = inFirstDir[c];
        const cx = c % W;
        const cy = (c - cx) / W;

        for (let dir = 0; dir < 4; dir++) {
          const nx = cx + DX[dir];
          const ny = cy + DY[dir];
          if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
          const ni = c + DSTEP[dir];
          if (owner[ni] === myId) {
            if (inDist[ni] === -1) {
              inDist[ni] = cd + 1;
              inFirstDir[ni] = ft;
              inQ[iqT++] = ni;
            }
          } else if (trail[ni] !== myId) {
            // Candidate exit at (nx, ny) reached in cd + 1 steps
            let es =
              scoreExit(
                nx,
                ny,
                dir,
                cd,
                myId,
                owner,
                trail,
                eCount,
                otherTrailLen,
                ticksLeft,
              ) + stepPen[ft];
            if (es > bestExitScore) {
              bestExitScore = es;
              bestFirstT = ft;
            }
          }
        }
      }

      if (
        bestFirstT >= 0 &&
        candTHome[bestFirstT] < INF &&
        bestExitScore > -2000
      ) {
        prevX = mx;
        prevY = my;
        return candDirs[bestFirstT];
      }
      // If all exits are dangerous, stay safely inside own territory
      let safeInT = -1;
      let safeInS = -1e9;
      for (let t = 0; t < 3; t++) {
        const d = candDirs[t];
        const nx = mx + DX[d];
        const ny = my + DY[d];
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        if (trail[ni] === myId) continue;
        let sc = owner[ni] === myId ? 1000 : -1000;
        if (candHeadOn[t]) sc -= 6000;
        if (owner[ni] !== myId) {
          if (candMargin[t] <= 0) sc -= 40000;
          else if (candMargin[t] === 1) sc -= 15000;
          else if (candMargin[t] === 2) sc -= 3000;
        }
        if (sc > safeInS) {
          safeInS = sc;
          safeInT = t;
        }
      }
      if (safeInT >= 0) {
        prevX = mx;
        prevY = my;
        return candDirs[safeInT];
      }
    }

    // -----------------------------------------------------------------
    // MODE B: OUTSIDE TERRITORY (me.out > 0) or fallback
    // -----------------------------------------------------------------
    // Update phase transitions before scoring
    if (phase === 1) {
      if (curTHome >= targetD) {
        phase = 2;
        sweepSteps = 0;
      }
    } else if (phase === 2) {
      sweepSteps++;
      if (sweepSteps >= targetW || curTHome >= targetD + 3) {
        phase = 3;
      }
    }

    // Check if any move is strictly safe; if safety tightens, switch to return
    let maxMarginAvail = -INF;
    let bestContMargin = -INF;
    let minTHomeAvail = INF;
    for (let t = 0; t < 3; t++) {
      if (candTHome[t] >= INF) continue;
      if (candMargin[t] > maxMarginAvail) maxMarginAvail = candMargin[t];
      if (candTHome[t] >= curTHome && candMargin[t] > bestContMargin) {
        bestContMargin = candMargin[t];
      }
      if (candTHome[t] < minTHomeAvail) minTHomeAvail = candTHome[t];
    }

    const safetyTrigger =
      me.out >= 5 || (tick > LIMIT * 0.78 && me.area > leaderArea * 1.5)
        ? 3
        : 2;
    if (
      minTHomeAvail + 2 >= ticksLeft ||
      maxMarginAvail <= 2 ||
      bestContMargin <= safetyTrigger ||
      (me.out >= 14 && bestContMargin <= 3)
    ) {
      phase = 3;
    } else if (phase === 1 && bestContMargin <= 3) {
      phase = 2;
    }

    // Find closest pursuable enemy trail (only if safe and trail is not too long!)
    let bestTrailTargetX = -1;
    let bestTrailTargetY = -1;
    let bestTrailDist = 999;
    if (maxMarginAvail >= 3 && me.out <= 6 && ticksLeft > 8) {
      for (let m = 0; m < otherTrailLen; m++) {
        const ti = otherTrailIdx[m];
        const tid = otherTrailId[m];
        const tx = ti % W;
        const ty = (ti - tx) / W;
        const md =
          (tx > mx ? tx - mx : mx - tx) + (ty > my ? ty - my : my - ty);
        if (md <= 8 && md <= enemyHomeDist[tid] && md < bestTrailDist) {
          // Ensure we can actually return safely after detour
          if (distHome[ti] >= 0 && distHome[ti] + md + 3 < headEnemyDist) {
            bestTrailDist = md;
            bestTrailTargetX = tx;
            bestTrailTargetY = ty;
          }
        }
      }
    }

    const desiredOrbitDir = (outDir + spin + 4) & 3;
    const desiredReturnDir = (outDir + 2) & 3;

    let bestT = 0;
    let bestS = -1e12;

    for (let t = 0; t < 3; t++) {
      const d = candDirs[t];
      const th = candTHome[t];
      if (th >= INF) {
        candScore[t] = -1e9;
        continue;
      }

      const nx = mx + DX[d];
      const ny = my + DY[d];
      const ni = ny * W + nx;
      const margin = candMargin[t];
      const closeTicks = 1 + th;

      let s = rng() * 0.01;

      // 1. Deadline feasibility
      if (closeTicks > ticksLeft) {
        s -= 50000 + (closeTicks - ticksLeft) * 1000;
      }

      // 2. Survival margin
      if (margin <= 0) {
        s -= 40000 + (1 - margin) * 2000;
      } else if (margin === 1) {
        s -= 10000;
        s += (curTHome - th) * 600;
      } else if (margin === 2) {
        if (th >= curTHome) s -= 2000;
        s += (curTHome - th) * 150;
      } else {
        s += (margin < 6 ? margin : 6) * 80;
      }

      // 3. Head-on collision penalty
      if (candHeadOn[t]) {
        s -= th === 0 ? 4500 : 6000;
      }

      // 4. Immediate 1-tick kill bonus
      if (candKill[t]) {
        if (margin >= 1 && !candHeadOn[t]) {
          s += 5000;
        } else if (margin >= 1) {
          s += 1500;
        }
      }

      // 5. Multi-tick kill pursuit
      if (bestTrailTargetX >= 0 && margin >= 3) {
        const dBefore =
          (bestTrailTargetX > mx
            ? bestTrailTargetX - mx
            : mx - bestTrailTargetX) +
          (bestTrailTargetY > my
            ? bestTrailTargetY - my
            : my - bestTrailTargetY);
        const dAfter =
          (bestTrailTargetX > nx
            ? bestTrailTargetX - nx
            : nx - bestTrailTargetX) +
          (bestTrailTargetY > ny
            ? bestTrailTargetY - ny
            : ny - bestTrailTargetY);
        if (dAfter < dBefore) s += 180;
      }

      // 6. Phase-guided loop geometry
      if (phase === 3) {
        // Return home ASAP
        s -= th * 200;
        if (th === 0) s += 500;
        if (d === desiredReturnDir) s += 15;
      } else if (phase === 1) {
        // Outward leg: prefer increasing distance up to targetD, straight along outDir
        if (th === 0) {
          s -= 160; // don't accidentally close immediately on tick 2 unless pocket
        } else {
          if (th > curTHome && th <= targetD) s += 85;
          if (th > targetD) s -= (th - targetD) * 60;
          if (d === outDir) s += 50;
          else if (d === desiredOrbitDir) s += 20;
        }
      } else {
        // Phase 2: Orbit / Sweep leg
        if (th === 0) {
          // Only close early if we swept enough steps
          s += sweepSteps >= Math.max(3, Math.floor(targetW * 0.6)) ? 80 : -180;
        } else {
          // Keep distance close to targetD (wrap corners tightly)
          const diff = Math.abs(th - targetD);
          s -= diff * 55;
          if (th > targetD + 1) s -= (th - targetD - 1) * 80;
          if (d === desiredOrbitDir) s += 60;
          else if (d === mdir) s += 30;
        }
      }

      // 7. Tile value & local geometry
      if (owner[ni] > 0 && owner[ni] !== myId) {
        s += 12; // stealing enemy land
      } else if (owner[ni] === 0) {
        s += 4;
      }

      // Slight bonus for touching wall cleanly during outward/orbit (safe flank)
      if (
        (nx === 0 || nx === W - 1 || ny === 0 || ny === H - 1) &&
        phase !== 3
      ) {
        s += 10;
      }

      // Avoid running right alongside our own trail (wastes loop width)
      let adjOwnTrail = 0;
      if (nx > 0 && trail[ni - 1] === myId) adjOwnTrail++;
      if (nx + 1 < W && trail[ni + 1] === myId) adjOwnTrail++;
      if (ny > 0 && trail[ni - W] === myId) adjOwnTrail++;
      if (ny + 1 < H && trail[ni + W] === myId) adjOwnTrail++;
      if (adjOwnTrail > 1 && th > 0) {
        s -= (adjOwnTrail - 1) * 35;
      }

      // Look ahead 1 step: don't step into a spot with fewer open exits if not returning
      if (th > 0) {
        let exits = 0;
        for (let k = 0; k < 3; k++) {
          const nd = k === 0 ? d : k === 1 ? (d + 1) & 3 : (d + 3) & 3;
          const ax = nx + DX[nd];
          const ay = ny + DY[nd];
          if (
            ax >= 0 &&
            ax < W &&
            ay >= 0 &&
            ay < H &&
            trail[ay * W + ax] !== myId
          ) {
            exits++;
          }
        }
        if (exits === 0) s -= 50000;
        else if (exits === 1) s -= 25;
      }

      candScore[t] = s;
      if (s > bestS) {
        bestS = s;
        bestT = t;
      }
    }

    prevX = mx;
    prevY = my;
    return candDirs[bestT];
  };

  function scoreExit(
    tx,
    ty,
    dir,
    travelDist,
    myId,
    owner,
    trail,
    eCount,
    otherTrailLen,
    ticksLeft,
  ) {
    // Can we possibly exit and return before timeout?
    if (ticksLeft <= travelDist + 2) return -10000;

    let s = -travelDist * 2.5;

    // Enemy proximity to exit cell (tx, ty)
    let minEDist = INF;
    for (let k = 0; k < eCount; k++) {
      const d = effEnemyDist(eX[k], eY[k], eDir[k], tx, ty);
      if (d < minEDist) minEDist = d;
    }
    if (minEDist <= 2) s -= (3 - minEDist) * 120;
    else if (minEDist <= 4) s -= (5 - minEDist) * 25;
    else s += Math.min(minEDist, 14) * 1.5;

    // Immediate trail kill right at exit or nearby kill pursuit
    const ti = ty * W + tx;
    if (trail[ti] > 0 && trail[ti] !== myId) {
      s += 250 - travelDist * 12;
    } else {
      for (let m = 0; m < otherTrailLen; m++) {
        const oi = otherTrailIdx[m];
        const ox = oi % W;
        const oy = (oi - ox) / W;
        const md =
          (ox > tx ? ox - tx : tx - ox) + (oy > ty ? oy - ty : ty - oy);
        if (
          md <= 10 &&
          travelDist + 1 + md <= enemyHomeDist[otherTrailId[m]] &&
          minEDist >= md + 3
        ) {
          s += 200 - (travelDist + md) * 10;
          break;
        }
      }
    }

    // Mild concavity / pocket tie-breaker around (tx, ty)
    let ownNbrs = 0;
    if (tx > 0 && owner[ti - 1] === myId) ownNbrs++;
    if (tx + 1 < W && owner[ti + 1] === myId) ownNbrs++;
    if (ty > 0 && owner[ti - W] === myId) ownNbrs++;
    if (ty + 1 < H && owner[ti + W] === myId) ownNbrs++;
    if (ownNbrs >= 2) s += (ownNbrs - 1) * 8;

    // Forward & perpendicular open space rays
    const fwd = scanRaySpace(tx, ty, dir, 12, myId, owner, eCount);
    const lft = scanRaySpace(tx, ty, (dir + 3) & 3, 8, myId, owner, eCount);
    const rgt = scanRaySpace(tx, ty, (dir + 1) & 3, 8, myId, owner, eCount);
    s += fwd.score * 2.2 + Math.max(lft.score, rgt.score) * 1.4;
    if (fwd.hitWall && fwd.steps >= 2 && fwd.steps <= 8) s += 8;

    return s;
  }
}

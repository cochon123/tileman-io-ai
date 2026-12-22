// Original adaptive Tileman policy for hel1 (v4).
// Zero imports, zero global mutable state, strictly uses supplied rng().

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const INF = 30000;

export default function factory(rng, cfg) {
  const { W, H, LIMIT, count, walls } = cfg;
  const N = W * H;
  const PW = W + 1;

  // Stamped enemy distance field (zero full-array fills per tick!).
  const enemyStamp = new Int32Array(N);
  const enemyDist = new Int16Array(N);
  const enemySrc = new Int8Array(N);
  const enemyDist2 = new Int16Array(N);
  const enemyQ = new Int32Array(N);
  const enemyQSrc = new Int8Array(N);
  let curEnemyStamp = 0;

  // Reusable general BFS buffers (stamped, zero fills).
  const bfsStamp = new Int32Array(N);
  const bfsD = new Int16Array(N);
  const bfsQ = new Int32Array(N);
  let curBfsStamp = 0;

  // Excluded-enemy BFS buffers (used only when verifying a kill).
  const exclStamp = new Int32Array(N);
  const exclDist = new Int16Array(N);
  const exclQ = new Int32Array(N);
  let curExclStamp = 0;

  // Bounding-box capture flood buffers.
  const capSeen = new Int32Array(N);
  const capQ = new Int32Array(N);
  let curCapStamp = 0;

  // Own-land frontier BFS buffers.
  const landStamp = new Int32Array(N);
  const landDist = new Int16Array(N);
  const landFirstDir = new Int8Array(N);
  const landQ = new Int32Array(N);
  let curLandStamp = 0;

  // 2D prefix sums for O(1) rectangle gain/steal/leader evaluation.
  const prefUnown = new Int32Array(PW * (H + 1));
  const prefSteal = new Int32Array(PW * (H + 1));
  const prefLeader = new Int32Array(PW * (H + 1));

  // Incremental trail tracker (O(1) per tick!).
  const myTrailCells = new Int32Array(N);
  let myTrailLen = 0;

  // Lightweight enemy-head tracking (zero full-array fills).
  const enemyHeadX = new Int16Array(count + 1);
  const enemyHeadY = new Int16Array(count + 1);
  const enemyHeadList = new Int32Array(count + 1);
  let enemyHeadCount = 0;

  // Persistent rectangle plan.
  let plan = null;

  function nextEnemyStamp() {
    if (++curEnemyStamp > 1000000000) { enemyStamp.fill(0); curEnemyStamp = 1; }
    return curEnemyStamp;
  }
  function nextBfs() {
    if (++curBfsStamp > 1000000000) { bfsStamp.fill(0); curBfsStamp = 1; }
    return curBfsStamp;
  }
  function nextExcl() {
    if (++curExclStamp > 1000000000) { exclStamp.fill(0); curExclStamp = 1; }
    return curExclStamp;
  }
  function nextCap() {
    if (++curCapStamp > 1000000000) { capSeen.fill(0); curCapStamp = 1; }
    return curCapStamp;
  }
  function nextLand() {
    if (++curLandStamp > 1000000000) { landStamp.fill(0); curLandStamp = 1; }
    return curLandStamp;
  }

  // O(1) helper: exact enemyDist at i (returns INF if unstamped).
  let eSt = 0;
  function getED(i) {
    return enemyStamp[i] === eSt ? enemyDist[i] : INF;
  }
  function getED2(i) {
    return enemyStamp[i] === eSt ? enemyDist2[i] : INF;
  }

  // Fast stamped multi-source BFS from alive enemies, capped at maxR.
  function computeEnemyDist(myId, players, maxR) {
    eSt = nextEnemyStamp();
    let head = 0, tail = 0;
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (!q.alive || q.id === myId) continue;
      const qi = q.y * W + q.x;
      if (qi < 0 || qi >= N) continue;
      if (enemyStamp[qi] !== eSt) {
        enemyStamp[qi] = eSt;
        enemyDist[qi] = 0;
        enemyDist2[qi] = INF;
        enemySrc[qi] = q.id;
        enemyQ[tail] = qi;
        enemyQSrc[tail] = q.id;
        tail++;
      } else if (enemySrc[qi] !== q.id) {
        enemyDist2[qi] = 0;
      }
    }
    while (head < tail) {
      const u = enemyQ[head];
      const src = enemyQSrc[head];
      head++;
      const nd = enemyDist[u] + 1;
      if (nd > maxR) continue;
      const x = u % W;
      let v;
      if (u >= W) {
        v = u - W;
        if (!walls[v]) {
          if (enemyStamp[v] !== eSt) {
            enemyStamp[v] = eSt; enemyDist[v] = nd; enemyDist2[v] = INF; enemySrc[v] = src;
            enemyQ[tail] = v; enemyQSrc[tail] = src; tail++;
          } else if (enemySrc[v] !== src && enemyDist2[v] > nd) {
            enemyDist2[v] = nd;
          }
        }
      }
      if (x + 1 < W) {
        v = u + 1;
        if (!walls[v]) {
          if (enemyStamp[v] !== eSt) {
            enemyStamp[v] = eSt; enemyDist[v] = nd; enemyDist2[v] = INF; enemySrc[v] = src;
            enemyQ[tail] = v; enemyQSrc[tail] = src; tail++;
          } else if (enemySrc[v] !== src && enemyDist2[v] > nd) {
            enemyDist2[v] = nd;
          }
        }
      }
      if (u < N - W) {
        v = u + W;
        if (!walls[v]) {
          if (enemyStamp[v] !== eSt) {
            enemyStamp[v] = eSt; enemyDist[v] = nd; enemyDist2[v] = INF; enemySrc[v] = src;
            enemyQ[tail] = v; enemyQSrc[tail] = src; tail++;
          } else if (enemySrc[v] !== src && enemyDist2[v] > nd) {
            enemyDist2[v] = nd;
          }
        }
      }
      if (x > 0) {
        v = u - 1;
        if (!walls[v]) {
          if (enemyStamp[v] !== eSt) {
            enemyStamp[v] = eSt; enemyDist[v] = nd; enemyDist2[v] = INF; enemySrc[v] = src;
            enemyQ[tail] = v; enemyQSrc[tail] = src; tail++;
          } else if (enemySrc[v] !== src && enemyDist2[v] > nd) {
            enemyDist2[v] = nd;
          }
        }
      }
    }
  }

  // Tiny fast BFS from startIdx to nearest own-land cell (avoiding walls & own trail).
  function distToOwnLand(startIdx, myId, owner, trail, maxLen) {
    if (owner[startIdx] === myId) return 0;
    const st = nextBfs();
    let head = 0, tail = 0;
    bfsStamp[startIdx] = st;
    bfsD[startIdx] = 0;
    bfsQ[tail++] = startIdx;
    while (head < tail) {
      const u = bfsQ[head++];
      const nd = bfsD[u] + 1;
      if (nd > maxLen) return INF;
      const x = u % W;
      let v;
      if (u >= W) {
        v = u - W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (owner[v] === myId) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (x + 1 < W) {
        v = u + 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (owner[v] === myId) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (u < N - W) {
        v = u + W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (owner[v] === myId) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (x > 0) {
        v = u - 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (owner[v] === myId) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
    }
    return INF;
  }

  function findSafeReturnLen(startIdx, myId, owner, trail, maxLen, minEnemyThr) {
    if (owner[startIdx] === myId) return 0;
    if (getED(startIdx) <= minEnemyThr) return INF;
    const st = nextBfs();
    let head = 0, tail = 0;
    bfsStamp[startIdx] = st;
    bfsD[startIdx] = 0;
    bfsQ[tail++] = startIdx;
    while (head < tail) {
      const u = bfsQ[head++];
      const nd = bfsD[u] + 1;
      if (nd > maxLen) return INF;
      const x = u % W;
      let v;
      if (u >= W) {
        v = u - W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (owner[v] === myId) return nd;
          if (getED(v) > minEnemyThr) { bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v; }
        }
      }
      if (x + 1 < W) {
        v = u + 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (owner[v] === myId) return nd;
          if (getED(v) > minEnemyThr) { bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v; }
        }
      }
      if (u < N - W) {
        v = u + W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (owner[v] === myId) return nd;
          if (getED(v) > minEnemyThr) { bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v; }
        }
      }
      if (x > 0) {
        v = u - 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (owner[v] === myId) return nd;
          if (getED(v) > minEnemyThr) { bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v; }
        }
      }
    }
    return INF;
  }

  function countAdjEnemies(nx, ny, excludeId) {
    let cnt = 0;
    for (let i = 0; i < enemyHeadCount; i++) {
      const eid = enemyHeadList[i];
      if (eid === excludeId) continue;
      const md = Math.abs(enemyHeadX[eid] - nx) + Math.abs(enemyHeadY[eid] - ny);
      if (md === 1) cnt++;
    }
    return cnt;
  }

  function evalStepSafety(startIdx, nx, ny, myId, owner, trail, minTrailED, curOut) {
    if (owner[startIdx] === myId) {
      if (curOut === 0) {
        return { homeD: 0, totalR: 0, slack: countAdjEnemies(nx, ny, 0) ? 0 : 99 };
      }
      return {
        homeD: 0,
        totalR: 1,
        slack: Math.min(minTrailED - 1, countAdjEnemies(nx, ny, 0) ? 0 : 99),
      };
    }
    if (curOut === 0) {
      // Stepping 1 cell off own land: shortest path back is always 1 step!
      return { homeD: 1, totalR: 2, slack: getED(startIdx) - 2 };
    }
    const h0 = distToOwnLand(startIdx, myId, owner, trail, 36);
    if (h0 >= INF) return { homeD: INF, totalR: INF, slack: -999 };
    const baseR = 1 + h0;
    const ub = Math.min(minTrailED, getED(startIdx)) - baseR;
    if (ub >= 2) {
      const len = findSafeReturnLen(startIdx, myId, owner, trail, h0 + 2, baseR + 1);
      if (len < INF) {
        const totalR = 1 + len;
        if (len === h0) return { homeD: h0, totalR, slack: Math.min(minTrailED - totalR, ub) };
        const s = Math.min(minTrailED - totalR, baseR + 2 - totalR);
        if (s >= 1) return { homeD: h0, totalR, slack: s };
      }
    }
    if (ub >= 1) {
      const len = findSafeReturnLen(startIdx, myId, owner, trail, h0 + 2, baseR);
      if (len < INF) {
        const totalR = 1 + len;
        return { homeD: h0, totalR, slack: Math.min(minTrailED - totalR, baseR + 1 - totalR) };
      }
    }
    if (ub >= 0) {
      const len = findSafeReturnLen(startIdx, myId, owner, trail, h0 + 1, baseR - 1);
      if (len < INF) {
        const totalR = 1 + len;
        return { homeD: h0, totalR, slack: Math.min(minTrailED - totalR, baseR - totalR) };
      }
    }
    return { homeD: h0, totalR: baseR, slack: ub };
  }

  function computeEnemyDistExcluding(myId, excludedId, players, maxR) {
    const st = nextExcl();
    let head = 0, tail = 0;
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (!q.alive || q.id === myId || q.id === excludedId) continue;
      const qi = q.y * W + q.x;
      if (qi < 0 || qi >= N) continue;
      if (exclStamp[qi] !== st) {
        exclStamp[qi] = st;
        exclDist[qi] = 0;
        exclQ[tail++] = qi;
      }
    }
    while (head < tail) {
      const u = exclQ[head++];
      const nd = exclDist[u] + 1;
      if (nd > maxR) continue;
      const x = u % W;
      let v;
      if (u >= W) { v = u - W; if (exclStamp[v] !== st && !walls[v]) { exclStamp[v] = st; exclDist[v] = nd; exclQ[tail++] = v; } }
      if (x + 1 < W) { v = u + 1; if (exclStamp[v] !== st && !walls[v]) { exclStamp[v] = st; exclDist[v] = nd; exclQ[tail++] = v; } }
      if (u < N - W) { v = u + W; if (exclStamp[v] !== st && !walls[v]) { exclStamp[v] = st; exclDist[v] = nd; exclQ[tail++] = v; } }
      if (x > 0) { v = u - 1; if (exclStamp[v] !== st && !walls[v]) { exclStamp[v] = st; exclDist[v] = nd; exclQ[tail++] = v; } }
    }
    return st;
  }

  function singleEnemyDistToTrail(e, myId, trail, maxR, extraCell) {
    const eid = e.id;
    const start = e.y * W + e.x;
    if (start === extraCell) return 0;
    const st = nextBfs();
    let head = 0, tail = 0;
    bfsStamp[start] = st;
    bfsD[start] = 0;
    bfsQ[tail++] = start;
    while (head < tail) {
      const u = bfsQ[head++];
      const nd = bfsD[u] + 1;
      if (nd > maxR) return INF;
      const x = u % W;
      let v;
      if (u >= W) {
        v = u - W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== eid) {
          if (trail[v] === myId || v === extraCell) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (x + 1 < W) {
        v = u + 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== eid) {
          if (trail[v] === myId || v === extraCell) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (u < N - W) {
        v = u + W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== eid) {
          if (trail[v] === myId || v === extraCell) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (x > 0) {
        v = u - 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== eid) {
          if (trail[v] === myId || v === extraCell) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
    }
    return INF;
  }

  function computeEnemyReturnDist(e, owner, trail, maxR) {
    const eid = e.id;
    const start = e.y * W + e.x;
    if (owner[start] === eid) return 0;
    const st = nextBfs();
    let head = 0, tail = 0;
    bfsStamp[start] = st;
    bfsD[start] = 0;
    bfsQ[tail++] = start;
    while (head < tail) {
      const u = bfsQ[head++];
      const nd = bfsD[u] + 1;
      if (nd > maxR) return INF;
      const x = u % W;
      let v;
      if (u >= W) {
        v = u - W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== eid) {
          if (owner[v] === eid) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (x + 1 < W) {
        v = u + 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== eid) {
          if (owner[v] === eid) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (u < N - W) {
        v = u + W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== eid) {
          if (owner[v] === eid) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (x > 0) {
        v = u - 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== eid) {
          if (owner[v] === eid) return nd;
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
    }
    return INF;
  }

  function findKillPathDist(startIdx, targetId, myId, trail, maxDist) {
    if (trail[startIdx] === targetId) return { dist: 0, cell: startIdx };
    const st = nextBfs();
    let head = 0, tail = 0;
    bfsStamp[startIdx] = st;
    bfsD[startIdx] = 0;
    bfsQ[tail++] = startIdx;
    while (head < tail) {
      const u = bfsQ[head++];
      const nd = bfsD[u] + 1;
      if (nd > maxDist) return null;
      const x = u % W;
      let v;
      if (u >= W) {
        v = u - W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (trail[v] === targetId) return { dist: nd, cell: v };
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (x + 1 < W) {
        v = u + 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (trail[v] === targetId) return { dist: nd, cell: v };
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (u < N - W) {
        v = u + W;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (trail[v] === targetId) return { dist: nd, cell: v };
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
      if (x > 0) {
        v = u - 1;
        if (bfsStamp[v] !== st && !walls[v] && trail[v] !== myId) {
          if (trail[v] === targetId) return { dist: nd, cell: v };
          bfsStamp[v] = st; bfsD[v] = nd; bfsQ[tail++] = v;
        }
      }
    }
    return null;
  }

  function buildPrefixSums(myId, leaderId, owner) {
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const pRow = (y + 1) * PW;
      const prevRow = y * PW;
      let ru = 0, rs = 0, rl = 0;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        if (!walls[i]) {
          const ow = owner[i];
          if (ow !== myId) {
            ru++;
            if (ow !== 0) {
              rs++;
              if (ow === leaderId) rl++;
            }
          }
        }
        const pi = pRow + x + 1;
        const pPrev = prevRow + x + 1;
        prefUnown[pi] = prefUnown[pPrev] + ru;
        prefSteal[pi] = prefSteal[pPrev] + rs;
        prefLeader[pi] = prefLeader[pPrev] + rl;
      }
    }
  }

  function finalizeRect(sx, sy, c1x, c1y, c2x, c2y, ex, ey, outDir, sideDir, perim, minED, reqMargin, ticksLeft) {
    if (perim > ticksLeft - 1 || perim <= 1) return null;
    const margin = minED - perim;
    if (margin < reqMargin) return null;

    const x0 = Math.min(sx, c1x, c2x, ex);
    const x1 = Math.max(sx, c1x, c2x, ex);
    const y0 = Math.min(sy, c1y, c2y, ey);
    const y1 = Math.max(sy, c1y, c2y, ey);

    const a = y0 * PW + x0;
    const b = y0 * PW + x1 + 1;
    const c = (y1 + 1) * PW + x0;
    const d = (y1 + 1) * PW + x1 + 1;
    const gain = prefUnown[d] - prefUnown[b] - prefUnown[c] + prefUnown[a];
    if (gain < 1) return null;
    const steal = prefSteal[d] - prefSteal[b] - prefSteal[c] + prefSteal[a];
    const leaderSteal = prefLeader[d] - prefLeader[b] - prefLeader[c] + prefLeader[a];

    const value = gain + 0.65 * steal + 0.55 * leaderSteal;
    const rate = value / perim;
    const sizeBonus = Math.min(gain, 120) * 0.008;
    const safetyBonus = Math.min(margin, 8) * 0.02;
    return {
      score: rate + sizeBonus + safetyBonus,
      value,
      gain,
      steal,
      perim,
      margin,
      outDir,
      sideDir,
      corner1X: c1x,
      corner1Y: c1y,
      corner2X: c2x,
      corner2Y: c2y,
    };
  }

  function scoreRect(startX, startY, outDir, sideDir, d, w, myId, owner, trail, ticksLeft, reqMargin, maxPerim) {
    const odx = DX[outDir], ody = DY[outDir];
    const sdx = DX[sideDir], sdy = DY[sideDir];
    let x = startX, y = startY;
    let perim = 0;
    let minED = INF;

    for (let k = 1; k <= d; k++) {
      x += odx; y += ody;
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      const idx = y * W + x;
      if (walls[idx] || trail[idx] === myId) return null;
      const ed = getED(idx);
      if (ed < minED) minED = ed;
      perim++;
      if (minED <= perim + reqMargin - 1) return null;
      if (k > 1 && owner[idx] === myId) return null;
    }
    const c1x = x, c1y = y;

    let c2x = x, c2y = y, actualW = 0;
    for (let k = 1; k <= w; k++) {
      x += sdx; y += sdy;
      if (x < 0 || y < 0 || x >= W || y >= H) break;
      const idx = y * W + x;
      if (walls[idx] || trail[idx] === myId) break;
      const ed = getED(idx);
      if (ed < minED) minED = ed;
      perim++;
      actualW = k;
      c2x = x; c2y = y;
      if (perim > maxPerim || minED <= perim + reqMargin - 1) return null;
      if (owner[idx] === myId) {
        return finalizeRect(startX, startY, c1x, c1y, c2x, c2y, x, y, outDir, sideDir, perim, minED, reqMargin, ticksLeft);
      }
    }
    if (actualW === 0) return null;

    x = c2x; y = c2y;
    let closed = false;
    const maxBack = Math.min(d + 3, maxPerim - perim, ticksLeft - 2 - perim);
    for (let k = 1; k <= maxBack; k++) {
      x -= odx; y -= ody;
      if (x < 0 || y < 0 || x >= W || y >= H) break;
      const idx = y * W + x;
      if (walls[idx] || trail[idx] === myId) break;
      perim++;
      if (owner[idx] === myId) { closed = true; break; }
      const ed = getED(idx);
      if (ed < minED) minED = ed;
      if (minED <= perim + reqMargin - 1) return null;
    }
    if (!closed) return null;

    return finalizeRect(startX, startY, c1x, c1y, c2x, c2y, x, y, outDir, sideDir, perim, minED, reqMargin, ticksLeft);
  }

  function bestRectFrom(sx, sy, outDirs, myId, owner, trail, ticksLeft, reqMargin, maxPerim) {
    let best = null;
    const localED = getED(sy * W + sx);
    const room = Math.min(maxPerim, localED + 10);
    const depths = room >= 20 ? [2, 4, 7, 10, 14] : room >= 12 ? [1, 2, 4, 6, 8] : [1, 2, 3, 5];
    const widths = depths;

    for (let oi = 0; oi < outDirs.length; oi++) {
      const outD = outDirs[oi];
      const nx = sx + DX[outD], ny = sy + DY[outD];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (walls[ni] || trail[ni] === myId || owner[ni] === myId) continue;
      if (getED(ni) <= reqMargin + 1) continue;
      const s1 = (outD + 1) % 4;
      const s2 = (outD + 3) % 4;
      for (let si = 0; si < 2; si++) {
        const sideD = si === 0 ? s1 : s2;
        for (let di = 0; di < depths.length; di++) {
          const d = depths[di];
          if (d * 2 + 1 > maxPerim) break;
          for (let wi = 0; wi < widths.length; wi++) {
            const w = widths[wi];
            if (d * 2 + w > maxPerim) break;
            const r = scoreRect(sx, sy, outD, sideD, d, w, myId, owner, trail, ticksLeft, reqMargin, maxPerim);
            if (r && (!best || r.score > best.score)) best = r;
          }
        }
      }
    }
    return best;
  }

  function exactCloseGain(myId, owner, trail) {
    let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        if (owner[i] === myId || trail[i] === myId) {
          if (x < bx0) bx0 = x;
          if (x > bx1) bx1 = x;
          if (y < by0) by0 = y;
          if (y > by1) by1 = y;
        }
      }
    }
    if (bx1 < 0) return { gain: 0, steal: 0 };
    const x0 = Math.max(0, bx0 - 1), y0 = Math.max(0, by0 - 1);
    const x1 = Math.min(W - 1, bx1 + 1), y1 = Math.min(H - 1, by1 + 1);
    const st = nextCap();
    let head = 0, tail = 0;
    function push(i) {
      if (capSeen[i] !== st && owner[i] !== myId && trail[i] !== myId) {
        capSeen[i] = st; capQ[tail++] = i;
      }
    }
    for (let x = x0; x <= x1; x++) { push(y0 * W + x); push(y1 * W + x); }
    for (let y = y0; y <= y1; y++) { push(y * W + x0); push(y * W + x1); }
    while (head < tail) {
      const u = capQ[head++];
      const x = u % W, y = (u - x) / W;
      if (x > x0) push(u - 1);
      if (x < x1) push(u + 1);
      if (y > y0) push(u - W);
      if (y < y1) push(u + W);
    }
    let gain = 0, steal = 0;
    for (let y = y0; y <= y1; y++) {
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        if (capSeen[i] !== st && !walls[i] && owner[i] !== myId) {
          gain++;
          if (owner[i] !== 0) steal++;
        }
      }
    }
    return { gain, steal };
  }

  return function decide({ me, players, owner, trail, tick }) {
    const myId = me.id;
    const mx = me.x, my = me.y;
    const curDir = me.dir;
    const myIdx = my * W + mx;
    const myOut = me.out;
    const ticksLeft = LIMIT - tick;

    // 1. Update incremental trail list (O(1) on normal ticks!).
    if (myOut === 0) {
      myTrailLen = 0;
    } else if (myTrailLen + 1 === myOut && trail[myIdx] === myId) {
      myTrailCells[myTrailLen++] = myIdx;
    } else {
      myTrailLen = 0;
      for (let i = 0; i < N; i++) {
        if (trail[i] === myId) myTrailCells[myTrailLen++] = i;
      }
    }

    // 2. Gather enemy heads + leader info.
    enemyHeadCount = 0;
    let leaderId = 0, leaderArea = -1;
    let aliveCount = 0;
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (!q.alive) continue;
      aliveCount++;
      if (q.id === myId) continue;
      if (q.area > leaderArea) { leaderArea = q.area; leaderId = q.id; }
      enemyHeadX[q.id] = q.x;
      enemyHeadY[q.id] = q.y;
      enemyHeadList[enemyHeadCount++] = q.id;
    }

    const leadingClearly = me.area > leaderArea * 1.15 && aliveCount <= 4;
    const reqMargin = (leadingClearly && ticksLeft < 90) ? 2 : 1;
    const maxLoopPerim = Math.min(ticksLeft - 2, aliveCount <= 3 ? 28 : 34);

    // 3. Fast stamped multi-source enemy BFS capped at maxR (exact for all safety & rect checks!).
    const maxR = Math.max(24, maxLoopPerim + 4);
    computeEnemyDist(myId, players, maxR);

    let minTrailED = INF;
    for (let i = 0; i < myTrailLen; i++) {
      const ed = getED(myTrailCells[i]);
      if (ed < minTrailED) minTrailED = ed;
    }

    // 4. Evaluate 3 legal moves (straight, right, left).
    const allowed = [curDir, (curDir + 1) % 4, (curDir + 3) % 4];
    const cands = [];
    for (let a = 0; a < 3; a++) {
      const d = allowed[a];
      const nx = mx + DX[d], ny = my + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (walls[ni] || trail[ni] === myId) continue;

      const tHit = trail[ni];
      const isDirectKill = tHit > 0 && tHit !== myId;
      const headOnRisk = isDirectKill ? countAdjEnemies(nx, ny, tHit) : countAdjEnemies(nx, ny, 0);
      const safety = evalStepSafety(ni, nx, ny, myId, owner, trail, minTrailED, myOut);

      let openNbrs = 0;
      const rev = (d + 2) % 4;
      for (let k = 0; k < 4; k++) {
        if (k === rev) continue;
        const ax = nx + DX[k], ay = ny + DY[k];
        if (ax >= 0 && ay >= 0 && ax < W && ay < H) {
          const ai = ay * W + ax;
          if (!walls[ai] && trail[ai] !== myId) openNbrs++;
        }
      }

      cands.push({
        dir: d, nx, ny, ni,
        owner: owner[ni],
        tHit,
        isDirectKill,
        headOnRisk,
        openNbrs,
        homeD: safety.homeD,
        enemyD: getED(ni),
        totalR: safety.totalR,
        slack: safety.slack,
      });
    }

    if (cands.length === 0) return curDir;
    if (cands.length === 1) return cands[0].dir;

    const tier1 = cands.filter((c) => c.headOnRisk === 0 && c.openNbrs > 0 && c.slack >= 1);
    const tier2 = tier1.length > 0 ? tier1 : cands.filter((c) => c.headOnRisk === 0 && c.openNbrs > 0 && c.slack >= 0);
    const tier3 = tier2.length > 0 ? tier2 : cands.filter((c) => c.headOnRisk === 0 && c.openNbrs > 0);
    const livePool = tier3.length > 0 ? tier3 : cands.filter((c) => c.openNbrs > 0);
    const pool = livePool.length > 0 ? livePool : cands;

    // 5. Instant 1-step trail kill check (excludes victim for post-kill safety).
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      if (!c.isDirectKill || c.headOnRisk > 0 || c.openNbrs === 0) continue;
      const victim = players[c.tHit - 1];
      if (!victim || !victim.alive) continue;
      if (myOut > 0) {
        const vDist = singleEnemyDistToTrail(victim, myId, trail, 1, -1);
        if (vDist <= 1) continue;
      }
      const needReturn = c.owner === myId ? (myOut > 0 ? 1 : 0) : (1 + c.homeD);
      const st = computeEnemyDistExcluding(myId, victim.id, players, Math.min(20, needReturn + 3));
      let minOtherTrail = INF;
      for (let t = 0; t < myTrailLen; t++) {
        const ti = myTrailCells[t];
        const ed = exclStamp[ti] === st ? exclDist[ti] : INF;
        if (ed < minOtherTrail) minOtherTrail = ed;
      }
      const cellOtherED = exclStamp[c.ni] === st ? exclDist[c.ni] : INF;
      if (Math.min(minOtherTrail, cellOtherED) > needReturn || minTrailED <= 1) {
        plan = null;
        return c.dir;
      }
    }

    // 6. Multi-step guaranteed safe kill check (exact postHome, excludes victim).
    let bestKillDir = -1;
    let bestKillScore = -1;
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (!q.alive || q.id === myId || q.out <= 0) continue;
      const md = Math.abs(q.x - mx) + Math.abs(q.y - my);
      if (md > 22 && q.out < 8) continue;
      const eRet = computeEnemyReturnDist(q, owner, trail, 18);
      if (eRet <= 1) continue;

      const maxHunt = Math.min(eRet - 1, 9);
      let foundForQ = null;
      for (let j = 0; j < cands.length; j++) {
        const c = cands[j];
        if (c.headOnRisk > 0 || c.openNbrs === 0) continue;
        const kp = findKillPathDist(c.ni, q.id, myId, trail, maxHunt);
        if (!kp) continue;
        const totalK = 1 + kp.dist;
        if (totalK > eRet) continue;
        const vThreat = singleEnemyDistToTrail(q, myId, trail, totalK, c.ni);
        if (vThreat <= totalK) continue;

        const postHome = distToOwnLand(kp.cell, myId, owner, trail, 22);
        if (postHome >= INF) continue;
        const postNeed = totalK + postHome;
        const st = computeEnemyDistExcluding(myId, q.id, players, Math.min(28, postNeed + 2));
        let otherOk = true;
        for (let t = 0; t < myTrailLen; t++) {
          const ti = myTrailCells[t];
          if (exclStamp[ti] === st && exclDist[ti] <= postNeed) { otherOk = false; break; }
        }
        if (otherOk && exclStamp[c.ni] === st && exclDist[c.ni] <= postNeed) otherOk = false;
        if (otherOk && exclStamp[kp.cell] === st && exclDist[kp.cell] <= postNeed) otherOk = false;
        if (!otherOk) continue;

        const sc = (eRet - totalK) * 8 - totalK + (q.area > 80 ? 8 : 0) + (q.id === leaderId ? 10 : 0);
        if (!foundForQ || sc > foundForQ.sc) foundForQ = { dir: c.dir, sc };
      }
      if (foundForQ && foundForQ.sc > bestKillScore) {
        bestKillScore = foundForQ.sc;
        bestKillDir = foundForQ.dir;
      }
    }
    if (bestKillDir !== -1) {
      plan = null;
      return bestKillDir;
    }

    // 7. Emergency return if outside with minimal slack or timeout imminent.
    let bestRetR = INF;
    for (let i = 0; i < cands.length; i++) {
      if (cands[i].totalR < bestRetR) bestRetR = cands[i].totalR;
    }
    const urgentReturn =
      myOut > 0 &&
      (minTrailED - bestRetR <= 1 || ticksLeft <= bestRetR + 1);

    if (urgentReturn) {
      plan = null;
      let best = pool[0], bestVal = -1e9;
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        const val =
          (c.slack >= 1 ? 1000 : 0) +
          c.slack * 50 -
          c.totalR * 25 +
          (c.owner === myId ? 80 : 0) +
          c.openNbrs * 2 +
          rng() * 0.01;
        if (val > bestVal) { bestVal = val; best = c; }
      }
      return best.dir;
    }

    // 8. Continue active rectangle plan (with graceful early-turn before aborting!).
    if (plan && tick - plan.createdTick < 60) {
      if (myOut === 0 && plan.phase === "return") {
        plan = null;
      } else {
        if (plan.phase === "out" && mx === plan.corner1X && my === plan.corner1Y) plan.phase = "side";
        if (plan.phase === "side" && mx === plan.corner2X && my === plan.corner2Y) plan.phase = "return";
        const targetDir =
          plan.phase === "out" ? plan.outDir :
          plan.phase === "side" ? plan.sideDir :
          (plan.outDir + 2) % 4;
        const match = pool.find((c) => c.dir === targetDir);
        const needSlack = (plan.phase === "return" && match && match.owner === myId) ? 0 : reqMargin;
        if (match && match.slack >= needSlack) {
          if (plan.phase === "return" && match.owner === myId) plan = null;
          return match.dir;
        }
        // Graceful early turn: shrink rectangle cleanly instead of panic-aborting!
        if (plan.phase === "out") {
          const turnMatch = pool.find((c) => c.dir === plan.sideDir);
          if (turnMatch && turnMatch.slack >= reqMargin) {
            plan.phase = "side";
            return turnMatch.dir;
          }
        } else if (plan.phase === "side") {
          const backDir = (plan.outDir + 2) % 4;
          const backMatch = pool.find((c) => c.dir === backDir);
          if (backMatch && backMatch.slack >= reqMargin) {
            plan.phase = "return";
            if (backMatch.owner === myId) plan = null;
            return backMatch.dir;
          }
        }
        plan = null;
      }
    } else {
      plan = null;
    }

    // 9. On own land: O(1) prefix-sum rectangle search + frontier march!
    if (owner[myIdx] === myId) {
      buildPrefixSums(myId, leaderId, owner);

      const safeOutDirs = [];
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        if (c.owner !== myId && c.slack >= reqMargin) safeOutDirs.push(c.dir);
      }

      const hereBest = safeOutDirs.length > 0
        ? bestRectFrom(mx, my, safeOutDirs, myId, owner, trail, ticksLeft, reqMargin, maxLoopPerim)
        : null;

      const needFrontierSearch = !hereBest || hereBest.score < 1.35 || (tick % 3 === 0);
      let bestFrontier = null;

      if (needFrontierSearch) {
        const st = nextLand();
        let lHead = 0, lTail = 0;
        landStamp[myIdx] = st;
        landDist[myIdx] = 0;
        landFirstDir[myIdx] = -1;
        for (let i = 0; i < pool.length; i++) {
          const c = pool[i];
          if (c.owner === myId && c.headOnRisk === 0) {
            landStamp[c.ni] = st;
            landDist[c.ni] = 1;
            landFirstDir[c.ni] = c.dir;
            landQ[lTail++] = c.ni;
          }
        }
        const candidates = [];
        const maxWalk = 18;
        while (lHead < lTail) {
          const u = landQ[lHead++];
          const d = landDist[u];
          const x = u % W, y = (u - x) / W;
          let borderED = -1, borderDir = -1, adjSteal = 0;
          if (y > 0 && owner[u - W] !== myId && !walls[u - W]) {
            const ed = getED(u - W);
            if (ed > borderED) { borderED = ed; borderDir = 0; }
            if (owner[u - W] !== 0) adjSteal = owner[u - W] === leaderId ? 2 : 1;
          }
          if (x + 1 < W && owner[u + 1] !== myId && !walls[u + 1]) {
            const ed = getED(u + 1);
            if (ed > borderED) { borderED = ed; borderDir = 1; }
            if (owner[u + 1] !== 0) adjSteal = Math.max(adjSteal, owner[u + 1] === leaderId ? 2 : 1);
          }
          if (y + 1 < H && owner[u + W] !== myId && !walls[u + W]) {
            const ed = getED(u + W);
            if (ed > borderED) { borderED = ed; borderDir = 2; }
            if (owner[u + W] !== 0) adjSteal = Math.max(adjSteal, owner[u + W] === leaderId ? 2 : 1);
          }
          if (x > 0 && owner[u - 1] !== myId && !walls[u - 1]) {
            const ed = getED(u - 1);
            if (ed > borderED) { borderED = ed; borderDir = 3; }
            if (owner[u - 1] !== 0) adjSteal = Math.max(adjSteal, owner[u - 1] === leaderId ? 2 : 1);
          }
          if (borderDir !== -1 && borderED >= reqMargin + 3) {
            const rough = (Math.min(borderED, 28) * 1.0 + adjSteal * 6) / (d + 4);
            candidates.push({ u, x, y, d, firstDir: landFirstDir[u], rough });
          }
          if (d >= maxWalk) continue;
          if (y > 0) { const v = u - W; if (landStamp[v] !== st && owner[v] === myId && !walls[v]) { landStamp[v] = st; landDist[v] = d + 1; landFirstDir[v] = landFirstDir[u]; landQ[lTail++] = v; } }
          if (x + 1 < W) { const v = u + 1; if (landStamp[v] !== st && owner[v] === myId && !walls[v]) { landStamp[v] = st; landDist[v] = d + 1; landFirstDir[v] = landFirstDir[u]; landQ[lTail++] = v; } }
          if (y + 1 < H) { const v = u + W; if (landStamp[v] !== st && owner[v] === myId && !walls[v]) { landStamp[v] = st; landDist[v] = d + 1; landFirstDir[v] = landFirstDir[u]; landQ[lTail++] = v; } }
          if (x > 0) { const v = u - 1; if (landStamp[v] !== st && owner[v] === myId && !walls[v]) { landStamp[v] = st; landDist[v] = d + 1; landFirstDir[v] = landFirstDir[u]; landQ[lTail++] = v; } }
        }
        if (candidates.length > 0) {
          candidates.sort((a, b) => b.rough - a.rough);
          const checkN = Math.min(candidates.length, 6);
          for (let i = 0; i < checkN; i++) {
            const fc = candidates[i];
            const dirs = [];
            if (fc.y > 0 && owner[fc.u - W] !== myId && !walls[fc.u - W]) dirs.push(0);
            if (fc.x + 1 < W && owner[fc.u + 1] !== myId && !walls[fc.u + 1]) dirs.push(1);
            if (fc.y + 1 < H && owner[fc.u + W] !== myId && !walls[fc.u + W]) dirs.push(2);
            if (fc.x > 0 && owner[fc.u - 1] !== myId && !walls[fc.u - 1]) dirs.push(3);
            const r = bestRectFrom(fc.x, fc.y, dirs, myId, owner, trail, ticksLeft - fc.d, reqMargin, maxLoopPerim);
            if (!r) continue;
            const totalRate = r.value / (fc.d + r.perim) + Math.min(r.gain, 120) * 0.008;
            if (!bestFrontier || totalRate > bestFrontier.totalRate) {
              bestFrontier = { totalRate, firstDir: fc.firstDir };
            }
          }
        }
      }

      if (hereBest && (!bestFrontier || hereBest.score >= bestFrontier.totalRate * 0.92)) {
        const nx1 = mx + DX[hereBest.outDir], ny1 = my + DY[hereBest.outDir];
        plan = {
          phase: (hereBest.corner1X === nx1 && hereBest.corner1Y === ny1) ? "side" : "out",
          outDir: hereBest.outDir,
          sideDir: hereBest.sideDir,
          corner1X: hereBest.corner1X,
          corner1Y: hereBest.corner1Y,
          corner2X: hereBest.corner2X,
          corner2Y: hereBest.corner2Y,
          createdTick: tick,
        };
        return hereBest.outDir;
      }
      if (bestFrontier) return bestFrontier.firstDir;
      if (hereBest) {
        const nx1 = mx + DX[hereBest.outDir], ny1 = my + DY[hereBest.outDir];
        plan = {
          phase: (hereBest.corner1X === nx1 && hereBest.corner1Y === ny1) ? "side" : "out",
          outDir: hereBest.outDir,
          sideDir: hereBest.sideDir,
          corner1X: hereBest.corner1X,
          corner1Y: hereBest.corner1Y,
          corner2X: hereBest.corner2X,
          corner2Y: hereBest.corner2Y,
          createdTick: tick,
        };
        return hereBest.outDir;
      }

      // Safe fallback on own land (prevents DEATH i=32 pocket traps!).
      let best = pool[0], bestSc = -1e9;
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        const edgePen = (c.nx === 0 || c.nx === W - 1 || c.ny === 0 || c.ny === H - 1) ? 8 : 0;
        const sc =
          (c.owner === myId ? 120 : 0) +
          (c.headOnRisk === 0 ? 100 : -200) +
          (c.slack >= 1 ? 60 : 0) +
          Math.min(c.enemyD, 20) * 2.5 +
          c.openNbrs * 6 -
          edgePen +
          rng() * 0.1;
        if (sc > bestSc) { bestSc = sc; best = c; }
      }
      return best.dir;
    }

    // 10. Outside own land with no active plan: close efficiently or safely extend.
    const gainInfo = myOut > 0 ? exactCloseGain(myId, owner, trail) : { gain: 0, steal: 0 };
    const closeGain = gainInfo.gain;
    let best = pool[0], bestSc = -1e9;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      let sc = 0;
      if (c.slack >= 2) sc += 600;
      else if (c.slack >= 1) sc += 400;
      else sc += c.slack * 80;

      if (c.owner === myId) {
        sc += 55 + Math.min(closeGain, 100) * 1.2;
      } else {
        if (c.slack >= 2 && closeGain < 35 && ticksLeft > c.totalR + 4) {
          sc += 35 + Math.min(c.enemyD, 18) * 1.4 - c.homeD * 2.0;
        } else {
          sc -= c.totalR * 14;
        }
      }
      sc += c.openNbrs * 2 + rng() * 0.05;
      if (sc > bestSc) { bestSc = sc; best = c; }
    }
    return best.dir;
  };
}

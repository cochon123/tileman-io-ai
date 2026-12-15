export default function factory(rng, { W, H, LIMIT, count, walls, layout }) {
  const N = W * H;
  const dx = [0, 1, 0, -1];
  const dy = [-1, 0, 1, 0];

  // Preallocated typed arrays for zero-allocation ticks
  const enemyDist = new Int16Array(N);
  const enemyNextDanger = new Uint8Array(N);
  const bfsQueue = new Uint16Array(N);
  const bfsDist = new Int16Array(N);
  const seen = new Int32Array(N);
  const myTrailCells = new Uint16Array(N);
  const enemyTrailTarget = new Uint8Array(N);
  const enemyHomeDist = new Int16Array(count + 1);
  const enemyTrailDist = new Int16Array(N);

  // Precompute wall proximity / static open-space score per cell
  const openScore = new Uint8Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      if (walls[idx]) continue;
      let free = 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + dx[d];
        const ny = y + dy[d];
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && !walls[ny * W + nx]) {
          free++;
        }
      }
      openScore[idx] = free;
    }
  }

  let stamp = 1;
  let myTrailLen = 0;
  let exitX = -1;
  let exitY = -1;
  let loopTurnSide = 1; // 1 (right) or 3 (left)

  function nextStamp() {
    stamp++;
    if (stamp >= 0x3fffffff) {
      seen.fill(0);
      stamp = 1;
    }
    return stamp;
  }

  // BFS from (sx, sy) avoiding walls and own trail, forbidding immediate return to (forbidX, forbidY)
  // Returns { homeDist, reachCount, safeHome, homeX, homeY, bestKillDist, bestKillScore }
  function probeCandidate(sx, sy, sdir, x, y, id, owner, trail, maxExplore) {
    const sIdx = sy * W + sx;
    const isHome = owner[sIdx] === id;
    const st = nextStamp();
    let head = 0;
    let tail = 0;

    bfsQueue[tail++] = sIdx;
    bfsDist[sIdx] = 0;
    seen[sIdx] = st;

    let homeDist = isHome ? 0 : 9999;
    let safeHome = isHome && !enemyNextDanger[sIdx];
    let homeX = sx;
    let homeY = sy;
    let reachCount = 0;
    let openAreaBonus = 0;
    let bestKillGain = 0;

    const forbidIdx = y * W + x;

    while (head < tail && reachCount < maxExplore) {
      const cur = bfsQueue[head++];
      const d = bfsDist[cur];
      reachCount++;

      const cx = cur % W;
      const cy = (cur / W) | 0;

      if (!isHome && owner[cur] === id && d < homeDist) {
        homeDist = d;
        homeX = cx;
        homeY = cy;
      }

      if (owner[cur] !== id) {
        openAreaBonus += owner[cur] === 0 ? 1.0 : 1.4;
      }

      const tr = trail[cur];
      if (tr > 0 && tr !== id) {
        const eh = enemyHomeDist[tr];
        // d + 1 steps from (x, y): we hit trail on tick d, enemy closes on tick eh - 1
        // Actually from (sx, sy) at d: total ticks from current pos is d + 1.
        // We win if d + 1 <= eh (or even d + 1 <= eh + 1 if enemy doesn't retreat immediately)
        const totalD = d + 1;
        if (totalD <= eh) {
          const g = 1200 / (1 + totalD);
          if (g > bestKillGain) bestKillGain = g;
        } else if (totalD <= eh + 3) {
          const g = 250 / (1 + totalD);
          if (g > bestKillGain) bestKillGain = g;
        }
      }

      if (d >= 24) continue;

      for (let dir = 0; dir < 4; dir++) {
        const nx = cx + dx[dir];
        const ny = cy + dy[dir];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nIdx = ny * W + nx;
        if (d === 0 && nIdx === forbidIdx) continue;
        if (seen[nIdx] === st) continue;
        if (walls[nIdx] || trail[nIdx] === id) continue;
        // Do not step into a cell an enemy can hit on tick 0 if d===0? Actually here d>=0 expands further
        seen[nIdx] = st;
        bfsDist[nIdx] = d + 1;
        bfsQueue[tail++] = nIdx;
      }
    }

    if (!isHome && homeDist < 9999) {
      // Check if we can safely reach home without enemy catching trail
      safeHome = true;
    }

    return {
      homeDist,
      reachCount,
      safeHome,
      homeX,
      homeY,
      openAreaBonus,
      bestKillGain,
    };
  }

  return ({ me, players, owner, trail, tick }) => {
    const id = me.id;
    const x = me.x;
    const y = me.y;
    const d = me.dir;

    // Update exact trail cell list
    if (me.out === 0) {
      myTrailLen = 0;
      exitX = -1;
      exitY = -1;
    } else {
      if (myTrailLen === 0) {
        exitX = x;
        exitY = y;
        // Pick loop turn side toward more open/safe half of the map
        const leftDir = (d + 3) & 3;
        const rightDir = (d + 1) & 3;
        let lSpace = 0;
        let rSpace = 0;
        for (let k = 1; k <= 8; k++) {
          const lx = x + dx[leftDir] * k;
          const ly = y + dy[leftDir] * k;
          if (lx >= 0 && ly >= 0 && lx < W && ly < H && !walls[ly * W + lx]) {
            lSpace += owner[ly * W + lx] === id ? 0.2 : 1.0;
          } else break;
        }
        for (let k = 1; k <= 8; k++) {
          const rx = x + dx[rightDir] * k;
          const ry = y + dy[rightDir] * k;
          if (rx >= 0 && ry >= 0 && rx < W && ry < H && !walls[ry * W + rx]) {
            rSpace += owner[ry * W + rx] === id ? 0.2 : 1.0;
          } else break;
        }
        loopTurnSide = rSpace >= lSpace ? 1 : 3;
      }
      myTrailCells[myTrailLen++] = y * W + x;
    }

    // 1. Multi-source BFS for enemies (enemyDist & enemyNextDanger)
    enemyDist.fill(9999);
    enemyNextDanger.fill(0);
    let eHead = 0;
    let eTail = 0;
    const est = nextStamp();

    for (let pi = 0; pi < players.length; pi++) {
      const q = players[pi];
      if (!q.alive || q.id === id) continue;
      const qIdx = q.y * W + q.x;
      enemyDist[qIdx] = 0;
      seen[qIdx] = est;
      // Seed valid 1-step moves (no 180 reverse)
      const qd = q.dir;
      for (let t = 0; t < 3; t++) {
        const nd = t === 0 ? qd : t === 1 ? (qd + 1) & 3 : (qd + 3) & 3;
        const nx = q.x + dx[nd];
        const ny = q.y + dy[nd];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nIdx = ny * W + nx;
        if (walls[nIdx]) continue;
        enemyNextDanger[nIdx] = 1;
        if (trail[nIdx] === q.id) continue;
        if (enemyDist[nIdx] > 1) {
          enemyDist[nIdx] = 1;
          seen[nIdx] = est;
          bfsQueue[eTail++] = nIdx;
        }
      }
    }

    while (eHead < eTail) {
      const cur = bfsQueue[eHead++];
      const cd = enemyDist[cur];
      if (cd >= 26) continue;
      const cx = cur % W;
      const cy = (cur / W) | 0;
      for (let dir = 0; dir < 4; dir++) {
        const nx = cx + dx[dir];
        const ny = cy + dy[dir];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nIdx = ny * W + nx;
        if (seen[nIdx] === est || walls[nIdx]) continue;
        seen[nIdx] = est;
        enemyDist[nIdx] = cd + 1;
        bfsQueue[eTail++] = nIdx;
      }
    }

    // 2. For nearby enemies with out > 0, compute their exact distance back to their home
    enemyHomeDist.fill(9999);
    for (let pi = 0; pi < players.length; pi++) {
      const q = players[pi];
      if (!q.alive || q.id === id || q.out === 0) continue;
      const manh = Math.abs(q.x - x) + Math.abs(q.y - y);
      if (manh > 28) continue;
      const qst = nextStamp();
      let qh = 0;
      let qt = 0;
      const qIdx = q.y * W + q.x;
      bfsQueue[qt++] = qIdx;
      bfsDist[qIdx] = 0;
      seen[qIdx] = qst;
      let foundHome = 9999;
      while (qh < qt) {
        const cur = bfsQueue[qh++];
        const cd = bfsDist[cur];
        if (cd >= 20) break;
        if (cd > 0 && owner[cur] === q.id) {
          foundHome = cd;
          break;
        }
        const cx = cur % W;
        const cy = (cur / W) | 0;
        for (let dir = 0; dir < 4; dir++) {
          if (cd === 0 && dir === ((q.dir + 2) & 3)) continue;
          const nx = cx + dx[dir];
          const ny = cy + dy[dir];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const nIdx = ny * W + nx;
          if (seen[nIdx] === qst || walls[nIdx] || trail[nIdx] === q.id) continue;
          seen[nIdx] = qst;
          bfsDist[nIdx] = cd + 1;
          bfsQueue[qt++] = nIdx;
        }
      }
      enemyHomeDist[q.id] = foundHome;
    }

    // 3. Min enemy distance to our existing trail
    let minEnemyTrailDist = 9999;
    for (let i = 0; i < myTrailLen; i++) {
      const ed = enemyDist[myTrailCells[i]];
      if (ed < minEnemyTrailDist) minEnemyTrailDist = ed;
    }

    // 4. If we are inside territory (me.out === 0), also find distance to nearest frontier
    let frontierTargetX = -1;
    let frontierTargetY = -1;
    if (me.out === 0) {
      const fst = nextStamp();
      let fh = 0;
      let ft = 0;
      const startIdx = y * W + x;
      bfsQueue[ft++] = startIdx;
      bfsDist[startIdx] = 0;
      seen[startIdx] = fst;
      let bestFrontierScore = -1e9;
      while (fh < ft) {
        const cur = bfsQueue[fh++];
        const cd = bfsDist[cur];
        if (cd > 22) break;
        const cx = cur % W;
        const cy = (cur / W) | 0;
        if (owner[cur] !== id) {
          // Candidate frontier cell just outside our territory!
          const ed = enemyDist[cur];
          const sc = Math.min(ed, 16) * 2.5 - cd * 1.4 + (owner[cur] === 0 ? 4 : 6) + openScore[cur] * 1.5;
          if (sc > bestFrontierScore) {
            bestFrontierScore = sc;
            frontierTargetX = cx;
            frontierTargetY = cy;
          }
          continue; // Don't expand past frontier
        }
        for (let dir = 0; dir < 4; dir++) {
          if (cd === 0 && dir === ((d + 2) & 3)) continue;
          const nx = cx + dx[dir];
          const ny = cy + dy[dir];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const nIdx = ny * W + nx;
          if (seen[nIdx] === fst || walls[nIdx]) continue;
          seen[nIdx] = fst;
          bfsDist[nIdx] = cd + 1;
          bfsQueue[ft++] = nIdx;
        }
      }
    }

    // 5. Evaluate the 3 legal candidate directions
    const cands = [d, (d + 1) & 3, (d + 3) & 3];
    const ticksLeft = LIMIT - tick;
    let bestDir = d;
    let bestScore = -1e12;

    for (let ci = 0; ci < 3; ci++) {
      const dir = cands[ci];
      const nx = x + dx[dir];
      const ny = y + dy[dir];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nIdx = ny * W + nx;
      if (walls[nIdx] || trail[nIdx] === id) continue;

      const probe = probeCandidate(nx, ny, dir, x, y, id, owner, trail, 450);
      const hd = probe.homeDist;

      let score = rng() * 0.05;

      // Immediate kill check!
      const hitEnemyTrail = trail[nIdx] > 0 && trail[nIdx] !== id;
      if (hitEnemyTrail) {
        score += 5000;
      }

      // Head-on collision risk on tick t
      if (enemyNextDanger[nIdx]) {
        // Avoid head-on unless we're literally trapped or it's an enemy trail kill
        score -= hitEnemyTrail ? 400 : 3500;
      }

      // Dead-end / unreachable home check
      if (hd >= 9999) {
        score -= 100000;
      } else if (probe.reachCount < 18) {
        score -= (18 - probe.reachCount) * 400;
      }

      // Exact safety check: can an enemy hit our trail before we get home?
      // Need hd + 1 < minEnemyTrailDist AND hd + 1 < enemyDist[nIdx]
      const worstEnemyOnTrail = Math.min(minEnemyTrailDist, owner[nIdx] === id ? 9999 : enemyDist[nIdx]);
      const slack = worstEnemyOnTrail - (hd + 1); // >= 1 means guaranteed safe if we retreat next tick

      // Timeout safety check: must close before LIMIT
      const timeSlack = ticksLeft - 1 - hd;
      if (timeSlack <= 1 && me.out > 0) {
        score -= hd * 2000;
        if (owner[nIdx] === id) score += 4000;
      }

      if (me.out > 0) {
        if (slack <= 1) {
          // Emergency retreat!
          score -= hd * 1500;
          if (owner[nIdx] === id) score += 3000;
          // Among equally short paths home, prefer higher slack / less enemy danger
          score += Math.min(enemyDist[nIdx], 15) * 20;
        } else {
          // Normal loop construction
          const safeMaxOut = Math.min(14, Math.max(3, Math.floor((worstEnemyOnTrail - 3) * 0.45)));
          const wantClose = me.out >= safeMaxOut * 2.2 || slack <= 3 || (ticksLeft <= 20 && hd + 3 >= ticksLeft);

          if (wantClose) {
            // Head home, preferring closing AWAY from exitPoint to maximize enclosed area!
            score -= hd * 80;
            const spanFromExit = Math.abs(nx - exitX) + Math.abs(ny - exitY);
            if (owner[nIdx] === id) {
              score += 120 + spanFromExit * 18 + me.out * 10;
            } else {
              score += spanFromExit * 4;
            }
          } else {
            // Expand loop!
            if (owner[nIdx] === id) {
              // Don't close prematurely on a tiny 1-2 cell loop unless very crowded
              const span = Math.abs(nx - exitX) + Math.abs(ny - exitY);
              if (me.out >= 4 && span >= 3) {
                score += 60 + span * 12;
              } else {
                score -= 25;
              }
            } else {
              // Outside territory: balance expanding & turning smoothly into a rectangle
              const desiredHd = Math.min(safeMaxOut, Math.max(2, Math.floor(me.out * 0.4) + 1));
              score -= Math.abs(hd - desiredHd) * 18;
              score += Math.min(enemyDist[nIdx], 16) * 5;
              score += openScore[nIdx] * 4;
              // Prefer turning in consistent loopTurnSide when turning
              if (dir === ((d + loopTurnSide) & 3) && me.out >= safeMaxOut) {
                score += 22;
              }
              if (dir === d && hd < desiredHd) {
                score += 18;
              }
              if (owner[nIdx] > 0) score += 6; // Stealing enemy territory is extra valuable
            }
          }
        }
      } else {
        // Currently inside territory (me.out === 0)
        if (frontierTargetX >= 0) {
          const curDist = Math.abs(x - frontierTargetX) + Math.abs(y - frontierTargetY);
          const newDist = Math.abs(nx - frontierTargetX) + Math.abs(ny - frontierTargetY);
          score += (curDist - newDist) * 28;
        }
        if (owner[nIdx] !== id) {
          // Exiting territory: only exit if safe!
          if (slack <= 1) {
            score -= 1500;
          } else {
            score += Math.min(enemyDist[nIdx], 16) * 6 + openScore[nIdx] * 5;
            if (owner[nIdx] > 0) score += 8;
          }
        } else {
          // Inside territory: keep away from dangerous enemies, move toward frontier
          score += Math.min(enemyDist[nIdx], 10) * 3 + openScore[nIdx] * 2;
        }
      }

      // Opportunistic kill pursuit (only when safe!)
      if (probe.bestKillGain > 0 && slack >= 2) {
        score += probe.bestKillGain;
      }

      // Mild bonus for large open reachable space
      score += Math.min(probe.openAreaBonus, 200) * 0.15;

      if (score > bestScore) {
        bestScore = score;
        bestDir = dir;
      }
    }

    return bestDir;
  };
}

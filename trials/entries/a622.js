export default function factory(rng, {W, H, LIMIT, walls}) {
  const N = W * H;
  const delta = [-W, 1, W, -1];
  const adj = Array.from({length: 4}, () => new Int16Array(N));
  const xs = new Int16Array(N), ys = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    const x = i % W, y = (i / W) | 0;
    xs[i] = x; ys[i] = y;
    for (let d = 0; d < 4; d++) {
      const j = i + delta[d];
      const ok = [y > 0, x < W-1, y < H-1, x > 0][d];
      adj[d][i] = ok && !walls[j] ? j : -1;
    }
  }

  const queue = new Int16Array(N), distance = new Int16Array(N);
  const parent = new Int8Array(N), visited = new Int32Array(N);
  const pressure = new Int16Array(N);
  const rays = Array.from({length:4}, () => new Uint8Array(N));
  const stride = W + 1, sums = new Int32Array(stride * (H+1));
  const integral=new Int32Array(N), potential=new Int32Array(N);
  let serial = 0, plan = [], at = 0, exposed = [];
  let pos, id, me, owner, trail, tick, enemies, threatDirs;

  function legal(d) {
    const v = adj[d][pos];
    return d !== (me.dir ^ 2) && v >= 0 && trail[v] !== id;
  }
  function man(a,b) { return Math.abs(xs[a]-xs[b]) + Math.abs(ys[a]-ys[b]); }
  function near(i) {
    let result = 255;
    for (const q of enemies) result = Math.min(result, Math.abs(xs[i]-q.x) + Math.abs(ys[i]-q.y));
    return result;
  }
  function dirsTo(target) {
    const back = [];
    while (target !== pos) {
      const d = parent[target];
      back.push(d);
      target -= delta[d];
    }
    return back.reverse();
  }
  function nextFrom(path) {
    plan = path;
    at = 1;
    return plan[0];
  }
  function retreat(forced = -1) {
    const tag = ++serial;
    queue[0] = pos;
    visited[pos] = tag;
    let end = 1;
    for (let j = 0; j < end; j++) {
      const i = queue[j];
      for (let k = 0; k < 4; k++) {
        const d = (me.dir + [0,1,3,2][k]) & 3;
        const v = adj[d][i];
        if (v < 0 || visited[v] === tag || trail[v] === id ||
            (j === 0 && (!legal(d) || threatDirs[d] || (forced >= 0 && d !== forced)))) continue;
        visited[v] = tag;
        parent[v] = d;
        if (owner[v] === id) return dirsTo(v);
        queue[end++] = v;
      }
    }
    return [];
  }
  function makeFields() {
    pressure.fill(255);
    let end = 0;
    for (const q of enemies) {
      const v = q.y * W + q.x;
      queue[end++] = v; pressure[v] = 0;
    }
    for (let j = 0; j < end; j++) {
      const i = queue[j], dist = pressure[i]+1;
      for (let d = 0; d < 4; d++) {
        const v = adj[d][i];
        if (v >= 0 && pressure[v] > dist) {
          pressure[v] = dist;
          queue[end++] = v;
        }
      }
    }
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        const i = y*W+x, j = (y+1)*stride+x+1;
        if (!walls[i] && owner[i] !== id) row += owner[i] ? 15 : 10;
        sums[j] = row + sums[j-stride];
      }
    }
    for(let y=0; y<H; y++) {
      for(let x=0; x<W; x++) {
        const j=y*stride+x;
        integral[y*W+x]=sums[j]+sums[j+1]+sums[j+stride]+sums[j+stride+1];
      }
    }
    for (let d = 0; d < 4; d++) {
      const ray = rays[d], forward = delta[d] < 0;
      let i = forward ? 0 : N-1, step = forward ? 1 : -1;
      for (let j = 0; j < N; j++, i += step) {
        const v = adj[d][i];
        ray[i] = v < 0 || owner[v] === id || trail[v] === id ? 0 : 1 + ray[v];
      }
    }
  }
  function value(a,b,c,f) {
    const x1 = Math.min(xs[a],xs[b],xs[c],xs[f]), x2 = 1+Math.max(xs[a],xs[b],xs[c],xs[f]);
    const y1 = Math.min(ys[a],ys[b],ys[c],ys[f])*stride, y2 = (1+Math.max(ys[a],ys[b],ys[c],ys[f]))*stride;
    return (sums[y2+x2]-sums[y2+x1]-sums[y1+x2]+sums[y1+x1])/10;
  }

  function expand() {
    makeFields();
    queue[0] = pos; distance[pos] = 0; potential[pos]=0;
    visited[pos] = ++serial;
    let end = 1;
    const launches = [];
    for (let j = 0; j < end; j++) {
      const i = queue[j], dist = distance[i];
      for (let d = 0; d < 4; d++) {
        const v = adj[d][i];
        if (v < 0 || (j === 0 && (!legal(d) || threatDirs[d]))) continue;
        if (owner[v] !== id) {
          if(dist>60) continue;
          const priority = Math.min(50, pressure[v]) / (4+dist*0.5) + rng()*3;
          launches.push({i, d, dist, priority});
        } else if (visited[v] !== serial) {
          queue[end++] = v; visited[v] = serial;
          distance[v] = dist+1; parent[v] = d;
          potential[v]=potential[i]+((d&1) ? 0 : integral[v]-integral[i]);
        }
      }
    }
    launches.sort((a,b) => b.priority-a.priority);
    let best = 0, bestStart = pos, bestLens, bestDirs;
    for (let index = 0; index < Math.min(48, launches.length); index++) {
      const {i,d,dist} = launches[index];
      const budget = Math.min(LIMIT-tick-dist, pressure[i]*1.8+3, 120);
      if (budget < 3) continue;
      const inc = delta[d], rev = d^2, r1 = rays[d][i];
      for (const side of [(d+1)&3,(d+3)&3]) {
        const ds = delta[side];
        function consider(n,k,t,u,a,b,c,f) {
          const length = n+k+t+u;
          if (length+dist > LIMIT-tick || length > budget) return;
          const space = Math.min(pressure[i+inc],pressure[a],pressure[b],pressure[c],
            pressure[i+(n>>1)*inc],pressure[a+(k>>1)*ds],pressure[b-(t>>1)*inc]);
          const risk = length + Math.min(4, dist*.2) - space;
          if (risk > 2 + space*.8) return;
          let area=0;
          if(visited[f]===serial) {
            const cross=(d&1) ? integral[b]-integral[a]+integral[f]-integral[c] :
              integral[a]-integral[i]+integral[c]-integral[b];
            area=Math.abs(potential[i]+cross-potential[f])/40;
          }
          const gain = Math.max(length-1, area+.55*(length-1));
          const score = gain / (length+dist+1) / (1+1.18*Math.max(0,risk+1)/Math.max(3,space));
          if (score > best) {
            best = score; bestStart = i;
            bestLens = [n,k,t,u]; bestDirs = [d,side,rev,side^2];
          }
        }
        const straight = i+r1*inc;
        if (adj[d][straight]>=0 && r1+1 <= budget)
          consider(r1+1,0,0,0,adj[d][straight],adj[d][straight],adj[d][straight],adj[d][straight]);
        for (let n=1; n <= r1 && n < budget-1; n += n<7 ? 1 : n<18 ? 2 : 4) {
          const a = i+n*inc, r2 = rays[side][a];
          const maxK = Math.min(r2+1, budget-n);
          for (let k=1; k<=maxK; k+= k<7 ? 1 : k<18 ? 2 : 4) {
            const b = a+k*ds;
            if (k===r2+1) {
              if (adj[side][b-ds]>=0) consider(n,k,0,0,a,b,b,b);
              break;
            }
            const r3 = rays[rev][b], end3 = b-r3*inc;
            if (n+k+r3+1<=budget && adj[rev][end3]>=0) {
              const c = end3-inc;
              consider(n,k,r3+1,0,a,b,c,c);
            }
            if (r3 < n || n+n+k>=budget) continue;
            const c = b-n*inc, r4 = rays[side^2][c];
            if (r4>=k || adj[side^2][c-r4*ds]<0) continue;
            consider(n,k,n,r4+1,a,b,c,c-(r4+1)*ds);
          }
        }
      }
    }
    if (!bestLens) return [];
    const path = dirsTo(bestStart);
    for (let leg=0; leg<4; leg++) for (let j=0;j<bestLens[leg];j++) path.push(bestDirs[leg]);
    return path;
  }

  let launch=-1, lastRefit=-100;
  const homeTag=new Int32Array(N);
  let homeSerial=0;

  // Inside our territory a line integral of the weighted tile map is
  // path-independent. Closing the walk against this potential gives its area.
  function homePotential(root) {
    const tag=++homeSerial;
    queue[0]=root; homeTag[root]=tag; potential[root]=0;
    let end=1;
    for(let j=0;j<end;j++) {
      const i=queue[j];
      for(let d=0;d<4;d++) {
        const v=adj[d][i];
        if(v<0 || homeTag[v]===tag || owner[v]!==id) continue;
        queue[end++]=v; homeTag[v]=tag;
        potential[v]=potential[i]+((d&1)?0:integral[v]-integral[i]);
      }
    }
  }
  function refit() {
    if(launch<0 || owner[launch]!==id || !exposed.length) return [];
    makeFields();
    homePotential(launch);
    let line=0, threat=255, last=launch;
    for(const i of exposed) {
      threat=Math.min(threat,pressure[i]);
      if(xs[i]===xs[last]) line+=integral[i]-integral[last];
      last=i;
    }
    const budget=Math.min(100,Math.floor(threat*1.28+3),LIMIT-tick);
    const used=exposed.length, nums=[0,0,0,0], dirs=[0,0,0,0];
    let best=0, bestPath=[];
    function score(length, areaLine, riskDist, end) {
      const risk=length-riskDist;
      if(risk>Math.max(3,riskDist*.3)) return 0;
      const spent=length+used-1;
      const area=(homeTag[end]===homeSerial ? Math.abs(areaLine-potential[end])/40 : 0);
      return Math.max(spent,area+.55*spent)/(length+used) /
        (1+2.6*Math.max(0,risk+.7)/Math.max(2,riskDist));
    }
    // Preserve an existing route when the new shape does not improve it.
    let cur=pos, total=line, safe=threat;
    for(let j=at;j<plan.length;j++) {
      const d=plan[j], v=adj[d][cur];
      if(v<0 || trail[v]===id || (j===at && (!legal(d)||threatDirs[d]))) break;
      if(!(d&1)) total+=integral[v]-integral[cur];
      if(owner[v]===id) {
        best=score(j-at+1,total,safe,v)*1.012;
        if(best>0) bestPath=plan.slice(at,j+1);
        break;
      }
      safe=Math.min(safe,pressure[v]); cur=v;
    }
    function search(i,d,leg,spent,sum,safe) {
      const ray=rays[d][i], inc=delta[d], open=i+ray*inc;
      const f=adj[d][open], length=spent+ray+1;
      dirs[leg]=d;
      if(f>=0 && owner[f]===id && trail[f]!==id && length<=budget) {
        const nextLine=sum+((d&1)?0:integral[f]-integral[i]);
        const margin=Math.min(safe,pressure[open],pressure[i+(ray>>1)*inc]);
        const candidate=score(length,nextLine,margin,f);
        if(candidate>best) {
          // All three-segment orthogonal paths are simple.
          best=candidate; nums[leg]=ray+1;
          bestPath=[];
          for(let k=0;k<=leg;k++) for(let z=0;z<nums[k];z++) bestPath.push(dirs[k]);
        }
      }
      if(leg===2) return;
      let margin=safe;
      for(let n=1;n<=ray && spent+n<budget;n++) {
        const a=i+n*inc;
        margin=Math.min(margin,pressure[a]);
        if(spent+n>margin*1.3+3) break;
        if(n>10 && (n&1)) continue;
        const s=sum+((d&1)?0:integral[a]-integral[i]);
        nums[leg]=n;
        search(a,(d+1)&3,leg+1,spent+n,s,margin);
        search(a,(d+3)&3,leg+1,spent+n,s,margin);
      }
    }
    for(let d=0;d<4;d++) if(legal(d) && !threatDirs[d]) search(pos,d,0,0,line,threat);
    return bestPath;
  }

  const history = Array.from({length:17},()=>[]);
  const enemyTags = new Int32Array(N), enemyQueue = new Int16Array(N), enemyDepth = new Uint8Array(N);
  const target = new Uint8Array(17), homeTime = new Uint8Array(17);
  const firstDir = new Uint8Array(N);
  let enemySerial = 0;

  function earliestReturn(q, limit) {
    const head=q.y*W+q.x;
    if(owner[head]===q.id) return 1;
    const tag=++enemySerial;
    enemyTags[head]=tag; enemyQueue[0]=head; enemyDepth[head]=0;
    let end=1;
    for(let j=0;j<end;j++) {
      const i=enemyQueue[j], depth=enemyDepth[i]+1;
      if(depth>limit) break;
      for(let d=0;d<4;d++) {
        const v=adj[d][i];
        if(v<0 || enemyTags[v]===tag || trail[v]===q.id || (!j && d===(q.dir^2))) continue;
        if(owner[v]===q.id) return depth;
        enemyTags[v]=tag; enemyQueue[end++]=v; enemyDepth[v]=depth;
      }
    }
    return limit+1;
  }
  function intercept() {
    target.fill(0);
    const limit=me.out ? 13 : 22;
    let radius=0;
    for(const q of enemies) {
      const track=history[q.id];
      if(!q.out || !track.length) continue;
      let dist=255;
      for(const v of track) dist=Math.min(dist,man(v,pos));
      if(dist>limit) continue;
      const back=earliestReturn(q,limit);
      homeTime[q.id]=back;
      if(dist>back+3) continue;
      radius=Math.max(radius,Math.min(limit,back+3,dist+5));
      target[q.id]=1;
    }
    if(!radius) return -1;
    const tag=++serial;
    queue[0]=pos; visited[pos]=tag; distance[pos]=0;
    let end=1, best=0, choice=-1;
    for(let j=0;j<end;j++) {
      const i=queue[j], depth=distance[i]+1;
      if(depth>radius) break;
      for(let d=0;d<4;d++) {
        const v=adj[d][i];
        if(v<0 || visited[v]===tag || trail[v]===id || (!j && (!legal(d)||threatDirs[d]))) continue;
        queue[end++]=v; visited[v]=tag; distance[v]=depth; parent[v]=d;
        firstDir[v]=j ? firstDir[i] : d;
        const victim=trail[v];
        if(!target[victim] || depth>homeTime[victim]+3) continue;
        let score=22-depth*.65-Math.max(0,depth-homeTime[victim])*3;
        if(score<best) continue;
        let exposedSteps=0, minVic=255, minThird=255, node=v;
        for(let k=depth;k>0;k--) {
          if(owner[node]!==id) {
            exposedSteps++;
            for(const q of enemies) {
              const dd=man(node,q.y*W+q.x);
              if(q.id===victim) minVic=Math.min(minVic,dd);
              else minThird=Math.min(minThird,dd);
            }
          }
          node-=delta[parent[node]];
        }
        if(me.out) for(const q of enemies) {
          const h=q.y*W+q.x;
          for(const p of exposed) {
            const dd=man(p,h);
            if(q.id===victim) minVic=Math.min(minVic,dd);
            else minThird=Math.min(minThird,dd);
          }
        }
        const slack=homeTime[victim]-depth;
        if(minVic<=depth || minThird<=depth+Math.min(8,exposedSteps)) continue;
        if(slack<0 && (minVic<depth+2*exposedSteps || exposedSteps>3)) continue;
        score-=exposedSteps*.28+((slack<0)?3:0);
        if(score>best) { best=score; choice=firstDir[v]; }
      }
    }
    return choice;
  }

  function fallback() {
    let best = -Infinity, choice = me.dir;
    for (let d=0; d<4; d++) if (legal(d)) {
      const v=adj[d][pos];
      let options=0;
      for (let k=0;k<4;k++) if (k!==(d^2) && adj[k][v]>=0 && trail[adj[k][v]]!==id) options++;
      const score = (threatDirs[d] ? -1000 : 0) + (owner[v]===id ? 100 : 0) +
        (options ? 10 : -100) + Math.min(near(v),15)*.3 + rng();
      if(score>best) {best=score; choice=d;}
    }
    return choice;
  }

  return obs => {
    ({me,owner,trail,tick}=obs);
    id=me.id; pos=me.y*W+me.x;
    enemies=obs.players.filter(q=>q.alive && q.id!==id);
    threatDirs = [0,0,0,0];
    for (const q of enemies) {
      const h=q.y*W+q.x;
      if (man(pos,h)!==2) continue;
      for (let d=0; d<4; d++) {
        const v=adj[d][pos];
        if (v<0) continue;
        for(let k=0;k<4;k++) if(k!==(q.dir^2) && adj[k][h]===v && trail[v]!==q.id) threatDirs[d]=1;
      }
    }
    if (me.out) { if(!exposed.length) launch=pos-delta[me.dir]; exposed.push(pos); }
    else {
      if(exposed.length) { plan=[]; at=0; }
      exposed=[];
    }
    for(const q of enemies) {
      if(q.out) history[q.id].push(q.y*W+q.x);
      else history[q.id].length=0;
    }
    for (let d=0;d<4;d++) {
      const v=adj[d][pos];
      if(legal(d) && !threatDirs[d] && trail[v] && trail[v]!==id) {
        plan=[]; at=0; return d;
      }
    }
    const attack=intercept();
    if(attack>=0) { plan=[]; at=0; return attack; }
    if(me.out && (tick-lastRefit>=5 || at>=plan.length)) {
      lastRefit=tick;
      const better=refit();
      if(better.length) { plan=better; at=0; }
    }
    if(at<plan.length && legal(plan[at]) && !threatDirs[plan[at]]) {
      const d=plan[at], next=adj[d][pos];
      if(owner[next]===id) return plan[at++];
      let currentDanger=255;
      for(const v of exposed) currentDanger=Math.min(currentDanger,near(v));
      let v=pos, danger=currentDanger, length=0, closed=false;
      for(let j=at;j<plan.length;j++) {
        v=adj[plan[j]][v]; length++;
        if(v<0 || trail[v]===id) break;
        if(owner[v]===id) {closed=true; break;}
        danger=Math.min(danger,near(v));
      }
      if(closed && danger>length) return plan[at++];
      if(closed) {
        const alternative=retreat(d);
        if(alternative.length) {
          let w=pos, runway=currentDanger;
          for(let j=0;j<alternative.length-1;j++) {
            w=adj[alternative[j]][w]; runway=Math.min(runway,near(w));
          }
          if(runway>alternative.length+1) return plan[at++];
        }
      }
      const escape=retreat();
      if(escape.length) return nextFrom(escape);
      if(closed) return plan[at++];
    }
    const path = me.out || owner[pos]!==id ? retreat() : expand();
    if(path.length) return nextFrom(path);
    plan=[]; at=0; return fallback();
  };
}

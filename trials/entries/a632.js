export default function factory(rng, { W, H, LIMIT, count, walls }) {
  const N = W * H, delta = [-W, 1, W, -1];
  const next = new Int32Array(4 * N);
  const dist = new Int16Array(N), queue = new Int32Array(N);
  const prev = new Uint8Array(N), danger = new Int16Array(N);
  const value = new Int32Array((W+1)*(H+1));
  const F=new Int32Array(N), pot=new Int32Array(N), ownQ=new Int32Array(N);
  const X = new Uint8Array(N), Y = new Uint8Array(N);
  for (let i=0; i<N; ++i) {
    const x=X[i]=i%W, y=Y[i]=i/W|0;
    for (let d=0;d<4;d++) {
      const j=i+delta[d];
      next[4*i+d] = (d===1 && x===W-1 || d===3 && !x || j<0 || j>=N || walls[j]) ? -1 : j;
    }
  }
  
  const flood = new Int32Array(N*2), slack=new Int16Array(N);
  const fort=new Uint8Array(N), worth=new Int16Array(count+1);
  const edist=new Int16Array(N), eq=new Int32Array(N);
  let shot=[], prey=0, landing=0, cooldown=0;
  let origin=0, heading=0, across=0, depth=0, width=0, canResize=false;
  let route=[], pos=0, departure=0, backup=[], exposed=[], guaranteed=false;

  return function decide({me,players,owner,trail,tick}) {
    const id=me.id, start=me.y*W+me.x, back=me.dir^2, left=LIMIT-tick;
    let closest=999, hunt=false, alive=0, top=0, rival=0;
    const blocked=[];
    for(const q of players) if(q.alive && q.id!==id) {
      alive++;
      const range=Math.abs(q.x-me.x)+Math.abs(q.y-me.y);
      closest=Math.min(closest,range);
      if(q.out && range<=q.out+10) hunt=true;
      if(q.area>top) {top=q.area; rival=q.id;}
      if(Math.abs(q.x-me.x)+Math.abs(q.y-me.y)===2) {
        const j=(q.y*W+q.x)*4;
        for(let d=0;d<4;d++) if(d!==(q.dir^2)) blocked.push(next[j+d]);
      }
    }

    const behind=top-me.area;
    const late=Math.max(0,1-left/60);
    const gamble=Math.min(1,Math.max(0,behind/(2*left)+.12))*late;
    const settled=behind<-(Math.max(45,6*left+players[rival-1].out*4)) && left<38;
    function homeExit(j,d,t=1) {
      for(let r=0;r<4;r++) if(r!==(d^2)) {
        const z=next[4*j+r];
        if(z<0 || owner[z]!==id) continue;
        let safe=true;
        for(const q of players) if(q.alive && q.id!==id) {
          const range=Math.abs(q.x-X[z])+Math.abs(q.y-Y[z]);
          if(range<=t+1 && !((range+t+1)&1)) {safe=false;break;}
        }
        if(safe && (t>=3 || homeExit(z,r,t+1))) return true;
      }
      return false;
    }
    function legal(d) {
      const j=next[start*4+d];
      return d!==back && j>=0 && trail[j]!==id && !blocked.includes(j);
    }
    let kill=-1;
    for(let d=0;d<4;d++) if(legal(d)) {
      const j=next[4*start+d];
      if(trail[j] && (alive===1 || owner[j]===id)) kill=d;
    }
    if(kill>=0) { route=[]; shot=[]; return kill; }
    if(shot.length) {
      if(players[prey-1].alive && players[prey-1].out && legal(shot[0])) return shot.shift();
      shot=[];
    }
    function canClose(q, limit) {
      const origin=q.x+q.y*W;
      edist.fill(-1);
      eq[0]=origin; edist[origin]=0;
      let size=1;
      for(let k=0;k<size;k++) {
        const i=eq[k], len=edist[i]+1;
        if(len>=limit) break;
        for(let d=0;d<4;d++) {
          if(!k && d===(q.dir^2)) continue;
          const j=next[4*i+d];
          if(j<0 || edist[j]!==-1 || trail[j]===q.id) continue;
          if(owner[j]===q.id) return true;
          edist[j]=len; eq[size++]=j;
        }
      }
      return false;
    }
    function intercept() {
      const cap=Math.min(left,alive===1?18:11);
      dist.fill(-1); dist[start]=0; queue[0]=start;
      let size=1, ignored=0;
      for(let k=0;k<size;k++) {
        const i=queue[k], len=dist[i]+1;
        if(len>cap) break;
        for(let d=0;d<4;d++) {
          const j=next[4*i+d];
          if(j<0 || dist[j]!==-1 || trail[j]===id || (!k && !legal(d))) continue;
          dist[j]=len; prev[j]=d; queue[size++]=j;
          const victim=trail[j];
          if(!victim || (ignored & (1<<victim))) continue;
          if(canClose(players[victim-1],len)) {ignored|=1<<victim; continue;}
          const path=[];
          let v=j, risk=false, off=0;
          while(v!==start) {
            const dir=prev[v];
            path.push(dir);
            if(owner[v]!==id) off++;
            for(const q of players) if(q.alive && q.id!==id) {
              const r=Math.abs(q.x-X[v])+Math.abs(q.y-Y[v]);
              if(owner[v]===id && !me.out) {
                if(r<=dist[v] && !((r+dist[v])%2)) risk=true;
              } else if(r<=len+(q.id===victim?0:off+4)) risk=true;
            }
            v-=delta[dir];
          }
          if(me.out) {
            const q=players[victim-1];
            for(const p of exposed) if(Math.abs(q.x-X[p])+Math.abs(q.y-Y[p])<=len) risk=true;
          }
          if(risk || (alive>1 && off>5)) continue;
          route=[]; shot=path.reverse(); prey=victim;
          return shot.shift();
        }
      }
      return -1;
    }
    if(!settled && hunt && (!me.out || alive===1 && exposed.length===me.out)) {
      const d=intercept();
      if(d>=0) return d;
    }

    let ready=false;
    function threats() {
      if(ready) return;
      ready=true;
      let size=0;
      danger.fill(255);
      for(const q of players) if(q.alive && q.id!==id) {
        const i=q.y*W+q.x;
        for(let d=0;d<4;d++) if(d!==(q.dir^2)) {
          const j=next[i*4+d];
          if(j>=0 && danger[j]>1 && trail[j]!==q.id) {
            danger[j]=1; flood[size++]=j;
          }
        }
      }
      for(let k=0;k<size;k++) {
        const i=flood[k], r=danger[i]+1;
        for(let p=i*4;p<i*4+4;p++) {
          const j=next[p];
          if(j>=0 && danger[j]===255) { danger[j]=r; flood[size++]=j; }
        }
      }
    }
    function escape(d) {
      const first=next[start*4+d];
      let budget=danger[first];
      for(const p of exposed) if(danger[p]<budget) budget=danger[p];
      if(gamble>0) budget+=Math.floor((budget-2)*gamble*1.6);
      if(budget<3) return null;
      dist.fill(-1);
      queue[0]=first; dist[first]=1; slack[first]=budget; prev[first]=d;
      dist[start]=0;
      let end=1, shortest=budget, best=-1;
      for(let k=0;k<end;k++) {
        const i=queue[k], len=dist[i]+1;
        if(len>shortest || slack[i]<=len) continue;
        for(let t=0;t<4;t++) {
          const j=next[4*i+t];
          if(j<0 || trail[j]===id) continue;
          const margin=Math.min(slack[i],danger[j]+Math.floor(Math.max(0,danger[j]-2)*gamble*1.5));
          if(margin<=len) continue;
          if(dist[j]!==-1) {
            if(dist[j]<len || margin<=slack[j]) continue;
          } else if(owner[j]!==id) queue[end++]=j;
          dist[j]=len; slack[j]=margin; prev[j]=t;
          if(owner[j]===id && (best<0 || margin>slack[best])) {
            best=j; shortest=len;
          }
        }
      }
      if(best<0) return null;
      const path=[];
      while(best!==first) {path.push(prev[best]); best-=delta[prev[best]];}
      return path.reverse();
    }
    function commit() {
      const d=route[pos], j=next[4*start+d];
      if(owner[j]===id) {route=[]; return d;}
      if(!guaranteed) {
        threats();
        let i=start, safe=255;
        for(const p of exposed) safe=Math.min(safe,danger[p]);
        for(let k=pos;k<route.length;k++) {
          i=next[4*i+route[k]]; safe=Math.min(safe,danger[i]);
          if(owner[i]===id) break;
        }
        if(safe>route.length-pos && owner[i]===id) {
          guaranteed=true; landing=i;
        }
        else {
          const exit=escape(d);
          if(!exit) {
            if(backup.length && legal(backup[0])) {
              landing=start;
              for(const t of backup) landing+=delta[t];
              canResize=false; route=backup; pos=1; departure=-1; guaranteed=true;
              return route[0];
            }
            return -1;
          }
          backup=exit;
        }
      }
      pos++; exposed.push(j); return d;
    }
    if(!me.out) {exposed=[]; backup=[]; guaranteed=false;}
    if(guaranteed && owner[landing]!==id) {
      route=[]; backup=[]; guaranteed=false;
    }
    if(guaranteed && route.length-pos>=5 && (tick&1)===0) {
      let contested=false;
      for(const q of players) if(q.alive && q.id!==id && q.out>1 &&
          Math.abs(q.x-X[landing])+Math.abs(q.y-Y[landing])<route.length-pos+5) contested=true;
      if(contested) {
        for(let r=-2;r<=2 && guaranteed;r++) for(let t=-2;t<=2;t++) {
          const z=landing+r*W+t;
          if(trail[z] && trail[z]!==id) {
            const exit=escapeHome();
            if(exit) {
              route=exit; pos=0; departure=-1; canResize=false;
              landing=start;
              for(const d of route) landing+=delta[d];
            }
            break;
          }
        }
      }
    }
    function escapeHome() {
      threats();
      let best=null;
      for(let d=0;d<4;d++) if(legal(d)) {
        const j=next[4*start+d];
        if(owner[j]===id) return [d];
        const path=escape(d);
        if(path && (!best || path.length+1<best.length)) best=[d,...path];
      }
      return best && best.length<route.length-pos?best:null;
    }
    if(pos<route.length && legal(route[pos]) && (!settled || me.out)) {
      if(!me.out && pos<departure && owner[next[4*start+route[pos]]]===id &&
         (closest>6 || homeExit(next[4*start+route[pos]],route[pos]))) return route[pos++];
      if(me.out && pos>departure) {
        if(canResize && me.out<=depth+width && 
           (me.out===depth || me.out===depth+width || (me.out%3===0 && !guaranteed))) {
          threats();
          if(guaranteed) backup=route.slice(pos);
          plan(true);
        }
        let d=commit();
        if(d>=0) return d;
      }
    }
    route=[];
    if(settled && !me.out) {
      let easy=-1, best=-999;
      for(let d=0;d<4;d++) if(legal(d)) {
        const j=next[4*start+d];
        if(owner[j]!==id) continue;
        let s=homeExit(j,d)?20:0;
        for(let r=0;r<4;r++) if(owner[next[4*j+r]]===id) s+=2;
        if(s>best) {best=s; easy=d;}
      }
      if(easy>=0) return easy;
    }
    // Shortest access paths through our land, or shortest return if displaced.
    dist.fill(-1); dist[start]=0; queue[0]=start;
    let end=1;
    for(let k=0;k<end;k++) {
      const i=queue[k];
      for(let d=0;d<4;d++) {
        const j=next[i*4+d];
        if(j<0 || dist[j]!==-1 || trail[j]===id || (!me.out && owner[j]!==id) ||
           (!k && (!legal(d) || !me.out && closest<=6 && !homeExit(j,d)))) continue;
        dist[j]=dist[i]+1; prev[j]=d;
        if(me.out && owner[j]===id) {
          let v=j;
          while(dist[v]>1) v-=delta[prev[v]];
          return prev[v];
        }
        queue[end++]=j;
      }
    }
    threats();
    if(!settled && !me.out) plan(false);
    if(route.length) {
      if(departure) {pos=1; return route[0];}
      pos=0;
      const move=commit();
      if(move>=0) return move;
      route=[];
    }
    function plan(resize) {
    const risk=(resize ? 1.35:1.58)+1.6*gamble;
    const stride=W+1;
    if(!resize) {
      worth[0]=10;
      for(const q of players) worth[q.id]=q.id===rival ? 17+Math.round(late*3):
        13-Math.round(late*3);
      worth[id]=0;
    }
    if(!resize) for(let y=0,i=0;y<H;y++) {
      let sum=0;
      for(let x=0;x<W;x++,i++) {
        if(!walls[i]) sum+=worth[owner[i]];
        value[i+stride+y+1]=value[i+y+1]+sum;
      }
    }

    if(!resize) {
      for(let j=0;j<N;j++) {
        const a=j+Y[j];
        F[j]=value[a]+value[a+1]+value[a+stride]+value[a+stride+1];
      }
      pot.fill(1e9);
      let n=1; ownQ[0]=start; pot[start]=0;
      for(let m=0;m<n;m++) {
        const z=ownQ[m];
        let solid=0;
        for(let l=0;l<4;l++) {
          const j=next[4*z+l];
          if(j>=0 && owner[j]===id) solid++;
          if(j>=0 && owner[j]===id && pot[j]===1e9) {
            ownQ[n++]=j;
            pot[j]=pot[z]+(l%2?0:F[j]-F[z]);
          }
        }
        fort[z]=solid;
        for(let ay=-1;ay<=1;ay+=2) for(let ax=-1;ax<=1;ax+=2) {
          const j=z+W*ay+ax;
          if(j>=0 && j<N && X[j]===X[z]+ax && owner[j]===id && pot[j]===1e9) {
            ownQ[n++]=j;
            pot[j]=pot[z]+((F[z+ay*W]-F[z]+F[j]-F[z+ax])/2|0);
          }
        }
      }
    }
    let best=0, anchor=-1, outDir, side, len1,len2,len3,len4;
    const past=resize?me.out:0;
    const fixedSide=resize && past>depth;
    const hardLimit=left+past;
    let safeBest=0, safeA=0, safeB=0, safeC=0, safeH=0, safeSide=0;
    const finish=Math.max(0,1-hardLimit/40);
    let efforts=0;
    if(resize || !me.out) for(let k=0;k<(resize?1:end);k++) {
      const i=resize?origin:queue[k], walk=resize?0:dist[i];
      if(walk>=left-1) break;
      if(walk>10 && k%3 && best>0) continue;
      if(efforts>28000 && best>0) break;
      for(let d=resize?heading:0;d<(resize?heading+1:4);d++) {
        let u=next[4*i+d];
        if(u<0 || owner[u]===id || (!resize && danger[u]<=3) || (!resize && !k && !legal(d))) continue;
        let close=danger[u];
        let safe=Math.min(hardLimit-walk,past+close*risk-1-walk*.17);
        if(safe<2 || (walk>5 && 20*(safe*.14+1)*(safe*.95+1)<best*(safe+walk))) continue;
        const steal=trail[u] && !resize?45:0;
        for(let a=1;a<=(fixedSide?depth:25) && a+1<=safe;a++,u=next[4*u+d]) {
          if(u<0) break;
          if(owner[u]===id) {
            if(a>1 && (!resize || past<a) && danger[u]*risk+past>a) {
              const loop=pot[u]===1e9?0:pot[i]-pot[u]+(d%2?0:F[u]-F[i]);
              const gain=Math.max(10*(a-1),Math.abs(loop)*.25+5.7*(a-1));
              const score=gain/((a+walk*1.05+2)*(1-finish)+finish*hardLimit);
              if(score>best) {
                best=score; anchor=i; outDir=d; side=d;
                len1=a; len2=0; len3=0; len4=0;
              }
            }
            break;
          }
          close=Math.min(close,danger[u]);
          safe=Math.min(safe,past+close*risk-1);
          if(resize && a<(fixedSide?depth:past)) continue;
          for(let t=0,s=(d+1)&3;t<2;t++,s^=2) {
            if(fixedSide && s!==across) continue;
            let v=u, cap=safe, edge=close;
            efforts+=Math.min(32,cap-a);
            for(let b=1;b<=32 && a+b<=cap;b++) {
              v=next[4*v+s];
              if(v<0) break;
              edge=Math.min(edge,danger[v]);
              cap=Math.min(cap,past+edge*risk-1);
              if(fixedSide && b<past-depth) continue;
              let w=v, c=0, h=0, max=cap, guard=edge;
              while(owner[w]!==id && c<a && a+b+c<max) {
                w=next[4*w+(d^2)]; c++;
                if(w<0) break;
                guard=Math.min(guard,danger[w]);
                max=Math.min(max,past+guard*risk-1);
              }
              if(w<0 || a+b+c>max || c<a && owner[w]!==id) {
                if(owner[v]===id) break;
                continue;
              }
              if(owner[w]!==id) {
                // Close against a stepped baseline when possible.
                let z=w, extra=0, g=guard;
                while(extra<6 && a+b+c+extra<max) {
                  z=next[4*z+(d^2)]; extra++;
                  if(z<0) break;
                  g=Math.min(g,danger[z]);
                  if(owner[z]===id) break;
                }
                if(z>=0 && owner[z]===id && past+g*risk-1>=a+b+c+extra) {
                  c+=extra; w=z; guard=g;
                } else while(owner[w]!==id && h<b && a+b+c+h<max) {
                  w=next[4*w+(s^2)]; h++;
                  if(w<0) break;
                  guard=Math.min(guard,danger[w]);
                  max=Math.min(max,past+guard*risk-1);
                }
              }
              const duration=a+b+c+h;
              if(w<0 || owner[w]!==id || duration>max) continue;
              const z=w-h*delta[s^2];
              const loop4=pot[w]===1e9?0:pot[i]-pot[w]+
                  (d%2?F[v]-F[u]+F[w]-F[z]:F[u]-F[i]+F[z]-F[v]);
              const gain=Math.max(10*(duration-1),Math.abs(loop4)*.25+5.7*(duration-1));
              const penalty=1+.52*(1-gamble)*Math.max(0,(duration-past+1)/guard-1);
              const score=(gain+steal)/
                 (((duration+walk*1.05+2)*(1-finish)+finish*hardLimit)*penalty);
              if(resize && duration-past<guard && score>safeBest) {
                safeBest=score; safeA=a; safeB=b; safeC=c; safeH=h; safeSide=s;
              }
              if(score>best) {
                best=score; anchor=i; outDir=d; side=s;
                len1=a; len2=b; len3=c; len4=h;
              }
              if(owner[v]===id) break;
            }
          }
        }
      }
    }
    if(safeBest>0) {
      const path=[];
      for(let k=0;k<safeA;k++) path.push(heading);
      for(let k=0;k<safeB;k++) path.push(safeSide);
      for(let k=0;k<safeC;k++) path.push(heading^2);
      for(let k=0;k<safeH;k++) path.push(safeSide^2);
      backup=path.slice(past);
    }
    if(anchor>=0) {
      origin=anchor; heading=outDir; across=side; depth=len1; width=len2;
      route=[];
      canResize=true; guaranteed=false;
      if(!resize) while(anchor!==start) {
        route.push(prev[anchor]); anchor-=delta[prev[anchor]];
      }
      route.reverse(); departure=route.length;
      for(let k=0;k<len1;k++) route.push(outDir);
      for(let k=0;k<len2;k++) route.push(side);
      for(let k=0;k<len3;k++) route.push(outDir^2);
      for(let k=0;k<len4;k++) route.push(side^2);
      pos=past;
    }
    }
    let choice=me.dir, score=-1e6;
    for(let d=0;d<4;d++) {
      let j=next[4*start+d];
      if(j<0 || d===back || trail[j]===id) continue;
      let s=(legal(d)?0:-1000)+(owner[j]===id?70:0)+(trail[j]?30:0)+danger[j]+rng();
      if(!me.out && owner[j]===id && homeExit(j,d)) s+=30;
      for(let t=0;t<4;t++) if(t!==(d^2) && next[4*j+t]>=0 && trail[next[4*j+t]]!==id) s+=2;
      if(s>score) {choice=d;score=s;}
    }
    return choice;
  };
}

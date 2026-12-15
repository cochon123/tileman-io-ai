export default function factory(rng, {W,H,LIMIT,count,walls}) {
  const N=W*H, dx=[0,1,0,-1], dy=[-1,0,1,0];
  const nb=new Int32Array(N*4); nb.fill(-1);
  for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
    const i=y*W+x; if(walls[i]) continue;
    for(let d=0;d<4;d++) {const a=x+dx[d],b=y+dy[d]; if(a>=0&&a<W&&b>=0&&b<H&&!walls[b*W+a])nb[i*4+d]=b*W+a;}
  }
  const danger=new Int16Array(N),home=new Int16Array(N),queue=new Int32Array(N),prefix=new Int32Array((W+1)*(H+1));
  const floodSeen=new Int32Array(N),pathSeen=new Int32Array(N);let stamp=0;
  let plan=[], pi=0, lastId=0;
  const routeDir=(a,b)=>b===a-W?0:b===a+1?1:b===a+W?2:3;
  return function({me:p,players,owner,trail,tick}) {
    const id=p.id, pos=p.y*W+p.x, reverse=(p.dir+2)%4;
    danger.fill(30000); let end=0;
    const enemies=[];
    let biggest=0;
    for(const q of players) if(q.alive&&q.id!==id) {enemies.push(q);const i=q.y*W+q.x;danger[i]=0;queue[end++]=i;biggest=Math.max(biggest,q.area);}
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;let v=danger[i];if(x)v=Math.min(v,danger[i-1]+1);if(y)v=Math.min(v,danger[i-W]+1);danger[i]=v;}
    for(let y=H-1;y>=0;y--)for(let x=W-1;x>=0;x--){const i=y*W+x;let v=danger[i];if(x<W-1)v=Math.min(v,danger[i+1]+1);if(y<H-1)v=Math.min(v,danger[i+W]+1);danger[i]=v;}
    let exposure=30000,homeReady=false;
    if(p.out)for(let i=0;i<N;i++)if(trail[i]===id)exposure=Math.min(exposure,danger[i]);
    function prepareHome(){if(homeReady)return;homeReady=true;home.fill(30000);end=0;
      for(let i=0;i<N;i++)if(owner[i]===id){home[i]=0;queue[end++]=i;}
      for(let k=0;k<end;k++){const i=queue[k],v=home[i]+1;for(let d=0;d<4;d++){const j=nb[i*4+d];if(j>=0&&trail[j]!==id&&home[j]>v){home[j]=v;queue[end++]=j;}}}
    }
    function valid(d) {const j=nb[pos*4+d];return d!==reverse&&j>=0&&trail[j]!==id;}
    function collision(j) {let r=0;for(const q of enemies){const k=q.y*W+q.x;for(let d=0;d<4;d++)if(d!==(q.dir+2)%4&&nb[k*4+d]===j){r+=owner[j]===id?12:20;}}return r;}
    // An adjacent exposed trail is a certain cut unless both heads collide.
    let kill=-1,ks=-1e9;
    for(let d=0;d<4;d++)if(valid(d)){const j=nb[pos*4+d];if(trail[j]&&trail[j]!==id&&!collision(j)){const q=players[trail[j]-1];const s=100+q.area/50;if(s>ks){ks=s;kill=d;}}}
    if(kill>=0&&ks>0){plan=[];pi=0;return kill;}
    function retreat() {prepareHome();let best=-1,score=-1e30;for(let d=0;d<4;d++)if(valid(d)){const j=nb[pos*4+d];const s=-home[j]*10+Math.min(20,danger[j])*.35-collision(j)*20+(d===p.dir?.05:0);if(s>score){score=s;best=d;}}return best;}
    // Keep the committed loop only while its whole remaining trail is safe.
    if(pi<plan.length&&lastId===id){
      let ok=owner[plan[plan.length-1]]===id,threat=exposure;
      for(let k=pi;k<plan.length;k++){const j=plan[k];if(walls[j]||trail[j]===id){ok=false;break;}if(owner[j]!==id)threat=Math.min(threat,danger[j]);}
      const d=routeDir(pos,plan[pi]);
      if(!valid(d)||nb[pos*4+d]!==plan[pi]||threat<=plan.length-pi+1||collision(plan[pi]))ok=false;
      if(ok){pi++;return d;}
      plan=[];pi=0;
    }
    // Seek a nearby cut if its target cannot close before we arrive.
    let attack=-1,attackScore=0;
    const enemyReturn=new Int16Array(count+1);enemyReturn.fill(30000);
    for(let i=0;i<N;i++){const who=owner[i];if(who&&who!==id){const q=players[who-1];if(q.alive&&q.out){const z=Math.abs(i%W-q.x)+Math.abs((i/W|0)-q.y);if(z<enemyReturn[who])enemyReturn[who]=z;}}}
    const seen=new Int16Array(N);seen.fill(-1);const first=new Int8Array(N);end=0;seen[pos]=0;queue[end++]=pos;
    for(let k=0;k<end;k++){const i=queue[k],dist=seen[i];if(dist>=(p.out?6:12))continue;for(let d=0;d<4;d++){if(i===pos&&!valid(d))continue;const j=nb[i*4+d];if(j<0||trail[j]===id||seen[j]>=0)continue;seen[j]=dist+1;first[j]=i===pos?d:first[i];queue[end++]=j;const victim=trail[j];if(victim&&victim!==id&&dist+1<=enemyReturn[victim]){const f=first[j],jj=nb[pos*4+f];const safe=exposure>dist+3&&(owner[jj]===id||danger[jj]>2*(dist+1)+2);const score=25/(dist+1)+players[victim-1].area/300-collision(jj)*5;if(safe&&score>attackScore){attackScore=score;attack=f;}}}}
    if(attack>=0){plan=[];pi=0;return attack;}
    if(p.out||owner[pos]!==id){const d=retreat();if(d>=0)return d;}
    // Integral image of land available inside candidate rectangular loops.
    prefix.fill(0);
    for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){const i=y*W+x;row+=!walls[i]&&owner[i]!==id?(owner[i]?5:1):0;prefix[(y+1)*(W+1)+x+1]=prefix[y*(W+1)+x+1]+row;}}
    function gain(x0,y0,x1,y1){x1++;y1++;return prefix[y1*(W+1)+x1]-prefix[y0*(W+1)+x1]-prefix[y1*(W+1)+x0]+prefix[y0*(W+1)+x0];}
    const sizes=[1,2,3,4,5,6,8,10,13,17,22];
    let bestScore=0,bestPath=null;const candidates=[];
    const cautious=p.area>biggest*1.3&&tick>LIMIT*.65;
    const starts=[{pos,path:[],dir:p.dir}];
    const parent=new Int32Array(N);seen.fill(-1);seen[pos]=0;queue[0]=pos;end=1;const frontiers=[];
    for(let k=0;k<end;k++){const i=queue[k];let frontier=false;
      for(let d=0;d<4;d++){const j=nb[i*4+d];if(j<0)continue;if(owner[j]!==id){frontier=true;continue;}
        if((i!==pos||d!==reverse)&&seen[j]<0&&seen[i]<12){seen[j]=seen[i]+1;parent[j]=i;queue[end++]=j;}}
      if(frontier&&i!==pos&&seen[i]>=2){const x=i%W,y=i/W|0;const potential=gain(Math.max(0,x-7),Math.max(0,y-7),Math.min(W-1,x+7),Math.min(H-1,y+7));
        frontiers.push({i,score:potential*Math.min(25,danger[i])/(10+seen[i])});}
    }
    frontiers.sort((a,b)=>b.score-a.score);
    for(const f of frontiers){if(starts.length>=2)break;if(starts.some(s=>Math.abs(s.pos%W-f.i%W)+Math.abs((s.pos/W|0)-(f.i/W|0))<4))continue;
      const path=[];for(let i=f.i;i!==pos;i=parent[i])path.push(i);path.reverse();const prev=path.length>1?path[path.length-2]:pos;
      starts.push({pos:f.i,path,dir:routeDir(prev,f.i)});
    }
    for(const start of starts){const sx=start.pos%W,sy=start.pos/W|0;
    for(let d=0;d<4;d++)if(d!==(start.dir+2)%4)for(const turn of [1,3]){
      const e=(d+turn)%4;
      for(const a of sizes)for(const b of sizes){
        if(a+b>45)continue;
        const xx=sx+dx[d]*a+dx[e]*b,yy=sy+dy[d]*a+dy[e]*b;
        if(xx<0||xx>=W||yy<0||yy>=H)continue;
        const xmin=Math.min(sx,xx),xmax=Math.max(sx,xx),ymin=Math.min(sy,yy),ymax=Math.max(sy,yy);
        const g=gain(xmin,ymin,xmax,ymax);if(g<2)continue;
        let i=start.pos,out=false,closed=false,ok=true,threat=30000,actualGain=0,hash=0;
        let ax0=sx,ax1=sx,ay0=sy,ay1=sy;const path=start.path.slice();
        const dirs=[d,e,(d+2)%4,(e+2)%4],lens=[a,b,a,b];
        outer:for(let leg=0;leg<4;leg++)for(let s=0;s<lens[leg];s++){
          i=nb[i*4+dirs[leg]];if(i<0||trail[i]===id){ok=false;break outer;}
          path.push(i);
          hash=(Math.imul(hash,31)+i)|0;
          ax0=Math.min(ax0,i%W);ax1=Math.max(ax1,i%W);ay0=Math.min(ay0,i/W|0);ay1=Math.max(ay1,i/W|0);
          if(owner[i]===id){if(out){closed=true;break outer;}}
          else{out=true;threat=Math.min(threat,danger[i]);}
        }
        if(!ok||!closed||path.length+2>=threat||tick+path.length>=LIMIT||collision(path[0]))continue;
        actualGain=gain(ax0,ay0,ax1,ay1);
        let score=actualGain/(path.length+5);
        if(cautious)score-=path.length*.025;
        score+=Math.min(30,threat-path.length)*.004;
        if((candidates.length<4||score>candidates[candidates.length-1].score)&&!candidates.some(c=>c.hash===hash)){candidates.push({score,path,threat,hash});candidates.sort((a,b)=>b.score-a.score);if(candidates.length>4)candidates.pop();}
      }
    }
    }
    function exactGain(path){stamp++;for(const i of path)pathSeen[i]=stamp;let end=0;
      function push(i){if(floodSeen[i]!==stamp&&owner[i]!==id&&pathSeen[i]!==stamp){floodSeen[i]=stamp;queue[end++]=i;}}
      for(let x=0;x<W;x++){push(x);push(N-W+x);}for(let y=0;y<N;y+=W){push(y);push(y+W-1);}
      for(let k=0;k<end;k++){const i=queue[k];if(i%W)push(i-1);if(i%W<W-1)push(i+1);if(i>=W)push(i-W);if(i<N-W)push(i+W);}
      const finish=path[path.length-1],previous=path.length>1?path[path.length-2]:pos,back=(routeDir(previous,finish)+2)%4;
      let exits=0;for(let d=0;d<4;d++){const j=nb[finish*4+d];if(d!==back&&j>=0&&(owner[j]===id||pathSeen[j]===stamp||floodSeen[j]!==stamp))exits++;}
      if(!exits)return -100000;
      let gain=0;for(let i=0;i<N;i++)if(!walls[i]&&owner[i]!==id&&floodSeen[i]!==stamp)gain+=owner[i]?5:1;
      return gain;
    }
    for(const c of candidates){let score=exactGain(c.path)/(c.path.length+5)+Math.min(30,c.threat-c.path.length)*.004;if(cautious)score-=c.path.length*.025;if(score>bestScore){bestScore=score;bestPath=c.path;}}
    if(bestPath){plan=bestPath;pi=1;lastId=id;return routeDir(pos,plan[0]);}
    // Move through our land toward quiet, accessible frontier.
    prepareHome();let best=-1,score=-1e30;
    for(let d=0;d<4;d++)if(valid(d)){
      const j=nb[pos*4+d];let s=(owner[j]===id?100:0)+Math.min(30,danger[j])*2-collision(j)*30;
      let exits=0;for(let e=0;e<4;e++){const k=nb[j*4+e];if(e!==(d+2)%4&&k>=0&&owner[k]===id)exits++;}if(!exits)s-=150;
      if(owner[j]!==id)s-=home[j]*15;
      s+=rng()*.6+(d===p.dir?.2:0);
      if(s>score){score=s;best=d;}
    }
    return best>=0?best:p.dir;
  };
}


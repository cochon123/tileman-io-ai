const DX=[0,1,0,-1],DY=[-1,0,1,0];
export default function factory(rng,{W,H,LIMIT,count,walls}) {
 const N=W*H,nb=new Int32Array(N*4),queue=new Int32Array(N),ed=new Int16Array(N),hd=new Int16Array(N),seen=new Int32Array(N),prefix=new Float32Array((W+1)*(H+1)),dist=new Int16Array(N),first=new Int8Array(N),prev=new Int32Array(N),cx=new Int16Array(N),cy=new Int16Array(N),work=new Int8Array(256),ret=new Int16Array(count+1),px=new Int16Array(count+1),py=new Int16Array(count+1),living=new Uint8Array(count+1),lastLand=new Uint16Array(N);
 for(let i=0;i<N;i++){cx[i]=i%W;cy[i]=i/W|0;for(let d=0;d<4;d++){let x=cx[i]+DX[d],y=cy[i]+DY[d];nb[i*4+d]=x<0||y<0||x>=W||y>=H||walls[y*W+x]?-1:y*W+x;}}
 let plan=[],serial=0;
 return function act({me:p,players,owner,trail,tick}){
  const id=p.id,pos=p.y*W+p.x,rev=(p.dir+2)&3,home=owner[pos]===id;
  function legal(d){let j=nb[pos*4+d];return d!==rev&&j>=0&&trail[j]!==id;}
  function collision(j){for(const q of players)if(q.alive&&q.id!==id){let k=q.y*W+q.x;for(let d=0;d<4;d++)if(d!==((q.dir+2)&3)&&nb[k*4+d]===j)return true;}return false;}
  let choices=[];
  for(let d=0;d<4;d++)if(legal(d)){let j=nb[pos*4+d];choices.push({d,j,coll:collision(j)});}
  if(!choices.length){plan=[];return p.dir;}
  let safe=choices.filter(c=>!c.coll);if(!safe.length)safe=choices;
  for(const c of safe)if(trail[c.j]&&trail[c.j]!==id){plan=[];return c.d;}
  // Continuing on safe land needs no flood searches.
  if(home&&plan.length&&legal(plan[0])){let j=nb[pos*4+plan[0]];if(owner[j]===id&&!collision(j))return plan.shift();}
  let tail=0,head=0,largest=0,alive=0,canHunt=false;
  ed.fill(30000);living.fill(0);
  for(const q of players)if(q.alive&&q.id!==id){let i=q.y*W+q.x;ed[i]=0;queue[tail++]=i;px[q.id]=q.x;py[q.id]=q.y;living[q.id]=1;alive++;largest=Math.max(largest,q.area);if(q.out>2&&Math.abs(q.x-p.x)+Math.abs(q.y-p.y)<35)canHunt=true;}
  let danger=30000;
  while(head<tail){let i=queue[head++],v=ed[i]+1;if(trail[i]===id&&ed[i]<danger)danger=ed[i];for(let d=0;d<4;d++){let j=nb[i*4+d];if(j>=0&&ed[j]>v){ed[j]=v;queue[tail++]=j;}}}
  let returnDir=-1,returnDist=30000;
  if(!home){
   dist.fill(-1);tail=0;head=0;dist[pos]=0;
   for(const c of safe){dist[c.j]=1;first[c.j]=c.d;queue[tail++]=c.j;}
   let tie=-1;
   while(head<tail){let i=queue[head++],v=dist[i];if(v>returnDist)break;
    if(owner[i]===id){let s=ed[nb[pos*4+first[i]]];if(v<returnDist||s>tie){returnDist=v;returnDir=first[i];tie=s;}continue;}
    if(v>=returnDist)continue;
    for(let d=0;d<4;d++){let j=nb[i*4+d];if(j>=0&&trail[j]!==id&&dist[j]<0){dist[j]=v+1;first[j]=first[i];queue[tail++]=j;}}
   }
  }
  const protect=p.area>largest*1.18&&tick>LIMIT*0.67;
  // Race exposed enemy trails only when they cannot close before our arrival.
  if(canHunt&&!protect&&(home||danger>4)){
   ret.fill(30000);
   for(let i=0;i<N;i++){let q=owner[i];if(q!==id&&living[q]){let v=Math.abs(cx[i]-px[q])+Math.abs(cy[i]-py[q]);if(v<ret[q])ret[q]=v;}}
   dist.fill(-1);head=0;tail=0;queue[tail++]=pos;dist[pos]=0;
   let attack=-1,as=-1e9;
   while(head<tail){let i=queue[head++],v=dist[i]+1;if(v>12)continue;
    for(let d=0;d<4;d++){let j=nb[i*4+d];if(j<0||trail[j]===id||dist[j]>=0||(i===pos&&(d===rev||collision(j))))continue;
     dist[j]=v;first[j]=i===pos?d:first[i];
     const victim=trail[j];
     let launch=nb[pos*4+first[j]],approach=owner[launch]===id;
     if(victim&&victim!==id&&v<=ret[victim]+(approach?3:0)&&danger>v+2){
      // The victim must not be able to cut our launch point first.
      let margin=ed[launch]-v;
      let s=24-v*1.5+Math.min(10,ret[victim]-v)*1.5+(owner[launch]===id?3:0)+Math.min(4,margin)+Math.min(5,players[victim-1].area/100);
      if((owner[launch]===id||margin>1)&&s>as){as=s;attack=first[j];}
     }
     queue[tail++]=j;
    }
   }
   if(attack>=0){plan=[];return attack;}
  }
  if(!home){
   let best=safe[0];for(const c of safe)if(c.d===returnDir)best=c;
   if(plan.length&&legal(plan[0])){
    const d=plan[0],j=nb[pos*4+d];
    if(!collision(j)&&danger>Math.min(plan.length,returnDist)+2&&ed[j]>1){plan.shift();return d;}
   }
   plan=[];return best.d;
  }
  if(plan.length&&legal(plan[0])&&!collision(nb[pos*4+plan[0]])&&ed[nb[pos*4+plan[0]]]>=4){let d=plan.shift();return d;}
  plan=[];
  // A substantial late lead is worth protecting.
  if(protect){let choice=-1,score=-1e9;for(const c of safe)if(owner[c.j]===id){let interior=0;for(let d=0;d<4;d++){let j=nb[c.j*4+d];if(j>=0&&owner[j]===id)interior++;}let s=Math.min(ed[c.j],25)+interior*2+rng()*0.2;if(s>score){score=s;choice=c.d;}}if(choice>=0)return choice;}
  let ps=W+1;prefix.fill(0);
  for(let y=0;y<H;y++){let sum=0;for(let x=0;x<W;x++){let i=y*W+x;if(owner[i]===id)lastLand[i]=tick+1;sum+=owner[i]!==id&&!walls[i]?(lastLand[i]&&tick-lastLand[i]<120?1.5:1):0;prefix[(y+1)*ps+x+1]=prefix[y*ps+x+1]+sum;}}
  function gain(a,c,b,d){return prefix[(d+1)*ps+b+1]-prefix[c*ps+b+1]-prefix[(d+1)*ps+a]+prefix[c*ps+a];}
  // Search promising launch points reached entirely through owned land.
  dist.fill(-1);tail=0;head=0;dist[pos]=0;queue[tail++]=pos;prev[pos]=-1;
  const frontiers=[];
  while(head<tail){let i=queue[head++],boundary=false;
   for(let d=0;d<4;d++){let j=nb[i*4+d];if(j<0||trail[j]===id)continue;
    if(owner[j]!==id)boundary=true;
    else if(dist[j]<0&&(i!==pos||d!==rev)&&!(i===pos&&collision(j))){dist[j]=dist[i]+1;first[j]=i===pos?d:first[i];prev[j]=i;queue[tail++]=j;}
   }
   if(boundary&&dist[i]<=18){
    let x=cx[i],y=cy[i],local=gain(Math.max(0,x-7),Math.max(0,y-7),Math.min(W-1,x+7),Math.min(H-1,y+7));
    frontiers.push({i,s:local*0.035+Math.min(ed[i],35)*0.25-dist[i]*0.55});
   }
  }
  frontiers.sort((a,b)=>b.s-a.s);
  const launches=[pos];
  for(const f of frontiers){if(launches.length>=4)break;if(launches.every(i=>Math.abs(cx[i]-cx[f.i])+Math.abs(cy[i]-cy[f.i])>=5))launches.push(f.i);}
  const sizes=[3,5,7,10,14,19,25];
  let bestScore=0.05,bestPath=null;
  if(!protect)for(const launch of launches)for(let a=0;a<4;a++)if((launch!==pos||a!==rev)&&nb[launch*4+a]>=0&&(launch===pos||owner[nb[launch*4+a]]!==id))for(let turn=1;turn<=3;turn+=2)for(let u of sizes)for(let v of sizes){
   const b=(a+turn)&3,x0=cx[launch],y0=cy[launch],x1=x0+DX[a]*u+DX[b]*v,y1=y0+DY[a]*u+DY[b]*v;
   if(x1<0||y1<0||x1>=W||y1>=H)continue;
   let cur=launch,steps=0,out=false,closed=false,mind=30000,outsteps=0,bad=false,minX=x0,maxX=x0,minY=y0,maxY=y0,launchMargin=30000;
   serial++;
   for(let k=0;k<4&&!bad&&!closed;k++){let d=k===0?a:k===1?b:k===2?(a+2)&3:(b+2)&3,len=k%2?v:u;for(let n=0;n<len;n++){
    cur=nb[cur*4+d];
    if(cur<0||trail[cur]===id||seen[cur]===serial){bad=true;break;}
    seen[cur]=serial;work[steps++]=d;
    if(owner[cur]!==id){if(!out)launchMargin=ed[cur]-steps;out=true;outsteps++;mind=Math.min(mind,ed[cur]);minX=Math.min(minX,cx[cur]);maxX=Math.max(maxX,cx[cur]);minY=Math.min(minY,cy[cur]);maxY=Math.max(maxY,cy[cur]);}
    else if(out){closed=true;break;}
   }}
   const travel=dist[launch];
   if(bad||!closed||outsteps<2||launchMargin<3||tick+steps+travel>=LIMIT)continue;
   const aggression=p.area<largest*0.75&&tick>LIMIT*0.7?0.09:0.13;
   const g=gain(minX,minY,maxX,maxY),risk=Math.max(0,steps+travel*0.6+2-mind),safety=Math.exp(-risk*aggression);
   const score=(g/(steps+travel*1.8+5))*safety-0.003*(steps+travel)+rng()*0.015;
   if(score>bestScore&&(launch!==pos||!collision(nb[pos*4+work[0]]))){
    bestScore=score;bestPath=Array.from(work.subarray(0,steps));
    let route=[],i=launch;while(i!==pos){let j=prev[i];for(let d=0;d<4;d++)if(nb[j*4+d]===i){route.push(d);break;}i=j;}
    route.reverse();bestPath=route.concat(bestPath);
   }
  }
  if(bestPath){plan=bestPath;return plan.shift();}
  // Navigate within home to a frontier; when protecting a lead, prefer its interior.
  dist.fill(-1);tail=0;head=0;dist[pos]=0;queue[tail++]=pos;
  let target=-1,ts=-1e9;
  while(head<tail){let i=queue[head++];for(let d=0;d<4;d++){let j=nb[i*4+d];if(j<0||trail[j]===id)continue;
   if(owner[j]!==id){let value=Math.min(ed[j],35)*0.8-dist[i]*0.65,free=0;for(let z=0;z<4;z++){let k=nb[j*4+z];if(k>=0&&owner[k]!==id)free++;}value+=free*1.3;if(value>ts&&dist[i]>0&&!protect){ts=value;target=first[i];}}
   else if(dist[j]<0&&(i!==pos||d!==rev)&&!(i===pos&&collision(j))){dist[j]=dist[i]+1;first[j]=i===pos?d:first[i];queue[tail++]=j;}
  }}
  if(target>=0&&legal(target))return target;
  let best=safe[0],bs=-1e9;
  for(const c of safe){let s=(owner[c.j]===id?100:0)+Math.min(ed[c.j],20)- (home?0:hd[c.j]*4)+rng();if(s>bs){bs=s;best=c;}}
  return best.d;
 };
}

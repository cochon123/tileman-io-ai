export default function factory(rng, {W,H,LIMIT,walls}) {
 const N=W*H, dx=[0,1,0,-1],dy=[-1,0,1,0]; let route=[];
 function valid(x,y){return x>=0&&y>=0&&x<W&&y<H&&!walls[y*W+x]}
 return ({me,players,owner,trail,tick})=>{
  const id=me.id, enemies=players.filter(p=>p.alive&&p.id!==id);
  function danger(x,y,steps){let v=0;for(const q of enemies){let d=Math.abs(q.x-x)+Math.abs(q.y-y); if(d<=1)return 1000; if(d<steps+3) v+=Math.max(0,steps+3-d)*0.6;}return v}
  function ok(d){let x=me.x+dx[d],y=me.y+dy[d];return d!==(me.dir+2)%4&&valid(x,y)&&trail[y*W+x]!==id&&danger(x,y,1)<1000}
  function search(wantLand){
   let total=N*4, queue=new Int32Array(total),prev=new Int32Array(total),pdir=new Int8Array(total);prev.fill(-2);
   let start=(me.y*W+me.x)*4+me.dir,head=0,tail=0;queue[tail++]=start;prev[start]=-1;let found=-1;
   while(head<tail){let s=queue[head++],i=s>>2,dir=s&3,x=i%W,y=(i/W)|0;
    for(let nd of [dir,(dir+1)%4,(dir+3)%4]){let nx=x+dx[nd],ny=y+dy[nd];if(!valid(nx,ny))continue;let ni=ny*W+nx,ns=ni*4+nd;if(prev[ns]!==-2||trail[ni]===id||danger(nx,ny,1)>=1000)continue;prev[ns]=s;pdir[ns]=nd;
     if(wantLand ? owner[ni]===id : owner[ni]!==id){found=ns;break} queue[tail++]=ns;
    }if(found>=0)break;
   }
   if(found<0)return null;let path=[];while(prev[found]!==-1){path.push(pdir[found]);found=prev[found]}return path.reverse();
  }
  // Take an immediate trail kill, provided the destination is safe.
  for(let d of [me.dir,(me.dir+1)%4,(me.dir+3)%4])if(ok(d)){let i=(me.y+dy[d])*W+me.x+dx[d];if(trail[i]&&trail[i]!==id){route=[];return d}}
  if(me.out&&route.length){
   let nearest=1e6;
   for(let i=0;i<N;i++)if(trail[i]===id){let x=i%W,y=(i/W)|0;for(const q of enemies){let dist=Math.abs(q.x-x)+Math.abs(q.y-y);if(dist<nearest)nearest=dist}}
   if(nearest<=route.length+3){let home=search(true);if(home&&home.length<route.length)route=home}
  }
  if(route.length && ok(route[0])) return route.shift(); route=[];
  let best=-1e9,bestPath=null;
  if(!me.out){
   for(let d=0;d<4;d++) {if(d===(me.dir+2)%4)continue;
    for(let turn of [1,3]) {let e=(d+turn)%4,back=(d+2)%4;
     for(let a=3;a<=16;a++) for(let b=3;b<=16;b++){
      let x=me.x,y=me.y,path=[],out=false,ended=false,bad=false,risk=0,minx=x,maxx=x,miny=y,maxy=y,closest=999;
      const walk=(dir,n)=>{for(let k=0;k<n;k++){x+=dx[dir];y+=dy[dir];if(!valid(x,y)){bad=true;return}let i=y*W+x;if(trail[i]===id){bad=true;return}path.push(dir);let dang=danger(x,y,path.length);if(dang>=1000){bad=true;return}risk+=dang;if(owner[i]!==id){out=true;for(const q of enemies)closest=Math.min(closest,Math.abs(q.x-x)+Math.abs(q.y-y))}else if(out){ended=true;return} minx=Math.min(minx,x);maxx=Math.max(maxx,x);miny=Math.min(miny,y);maxy=Math.max(maxy,y);}};
      walk(d,a);if(bad||ended)continue;walk(e,b);if(bad||ended)continue;walk(back,24);if(bad||!ended||path.length<5)continue;
      let gain=0;for(let yy=miny;yy<=maxy;yy++)for(let xx=minx;xx<=maxx;xx++){let i=yy*W+xx;if(!walls[i]&&owner[i]!==id)gain++}
      let exposure=Math.max(0,path.length-closest+3);
      let score=gain/(path.length+8)-risk*0.035-path.length*0.012-exposure*0.40;
      if(score>best){best=score;bestPath=path}
     }
    }
   }
  }
  if(bestPath){route=bestPath;return route.shift()}
  let path=search(!!me.out);if(path){route=path;return route.shift()}
  for(let d of [me.dir,(me.dir+1)%4,(me.dir+3)%4])if(ok(d))return d;return me.dir;
 }
}

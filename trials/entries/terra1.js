export default function(rng,{W,H,walls}) {
 const dx=[0,1,0,-1],dy=[-1,0,1,0],N=W*H;
 let plan=[];
 function homePath(p,owner,trail,enemies){
   const seen=new Int32Array(N*4); seen.fill(-2); const q=new Int32Array(N*4); let a=0,b=0;
   const s=(p.y*W+p.x)*4+p.dir; q[b++]=s; seen[s]=-1;
   while(a<b){let st=q[a++],i=st>>2,d=st&3,x=i%W,y=(i/W)|0;
    for(const nd of [d,(d+1)%4,(d+3)%4]){let nx=x+dx[nd],ny=y+dy[nd],ni=ny*W+nx,ns=ni*4+nd;
     if(nx<0||ny<0||nx>=W||ny>=H||walls[ni]||trail[ni]===p.id||seen[ns]!==-2) continue;
     if(enemies.some(e=>Math.abs(e.x-nx)+Math.abs(e.y-ny)<=1))continue;
     seen[ns]=st; if(owner[ni]===p.id){let cur=ns,route=[];while(cur!==s&&cur!==-1){route.push(cur&3);cur=seen[cur]}return route.reverse()} q[b++]=ns;
    }
   }return null;
 }
 return ({me:p,players,owner,trail,tick})=>{
   const enemies=players.filter(e=>e.alive&&e.id!==p.id);
   function safe(d){let x=p.x+dx[d],y=p.y+dy[d],i=y*W+x;if(d===(p.dir+2)%4||x<0||y<0||x>=W||y>=H||walls[i]||trail[i]===p.id)return false;return !enemies.some(e=>Math.abs(e.x-x)+Math.abs(e.y-y)<=1)}
   for(let d=0;d<4;d++)if(safe(d)){let i=(p.y+dy[d])*W+p.x+dx[d];if(trail[i]&&trail[i]!==p.id){plan=[];return d}}
   if(p.out){
     let threat=999;
     for(let i=0;i<N;i++)if(trail[i]===p.id){let x=i%W,y=(i/W)|0;for(const e of enemies)threat=Math.min(threat,Math.abs(e.x-x)+Math.abs(e.y-y))}
     if(!plan.length||!safe(plan[0])||threat<=plan.length+3){let home=homePath(p,owner,trail,enemies);if(home&&(!plan.length||!safe(plan[0])||home.length<plan.length))plan=home}
   }
   if(plan.length&&safe(plan[0]))return plan.shift(); plan=[];
   if(p.out){const home=homePath(p,owner,trail,enemies);if(home&&home.length){plan=home;return plan.shift()}}
   if(!p.out){
    let best=-1e9,bestPath=null;
    for(let d=0;d<4;d++){if(d===(p.dir+2)%4)continue;for(let turn of [1,3])for(let a=3;a<=9;a+=2)for(let b=3;b<=9;b+=2){
     let d2=(d+turn)%4,d3=(d+2)%4,x=p.x,y=p.y,route=[],valid=true,closed=false,unique=0,points=[];
     for(let segment=0;segment<3&&valid&&!closed;segment++){
      let dd=segment===0?d:segment===1?d2:d3, len=segment===0?a:segment===1?b:a+5;
      for(let k=0;k<len;k++){x+=dx[dd];y+=dy[dd];let i=y*W+x;
       if(x<0||y<0||x>=W||y>=H||walls[i]||trail[i]===p.id){valid=false;break}
       route.push(dd);if(owner[i]!==p.id){unique++;points.push([x,y,route.length])}
       if(enemies.some(e=>Math.abs(e.x-x)+Math.abs(e.y-y)<3)){valid=false;break}
       if(owner[i]===p.id && unique>0){closed=true;break}
      }
     }
     if(!valid||!closed||unique<3)continue;
     let slack=999;for(const [px,py,step] of points)for(const e of enemies){let dist=Math.abs(e.x-px)+Math.abs(e.y-py);slack=Math.min(slack,dist-(route.length-step)*1)}
     if(slack<6)continue;
     let area=0; let x0=Math.min(p.x,p.x+dx[d]*a+dx[d2]*b),x1=Math.max(p.x,p.x+dx[d]*a+dx[d2]*b),y0=Math.min(p.y,p.y+dy[d]*a+dy[d2]*b),y1=Math.max(p.y,p.y+dy[d]*a+dy[d2]*b);
     for(let yy=y0;yy<=y1;yy++)for(let xx=x0;xx<=x1;xx++)if(xx>=0&&yy>=0&&xx<W&&yy<H&&owner[yy*W+xx]!==p.id&&!walls[yy*W+xx])area++;
     let score=(area+unique*0.7)/(route.length+5)+Math.min(slack,20)*0.025+rng()*0.05;
     if(score>best){best=score;bestPath=route}
    }}
    if(bestPath){plan=bestPath;return plan.shift()}
   }
   let best=-1e9,bd=p.dir;for(let d=0;d<4;d++)if(safe(d)){let x=p.x+dx[d],y=p.y+dy[d],i=y*W+x,score=(owner[i]===p.id?4:0)+rng(); for(const e of enemies) score-=3/(1+Math.abs(e.x-x)+Math.abs(e.y-y)); if(score>best){best=score;bd=d}}return bd;
 };
}

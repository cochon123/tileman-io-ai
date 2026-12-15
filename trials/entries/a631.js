export default function factory(rng,{W,H,LIMIT,count,walls}) {
  const N = W*H, offsets = [-W,1,W,-1], next = new Int32Array(4*N)
  for(let i=0;i<N;i++) for(let d=0;d<4;d++){
    let n=i+offsets[d]
    next[i*4+d]=n<0||n>=N||d===1&&i%W===W-1||d===3&&i%W===0||walls[n] ? -1 : n
  }
  const queue=new Int32Array(N), danger=new Int16Array(N), depth=new Int16Array(N)
  const from=new Int8Array(N), integral=new Float64Array(N), edge=new Float64Array(N), value=new Float64Array(N)
  const rays=new Int16Array(4*N), limit=new Int16Array(4*N), sum=new Float64Array(4*N), mass=new Float64Array(4*N)
  const blocked=new Uint8Array(4)
  let trip=[],travel=0,anchor=0,refresh=0
  const history=new Int32Array(N+1)

  const cutAt=new Int32Array(count+1),first=new Int8Array(count+1)
  const blockedSoon=new Uint8Array(4)
  function tactics(me,pos,players,owner,trail,limit){
    const id=me.id
    let end=1
    depth.fill(-1)
    depth[pos]=0;queue[0]=pos
    cutAt.fill(0)
    // Find cuts reachable from the safety of home, allowing a single step out.
    for(let k=0;k<end;k++){
      const i=queue[k],t=depth[i]+1
      if(t>limit)break
      for(let d=0;d<4;d++){
        const n=next[4*i+d]
        if(n<0||depth[n]>=0||(!k&&blocked[d]))continue
        depth[n]=t; from[n]=k?from[i]:d
        const hit=trail[n]
        if(hit&&hit!==id&&(!cutAt[hit]||cutAt[hit]<0&&owner[n]===id&&t<=-cutAt[hit])){
          let canExit=owner[n]===id
          if(!canExit){
            for(let f=0;f<4;f++){
              const a=next[4*n+f]
              if(a!==i&&a>=0&&owner[a]===id)canExit=true
            }
            if(canExit)for(const q of players)if(q.alive&&q.id!==id&&q.id!==hit&&Math.abs(q.x-n%W)+Math.abs(q.y-(n/W|0))<=t+1)canExit=false
          }
          if(canExit){
            cutAt[hit]=owner[n]===id?t:-t
            first[hit]=from[n]
          }
        }
        if(owner[n]===id)queue[end++]=n
      }
    }
    for(const q of players){
      const dist=Math.abs(cutAt[q.id])
      if(!dist)continue
      // A cut on the closing tick still counts. Search the enemy's fastest legal close.
      const head=q.y*W+q.x
      let canClose=false
      depth.fill(-1);depth[head]=0;queue[0]=head;end=1
      outer:for(let k=0;k<end;k++){
        let i=queue[k],t=depth[i]+1
        if(t>=dist)break
        for(let d=0;d<4;d++){
          let n=next[i*4+d]
          if(n<0||depth[n]>=0||trail[n]===q.id||!k&&d===(q.dir^2))continue
          if(owner[n]===q.id){canClose=true;break outer}
          depth[n]=t;queue[end++]=n
        }
      }
      if(!canClose)return first[q.id]
    }
    return -1
  }

  const swept=new Uint8Array(N)
  return ({me,players,owner,trail,tick})=>{
    const id=me.id, pos=me.y*W+me.x, reverse=me.dir^2, left=LIMIT-tick
    if(!me.out) anchor=pos
    history[me.out]=pos
    let close=1000,hunt=false
    let rivals=0, leader=0, bestArea=0
    blocked.fill(0)
    for(const q of players) if(q.alive && q.id!==id){
      rivals++
      const sep=Math.abs(me.x-q.x)+Math.abs(me.y-q.y)
      close=Math.min(close,sep)
      if(q.out&&sep<q.out+9)hunt=true
      if(q.area>bestArea){ leader=q.id; bestArea=q.area }
      if(Math.abs(me.x-q.x)+Math.abs(me.y-q.y)===2){
        let j=(q.y*W+q.x)*4
        for(let d=0;d<4;d++) if(d!==(q.dir^2)){
          let k=next[j+d]
          if(k<0||trail[k]===q.id) continue
          for(let f=0;f<4;f++) if(next[pos*4+f]===k) blocked[f]=1
        }
      }
    }
    for(let d=0;d<4;d++){
      const n=next[pos*4+d]
      if(d===reverse||n<0||trail[n]===id) blocked[d]=2
      else if(trail[n]&&!blocked[d] && (rivals===1||owner[n]===id)) {
        trip=[];return d
      }
    }
    if(!me.out&&hunt&&owner[pos]===id){
      const hit=tactics(me,pos,players,owner,trail,Math.min(9,left))
      if(hit>=0){
        trip=[];travel=refresh=0
        return hit
      }
    }
    const move=trip[trip.length-1]
    if(trip.length && !blocked[move] && (me.out ? (refresh-- >0||trip.length<=1) : close>5 && travel-- >0 && owner[next[pos*4+move]]===id)) {
      return trip.pop()
    }
    const backup=trip
    trip=[]
    let end=0
    danger.fill(30000)
    for(const q of players) if(q.alive && q.id!==id){
      const j=q.y*W+q.x
      for(let d=0;d<4;d++){
        if(d===(q.dir^2))continue
        const n=next[4*j+d]
        if(n>=0&&danger[n]>1&&trail[n]!==q.id){
          danger[n]=1;queue[end++]=n
        }
      }
    }
    for(let k=0;k<end;k++){
      const i=queue[k], t=danger[i]+1
      for(let a=i*4;a<i*4+4;a++){
        const n=next[a]
        if(n>=0&&danger[n]>t) {
          danger[n]=t
          queue[end++]=n
        }
      }
    }

    for(const q of players) if(q.alive&&q.id!==id)danger[q.y*W+q.x]=0

    // If a rival can steer us into a corner, insist on a second safe step.
    if(!me.out&&close<=5){
      blockedSoon.fill(0)
      let free=0
      for(let d=0;d<4;d++){
        if(blocked[d])continue
        let n=next[4*pos+d]
        if(owner[n]!==id)continue
        let safe=false
        for(let f=0;f<4;f++){
          let b=next[n*4+f]
          if(b>=0&&b!==pos&&owner[b]===id&&(danger[b]>2||trail[b]!==0)) safe=true
        }
        if(safe)free++
        else blockedSoon[d]=1
      }
      if(free)for(let d=0;d<4;d++)if(blockedSoon[d])blocked[d]=1
    }
    // Explore reachable land and keep a line integral for each route.
    depth.fill(-1);depth[anchor]=0
    end=1;queue[0]=anchor
    if(owner[anchor]===id && left>=1) {
      swept.fill(0)
      for(let i=0;i<N;i++)if(owner[i]===id&&trail[i]&&trail[i]!==id){
        let hit=trail[i]
        swept[i]=1
        for(let d=0;d<4;d++){
          let n=i+offsets[d]
          if(owner[n]!==id||trail[n]===hit)continue
          while(n>=0&&n<N&&(d%2===0||(n/W|0)===(i/W|0))){
            if(owner[n]===hit||trail[n]===hit){
              for(let j=i+offsets[d];j!==n;j+=offsets[d])swept[j]=1
              break
            }
            if((d%2===0?Math.abs(n-i)/W:Math.abs(n-i))>26)break
            n+=offsets[d]
          }
        }
      }
      let s=0
      for(let i=0;i<N;i++){
        if(i%W===0)s=0
        let a=owner[i]
        let v=value[i]=(walls[i]||a===id)?0:a===leader?1.95:a?1.6:1
        edge[i]=s+v*.5
        s+=v
        if(i>=W) edge[i-W]=(edge[i-W]+edge[i])*.5
      }
      integral[anchor]=0
      for(let k=0;k<end;k++){
        const i=queue[k],t=depth[i]+1
        for(let d=0;d<4;d++){
          const n=next[i*4+d]
          if(n<0||owner[n]!==id||depth[n]>=0||(!k&&!me.out&&blocked[d]))continue
          from[n]=d; depth[n]=t; queue[end++]=n
          integral[n]=integral[i]+(d===0?-edge[n]:d===2?edge[i]:0)
        }
      }
      // Cache straight approaches to owned cells.
      rays.fill(-2)
      let initial=0, cap=Math.min(72,left)
      if(me.out){
        let path=0
        for(let j=1;j<=me.out;j++){
          let x=history[j-1],y=history[j]
          path+=y===x-W?-edge[y]:y===x+W?edge[x]:0
          cap=Math.min(cap,danger[y]-1)
          initial+=value[y]
        }
        end=1;queue[0]=pos
        depth[pos]=0;integral[pos]=path
      }
      let best=0,start=-1
      const choices=[null,null,null,null], outlook=[0,0,0,0]
      function score(i,a,b,c,d,f,area,w,safe,h=0,u=0){
        const steps=a+b+c+h, dist=depth[i]
        if(steps+dist>left||steps>safe*1.4) return
        const gain=Math.abs(area)+w*.5
        const reward=gain/(steps+2+dist*1.35+me.out*.95)
        const prediction=reward*(1-.40*Math.max(0,steps-safe)/steps)
        if(dist){
          if(steps<=safe*1.12 && prediction>best){best=prediction;start=i}
        } else {
          if(steps<=safe&&(!choices[d]||choices[d].reward<reward))
            choices[d]={reward,a,b,c,d,f,h,u}
          if(prediction>outlook[d])outlook[d]=prediction
        }
      }
      function ray(l,g){
        const key=l*4+g
        if(rays[key]===-2){
          let x=l,r=0,m=0,u=30000
          rays[key]=-1
          for(let c=1;c<=40;c++){
            let y=next[4*x+g]
            if(y<0||trail[y]===id)break
            r+=(g===0?-edge[y]:g===2?edge[x]:0)
            x=y
            u=Math.min(u,danger[x]-1)
            if(owner[x]===id){
              if(depth[x]>=0&&!swept[x]){
                sum[key]=r-integral[x];mass[key]=m
                limit[key]=u;rays[key]=c
              }
              break
            }
            if(c+2>=u*1.4)break
            m+=value[x]
          }
        }
        return key
      }
      let work=0
      for(let z=0;z<end&&work<6000;z++){
        const i=queue[z], dist=depth[i]
        if(dist>Math.min(50,left-1)||dist>15&&best>1.8) break
        const budget=Math.min(cap,left-dist)
        for(let d=0;d<4;d++){
          if(!dist&&blocked[d]) continue
          let j=i, safe=budget, line=integral[i], weight=initial
          for(let a=1;a<=30;a++){
            let n=next[j*4+d]
            if(n<0||trail[n]===id)break
            line+=(d===0?-edge[n]:d===2?edge[j]:0)
            j=n
            safe=Math.min(safe,danger[j]-1)
            if(owner[j]===id){
              if((me.out||a>=2)&&depth[j]>=0&&(!swept[j]||me.out&&a===1))score(i,a,0,0,d,0,line-integral[j],weight,safe)
              break
            }
            if(safe*1.4<a+1)break
            weight+=value[j]
            for(let turn=1;turn<=3;turn+=2){
              let f=(d+turn)&3, g=d^2, l=j, bound=safe,sub=line,w=weight
              for(let b=1;b<=40&&a+b<=bound*1.4;b++){
                n=next[l*4+f]
                if(n<0||trail[n]===id) break
                sub+=(f===0?-edge[n]:f===2?edge[l]:0)
                l=n
                bound=Math.min(bound,danger[l]-1)
                if(owner[l]===id){
                  if(depth[l]>=0&&!swept[l])score(i,a,b,0,d,f,sub-integral[l],w,bound)
                  break
                }
                if(a+b>=bound*1.4)break
                w+=value[l]
                work++
                const key=ray(l,g)
                if(rays[key]>0)score(i,a,b,rays[key],d,f,sub+sum[key],w+mass[key],Math.min(bound,limit[key]))
                if(dist>2||work>2400)continue
                let x=l, ss=sub, ww=w, bb=bound
                for(let c=1;c<=32&&a+b+c<bb*1.4;c++){
                  let y=next[4*x+g]
                  if(y<0||owner[y]===id||trail[y]===id)break
                  ss+=(g===0?-edge[y]:g===2?edge[x]:0)
                  x=y
                  bb=Math.min(bb,danger[x]-1)
                  ww+=value[x];work++
                  let key=ray(x,f^2)
                  if(rays[key]>0&&(c>a||rays[key]<b))score(i,a,b,c,d,f,ss+sum[key],ww+mass[key],Math.min(bb,limit[key]),rays[key],f^2)
                  key=ray(x,f)
                  if(rays[key]>0)score(i,a,b,c,d,f,ss+sum[key],ww+mass[key],Math.min(bb,limit[key]),rays[key],f)
                }
              }
            }
          }
        }
      }
      let chosen
      for(let d=0;d<4;d++){
        const c=choices[d]
        if(!c) continue
        const score=.25*c.reward+.75*outlook[d]
        if(score>best){
          best=score
          start=pos
          chosen=c
        }
      }
      if(start>=0){
        if(start===pos){
          const {a:A,b:B,c:C,d:D,f:E}=chosen
          refresh=Math.min(outlook[D]>chosen.reward*1.005 ? 1 : 4,A-1)
          for(let k=0;k<chosen.h;k++)trip.push(chosen.u)
          for(let k=0;k<C;k++)trip.push(D^2)
          for(let k=0;k<B;k++)trip.push(E)
          for(let k=0;k<A;k++)trip.push(D)
          travel=0
        } else {
          travel=Math.min(5,depth[start]-1)
          while(start!==pos){
            let d=from[start]
            trip.push(d)
            start-=offsets[d]
          }
        }
        return trip.pop()
      }
    }

    if(me.out && backup.length && !blocked[move]&&owner[anchor]===id&&!swept[backup.reduce((n,d)=>n+offsets[d],pos)]){
      trip=backup
      return trip.pop()
    }
    // Recovery and close-range play.
    let best=-1e9,choice=me.dir
    for(let d=0;d<4;d++){
      if(blocked[d]===2)continue
      let n=next[pos*4+d], h=owner[n]===id
      let sc=(h?100:0)+(trail[n]?200:0)-blocked[d]*1000+Math.min(10,danger[n])+rng()
      let exits=0
      for(let f=0;f<4;f++){
        let b=next[n*4+f]
        if(b>=0&&b!==pos&&trail[b]!==id){
          exits++
          sc+=(owner[b]===id?6:1)+(danger[b]>2?1:0)
        }
      }
      if(!exits&&!trail[n])sc-=500
      if(h&&blocked[d])sc+=840
      if(sc>best){choice=d;best=sc}
    }
    if((me.out||owner[pos]!==id)&&best<90){
      end=1;depth.fill(-1);depth[pos]=0
      outer:for(let k=0;k<end;k++){
        const i=queue[k]
        for(let d=0;d<4;d++){
          const n=next[i*4+d]
          if(n<0||trail[n]===id||depth[n]!==-1||(!k&&blocked[d]))continue
          depth[n]=depth[i]+1;from[n]=k?from[i]:d
          if(owner[n]===id){choice=from[n];break outer}
          queue[end++]=n
        }
      }
    }
    travel=refresh=0
    return choice
  }
}

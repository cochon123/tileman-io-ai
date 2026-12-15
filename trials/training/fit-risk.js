// Histogram Newton boosting for rare binary landing events.
// Each .bin page consists of independent matches. No match crosses splits.
import { readFileSync, writeFileSync } from 'node:fs';
import { random } from '../game.js';
import { dir } from './league.js';
const args=process.argv.slice(2);
const [source='landing', tag='risk', pages='50', trees='120', depth='6',
       negative='0.08', lr='.15', seed='712'] = args;
const R=random(+seed);
const page=240, stride=35, D=stride-1;
const read=k=>readFileSync(dir+source+'-'+(k*page)+'.bin');
const train=[], valid=[];
const holdout=k=>(k%10===9);
let N=0,M=0,positive=0,total=0;
for(let k=0;k<+pages;k++) {
  const data=read(k);
  if(holdout(k)) {
    valid.push(data);
    M+=data.length/stride;
  } else {
    let offset=0;
    for(let i=0;i<data.length;i+=stride) {
      total++;
      if (!data[i+D] && R()>=+negative) continue;
      positive+=data[i+D];
      data.copyWithin(offset,i,i+stride);
      offset+=stride;
    }
    train.push(data.subarray(0,offset));
    N+=offset/stride;
  }
}
const all=N+M;
console.log({total,N,M,positive});
const X=Array.from({length:D},()=>new Uint8Array(all));
const y=new Uint8Array(all);
let n=0;
for(const chunk of train.concat(valid)) {
  for(let j=0;j<chunk.length;j+=stride,n++) {
    for(let f=0;f<D;f++) X[f][n]=chunk[j+f];
    y[n]=chunk[j+D];
  }
}
const g=new Float32Array(N), h=new Float32Array(N);
const rows=new Int32Array(N);
const grad=new Float64Array(256), hess=new Float64Array(256);
const eta=+lr, penalty=2;
const initial=Math.log(positive/(N-positive));
const offset=Math.log(+negative);
const pred=new Float64Array(all).fill(initial);
const round=v=>+v.toFixed(6);
const forest=[], metrics=[];
const usage=Array(D).fill(0);
function split(tree,start,end,level) {
  let G=0,H=0;
  for(let j=start;j<end;j++) {const i=rows[j];G+=g[i];H+=h[i];}
  let best=G*G/(H+penalty)+.25, col=-1,cut=-1;
  const parent=tree.length;
  if (level<+depth && end-start>=50 && H>5) {
    for(let f=0;f<D;f++) {
      if(R()<.18) continue;
      const x=X[f];
      grad.fill(0);hess.fill(0);
      for(let j=start;j<end;j++) {
        const i=rows[j], z=x[i];
        grad[z]+=g[i];hess[z]+=h[i];
      }
      let A=0,B=0;
      for(let z=0;z<255;z++) {
        if(!hess[z]) continue;
        A+=grad[z];B+=hess[z];
        if (B<2 || H-B<2) continue;
        const score=A*A/(B+penalty)+(G-A)**2/(H-B+penalty);
        if (score>best) {best=score;col=f;cut=z;}
      }
    }
  }
  if(col===-1) {
    tree.push(-1, round(eta*Math.max(-3,Math.min(3,G/(H+penalty)))));
    return;
  }
  usage[col]++;
  let mid=start;
  const val=X[col];
  for(let j=start;j<end;j++) {
    const i=rows[j];
    if(val[i]<=cut) {
      rows[j]=rows[mid];rows[mid++]=i;
    }
  }
  tree.push(col,cut-80,0);
  split(tree,start,mid,level+1);
  tree[parent+2]=tree.length;
  split(tree,mid,end,level+1);
}
function measure(t) {
  let loss=0, sq=0, count=0, pos=0, hit=0, rejected=0;
  let boxHit=0,boxRejected=0;
  for(let i=N;i<all;i++) {
    const s=pred[i]+offset;
    const p=1/(1+Math.exp(-s));
    pos+=y[i];count+=p;
    loss+=Math.log1p(Math.exp(s))-y[i]*s;
    sq+=(p-y[i])**2;
    if(p>.04) {hit+=y[i];rejected++;}
    if(X[8][i]<=81) {boxHit+=y[i];boxRejected++;}
  }
  const rec={trees:t,loss:round(loss/M),brier:round(sq/M), prevalence:round(pos/M),
    prediction:round(count/M),recall:round(hit/pos),reject:round(rejected/M),
    boxRecall:round(boxHit/pos),boxReject:round(boxRejected/M)};
  metrics.push(rec);
  console.log(t,round(loss/M),round(hit/pos),round(rejected/M));
}
measure(0);
const start=Date.now();
for(let t=1;t<=+trees;t++) {
  let size=0;
  for(let i=0;i<N;i++) {
    const p=1/(1+Math.exp(-pred[i]));
    g[i]=y[i]-p;h[i]=p*(1-p);
    if (R()<.66) rows[size++]=i;
  }
  const tree=[];
  split(tree,0,size,0);
  for(let i=0;i<all;i++) {
    let j=0;
    while(tree[j]>=0) j=X[tree[j]][i]-80<=tree[j+1]?j+3:tree[j+2];
    pred[i]+=tree[j+1];
  }
  forest.push(tree);
  if (t%10===0 || t===+trees) {
    measure(t);
    const model={args,initial:round(initial+offset),N,M,total,positive,usage,metrics,forest,seconds:(Date.now()-start)/1000};
    writeFileSync(dir+tag+'.json',JSON.stringify(model));
  }
}

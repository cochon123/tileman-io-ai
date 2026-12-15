// ES with full games as the objective. Every evolving seat contributes one
// return. Antithetic policies face one another, with the assignment shuffled.
import { Game, rank, random } from '../game.js';
import { dir, scenario, parallel, listen, round, loadBot } from './league.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { isMainThread } from 'node:worker_threads';

const args = process.argv.slice(2);
const [source='base1', tag='exp1', iterations=30, batch=240, base=310001,
       style='swift', noise=.65, lr=.105, threads=3, init='-', legacy='veteran'] = args;
const original = readFileSync(dir+source+'.js','utf8');
const marker = /\/\*weights\*\/ (\[[^;]+\]); \/\/ trained/;
const input = init === '-' ? JSON.parse(original.match(marker)[1]) : JSON.parse(readFileSync(dir+init+'.json')).weights;
const D = input.length;
const adapter = tag + '-train.js';
const make = v => original.replace(marker,'/*weights*/ '+JSON.stringify(v)+'; // trained');
if (isMainThread) {
  const text = original.replace('function factory(rng, {','function factory(rng, { weights,').replace(marker,'weights;');
  writeFileSync(dir+adapter, text);
}
const bot = (await import('./'+adapter)).default;
const rivals = await Promise.all(legacy.split(',').map(loadBot));
function normal(u) {
  return Math.sqrt(-2*Math.log(Math.max(1e-10,u())))*Math.cos(6.283185307179586*u());
}
function simulate({gen, i, center, sd}) {
  const j = gen * +batch + i;
  const s = scenario(j, +base, style === 'blend' ? (j%5===0?'standard':'swift') : style);
  const u = random(s.seed ^ 0x1315adf);
  const n = s.count;
  const seats = Array.from({length:n},(_,i)=>i);
  for (let k=n-1; k>0; k--) {
    const z = Math.floor(u()*(k+1));
    [seats[k],seats[z]] = [seats[z],seats[k]];
  }
  const field = new Array(n), eps = [];
  const evolving = Math.floor((u() < .25 ? Math.ceil(.66*n) : n) / 2) * 2;
  for (let k=0; k<evolving; k+=2) {
    const x = Array.from({length:D},()=>normal(u));
    for (let a=0; a<=1; a++) {
      const seat=seats[k+a];
      eps[seat]=x.map(v=>a?-v:v);
      const w=center.map((v,d)=>v+sd*eps[seat][d]);
      field[seat]=(rng,cfg)=>bot(rng,{...cfg,weights:w});
    }
  }
  for (let k=evolving; k<n; k++)
    field[seats[k]]=rivals[Math.floor(u()*rivals.length)];
  const g = new Game(field,s.seed,s);
  while (!g.done) g.step();
  const order = g.players.slice().sort(rank);
  const grad=Array(D).fill(0);
  let alive=0,first=0,peak=0;
  for (let k=0; k<n; k++) {
    const p=order[k], x=eps[p.id-1];
    if (!x) continue;
    const advantage = p.alive ? Math.min(1.5,p.area*n/(s.W*s.H)) : 0;
    const score = .27*(k===0) + .43*(1-k/(n-1)) + .24*advantage + .06*p.alive;
    alive += p.alive;
    peak += p.peak*n/(s.W*s.H);
    first += k===0;
    for (let d=0; d<D; d++) grad[d]+=x[d]*score;
  }
  return {grad,alive,first,peak,evolving};
}
if (!isMainThread) {
  listen(simulate);
} else {
  const m=Array(D).fill(0), v=m.slice(), history=[];
  const center=input.slice();
  let weights=center.slice();
  const cached = process.env.RESUME ? JSON.parse(readFileSync(dir+tag+'.json')).history : [];
  const start=Date.now()-1000*(cached.at(-1)?.t||0);
  for (let gen=0; gen<+iterations; gen++) {
    const progress=gen/+iterations, sd=+noise*(1-.58*progress);
    const step=+lr*(1-.67*progress);
    const jobs=Array.from({length:+batch},(_,i)=>({gen,i,center,sd}));
    const results=cached[gen] ? [] : await parallel(new URL(import.meta.url),jobs,+threads);
    const sum=key=>results.reduce((a,b)=>a+b[key],0);
    const n=sum('evolving'), grad=cached[gen]?.grad || Array(D).fill(0);
    for (const r of results) for (let d=0;d<D;d++) grad[d]+=r.grad[d]/n;
    for (let d=0; d<D; d++) {
      m[d]=.8*m[d]+.2*grad[d];
      v[d]=.95*v[d]+.05*grad[d]**2;
      const upd=(m[d]/(1-.8**(gen+1))) / Math.sqrt(v[d]/(1-.95**(gen+1))+1e-10);
      center[d]=center[d]*.996 + step*upd;
      weights[d]=((gen<3?0:.78)*weights[d]+(gen<3?1:.22)*center[d]);
    }
    if (cached[gen]) { history.push(cached[gen]); continue; }
    const record={gen:gen+1, n, wins:sum('first'), survival:round(sum('alive')/n),
      peak:round(sum('peak')/n), t:Math.round((Date.now()-start)/1000),center:center.map(round),grad,sd,step};
    history.push(record);
    writeFileSync(dir+tag+'.json',JSON.stringify({args,weights:weights.map(round),history},null,1));
    writeFileSync(dir+tag+'.js',make(weights.map(round)));
    console.log(gen+1,record.t,record.survival,record.peak,record.wins,record.center.join(' '));
  }
}

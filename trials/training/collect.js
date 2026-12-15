// Supervised landing-risk labels from actual changes of ownership.
import { Game, random } from '../game.js';
import { dir, scenario, listen, parallel, loadBot } from './league.js';
import { isMainThread } from 'node:worker_threads';
import { readFileSync,writeFileSync,openSync,writeSync,closeSync,existsSync } from 'node:fs';

const [name='v3', tag='landing', games='6000', base='759991', threads='3'] = process.argv.slice(2);
const source = readFileSync(dir+name+'.js','utf8');
const template = readFileSync(dir+'base4b.js','utf8');
const segment = (a,b) => template.slice(template.indexOf(a),template.indexOf(b));
const extra=readFileSync(dir+'risk-features.txt','utf8');
if (isMainThread) {
  const data=source.replace('function factory(rng, {','function factory(rng, { record,')
    .replace('  // Earliest',segment('  const rectangles','  const risk')+extra+'\n  // Earliest')
    .replace('      if (q.out) histories[q.id].push(pos(q));',segment('      if (q.out) {','      else histories'))
    .replace('    if (plan.length) return direction(here,plan.shift());',`
    if (!target && plan.length && (obs.tick+id)%3===0 && owner[plan.at(-1)] === id) {
      for (const q of foes) {
        if (features(plan.at(-1),plan.length,q)) record(fv,plan.at(-1),plan.length,q.id,id);
      }
    }
    if (plan.length) return direction(here,plan.shift());`);
  writeFileSync(dir+tag+'-sampler.js',data);
}
const bot=await loadBot(tag+'-sampler');
const rivals=await Promise.all(['v0','veteran','v2'].map(loadBot));
const width=35;
function simulate(i) {
  const s = scenario(i,+base,i%7<2?'standard':'swift');
  const u = random(s.seed ^ 58781);
  const rows=[], pending=Array.from({length:s.count+1},()=>[]);
  const record = (x,goal,time,enemy,id) => {
    const row = new Uint8Array(width);
    for (let j=0;j<x.length;j++) row[j]=Math.max(0,Math.min(255,x[j]+80));
    pending[enemy].push({goal,until:g.tick+time,row,id});
    rows.push(row);
  };
  const field=Array.from({length:s.count},(_,k)=>k && u()<.13 ? rivals[Math.floor(u()*rivals.length)] :
    (rng,cfg)=>bot(rng,{...cfg,record}));
  const g=new Game(field,s.seed,s);
  while (!g.done) {
    g.step();
    for (const p of g.players) {
      if (!p.alive) { pending[p.id].length=0; continue; }
      if (p.out) continue;
      for (const z of pending[p.id])
        if (g.tick<=z.until && g.owner[z.goal]===p.id) z.row[width-1]=1;
      pending[p.id].length=0;
    }
  }
  const flat=new Uint8Array(rows.length*width);
  for (let j=0;j<rows.length;j++) flat.set(rows[j],width*j);
  return flat;
}
if (!isMainThread) listen(simulate);
else {
  const t=Date.now(), page=240;
  for (let start=0; start<+games; start+=page) {
    const filename=dir+tag+'-'+start+'.bin';
    if (existsSync(filename)) continue;
    const n=Math.min(+games-start,page);
    const out=await parallel(new URL(import.meta.url),Array.from({length:n},(_,k)=>start+k),+threads);
    let rows=0, pos=0;
    const f=openSync(filename,'w');
    for (const chunk of out) {
      rows+=chunk.length/width;
      for(let k=width-1;k<chunk.length;k+=width) pos+=chunk[k];
      writeSync(f,chunk);
    }
    closeSync(f);
    console.log(start+n,rows,pos,(Date.now()-t)/1000);
  }
}

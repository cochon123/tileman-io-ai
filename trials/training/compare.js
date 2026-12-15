// Run paired games for each candidate, or seat each candidate together.
import { dir, scenario, evaluate, stats, loadBot, parallel, listen, fieldFor, round } from './league.js';
import { isMainThread } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import { Game, rank, random } from '../game.js';
const args = process.argv.slice(2);
const [names,opp,n,base,style,mode,tag,threads='3'] = args;
const labels = names.split(',');
const bots = await Promise.all(labels.map(loadBot));
const rivals = await Promise.all(opp.split(',').map(loadBot));

function tourney(s,field) {
  const u = random(s.seed ^ 0x9cbca7a1);
  const seats = [s.seat];
  const free = field.map((_,j)=>j).filter(k=>k!==s.seat);
  while (seats.length < bots.length) seats.push(free.splice(Math.floor(u()*free.length),1)[0]);
  for (let k=0;k<bots.length;k++) field[seats[k]]=bots[k];
  const g = new Game(field,s.seed,s);
  while (!g.done) g.step();
  const order = g.players.slice().sort(rank);
  return seats.map(seat=>{
    const p = g.players[seat], place=order.indexOf(p)+1;
    return { ...s, seat, win:+(place===1), place, rank:1-(place-1)/(s.count-1), alive:+p.alive,
      steps:p.steps, kills:p.kills, tiles:p.area, area:p.area/(s.W*s.H), peak:p.peak/(s.W*s.H),
      margin:(p.area-order.find(q=>q!==p).area)/(s.W*s.H), gain:0,loss:0,blocked:0,us:0 };
  });
}
function evalGame(i) {
  const s = scenario(i,+base,style);
  const field = fieldFor(s,rivals,mode.replace('tour-',''));
  if (mode.startsWith('tour')) return tourney(s,field);
  return bots.map(b=>evaluate(s,b,field));
}
function summarize(rows) {
  return Object.fromEntries(labels.map((label,j)=>{
    const z=rows.map(r=>r[j]), other=rows.map(r=>r[0]);
    const diffs = z.map((r,k)=>r.win-other[k].win);
    const delta = diffs.reduce((a,b)=>a+b,0)/z.length;
    const stderr = Math.sqrt(diffs.reduce((a,b)=>a+(delta-b)**2,0)/(z.length-1)/z.length);
    const beat = z.reduce((a,b,k)=>a+Math.sign(other[k].place-b.place),0)/z.length;
    const m = stats(z);
    if (mode.startsWith('tour')) for (const k of ['us','idle','gain','loss']) delete m[k];
    return [label,{...m,delta:round(delta),se:round(stderr),beat:round(beat)}];
  }));
}
if (!isMainThread) listen(evalGame);
else {
  const t = Date.now();
  const rows = await parallel(new URL(import.meta.url),Array.from({length:+n},(_,i)=>i),+threads);
  const elapsed = (Date.now()-t)/1000;
  const summary=summarize(rows);
  const groups={};
  for (const key of ['tier','layout']) for (const val of new Set(rows.map(r=>r[0][key]))) {
    const m=summarize(rows.filter(r=>r[0][key]===val));
    groups[key+' '+val]=m;
  }
  console.log(args,elapsed);
  console.table(summary);
  console.table(Object.fromEntries(Object.entries(groups).map(([group,v])=>
    [group,Object.fromEntries(labels.map(label=>[label,v[label].win]))])));
  writeFileSync(dir+tag+'.json',JSON.stringify({args,elapsed,summary,groups,rows}));
}

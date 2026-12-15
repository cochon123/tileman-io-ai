// Shared deterministic experiment harness. Uses the unmodified match engine.
import { Game, rank, random } from '../game.js';
import { spar, veteran } from '../practice.js';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export const layouts = ['open','islands','lanes','notches'];
export const dir = fileURLToPath(new URL('.', import.meta.url));
export const round = x => +x.toFixed(4);

export function scenario(i, base = 10000, style = 'standard') {
  const seed = (Math.imul(1299721, i) + base) >>> 0;
  const u = random(seed ^ 0xbeeffeed);
  const small = [[48,36,360],[60,40,500],[72,48,600],[80,64,900],[108,80,1200]];
  const med = [[60,40,420],[64,56,500],[72,48,700],[88,60,800],[96,72,1000]];
  const big = [[60,40,420],[72,48,600],[90,60,750],[96,64,900],[108,80,1050]];
  const tier = i % 3, layout = layouts[(i >> 0) % 4];
  const r = Math.floor(u()*5);
  let [W,H,LIMIT] = [small,med,big][tier][r];
  let count = [3,6,11][tier] + Math.floor(u()*[3,5,6][tier]);
  if (style === 'swift') {
    W = [48,56,70][tier] + 4*Math.floor(u()*4);
    H = [36,38,46][tier] + 4*Math.floor(u()*3);
    LIMIT = 300 + 60 * Math.floor(u()*4);
    count = [3,6,10][tier] + Math.floor(u()*3);
  }
  if (style === 'duel') count = 3;
  if (style === 'wide') {W = 108; H = 80; LIMIT = 1200;}
  if (style === 'independent') {
    W = 48 + Math.floor(u()*61);
    H = Math.max(36, Math.min(80, Math.floor(W*(.53+.37*u()))));
    LIMIT = Math.round(300 + 900*u());
    if (W*H < 2300 && count > 12) count = 12;
  }
  const seat = i % 7 === 0 ? count-1 : Math.floor(u()*count);
  return { i, seed, W, H, LIMIT, layout:style === 'open' ? 'open' : layout, count, seat, tier };
}

export async function loadBot(name) {
  if (name === 'veteran') return veteran;
  if (name === 'entry') return (await import('../entry.js')).default;
  if (name.startsWith('spar')) return spar(+(name.slice(4) || 5),true);
  return (await import('./'+name+'.js')).default;
}
export function fieldFor(s, rivals, mode) {
  const u = random(s.seed ^ 0x55f0);
  const offset = Math.floor(u() * s.count);
  return Array.from({length:s.count}, (_,j) => {
    const k = ((j-s.seat+s.count)%s.count) - 1;
    if (k < 0) return null;
    if (mode === 'practice') return (j+offset) % 2 === 0 ? veteran : spar(3+(j%7),j%3!==0);
    if (mode === 'mixed' && k >= Math.ceil((s.count-1)*.5))
      return u() < .6 ? veteran : spar(3+(j%7),true);
    if (mode === 'pair' && k >= 1) return k%2 ? spar(5,true) : veteran;
    return rivals[(k+offset)%rivals.length];
  });
}
export function evaluate(s, bot, field, profile = true) {
  let cpu = 0, peakMove = 0, idle = 0, maxIdle = 0, captures = 0, outside = 0, blocked = 0;
  const a = field.slice(), {seat, W, H, LIMIT} = s;
  a[seat] = profile ? (rng,cfg) => {
    const b = bot(rng,cfg);
    return obs => {
      const t = performance.now(), move = b(obs), dt = performance.now() - t;
      cpu += dt;
      peakMove = Math.max(peakMove, dt);
      return move;
    };
  } : bot;
  const g = new Game(a,s.seed,s), p = g.players[seat];
  const checkpoints = [];
  let death = '', maxRival = 0, gained = 0, lost = 0;
  while (!g.done) {
    const prev = p.area, out = p.out, alive = p.alive;
    g.step();
    if (alive) {
      if (!p.alive) {
        const j = p.y*W+p.x;
        death = g.players.some(q=>q!==p && q.steps===p.steps && q.x===p.x && q.y===p.y)
          ? 'head' : p.x<0 || p.y<0 || p.x>=W || p.y>=H || g.walls[j] ? 'wall' : 'cut';
      } else {
        if (p.out) outside++;
        if (!p.out && out) captures++;
        if (p.area > prev) gained += p.area - prev;
        if (p.area < prev) lost += prev - p.area;
        if (p.out) idle = 0;
        else { idle++; maxIdle = Math.max(idle,maxIdle); if (idle > 10) blocked++; }
      }
    }
    if (g.tick % 100 === 0) checkpoints.push(p.area);
  }
  const order = g.players.slice().sort(rank);
  const place = order.indexOf(p)+1;
  maxRival = order.find(q=>q!==p).area;
  return {...s, win:+(place===1), place, rank:1-(place-1)/(s.count-1), alive:+p.alive,
    steps:p.steps, kills:p.kills, tiles:p.area, area:p.area/(W*H), peak:p.peak/(W*H), maxRival,
    margin: (p.area-maxRival)/(W*H), gain:gained, loss:lost, death, captures, outside,
    blocked, maxIdle, checkpoints, us:1000*cpu/p.steps, peakMs:peakMove};
}
export function stats(rows) {
  const n=rows.length;
  const sum = key => rows.reduce((a,b)=>a+b[key],0);
  const mean = k=>round(sum(k)/n);
  return { n, wins:sum('win'), win:mean('win'), rank:mean('rank'), alive:mean('alive'),
    peak:mean('peak'), area:mean('area'), margin:mean('margin'), kills:mean('kills'),
    gain:mean('gain'), loss:mean('loss'), idle:mean('blocked'), us:mean('us') };
}
export async function parallel(source, jobs, threads = 3, onResult) {
  let next = 0, completed = 0;
  const answers = [];
  await Promise.all(Array.from({length:Math.min(threads,jobs.length)},()=>new Promise((resolve,reject)=>{
    const w = new Worker(source, {argv:process.argv.slice(2),workerData:{worker:true},resourceLimits:{maxOldGenerationSizeMb:1750}});
    w.on('error', reject);
    w.on('exit',code=>code ? reject(Error('Exit code '+code)) : resolve());
    const send = () => {
      if (next < jobs.length) { const i = next++; w.postMessage([i,jobs[i]]); }
      else w.postMessage(null);
    };
    w.on('message',([i,answer])=>{
      answers[i]=answer;
      completed++;
      if (onResult) onResult(answer,completed,i);
      send();
    });
    send();
  })));
  return answers;
}
export function listen(fn) {
  parentPort.on('message',async msg=>{
    if (!msg) return parentPort.close();
    const [i,job] = msg;
    parentPort.postMessage([i, await fn(job)]);
  });
}
export function show(rows) {
  const groups = { overall: stats(rows) };
  for (let key of ['tier','layout']) for (let x of new Set(rows.map(r=>r[key]))) {
    groups[key+' '+x] = stats(rows.filter(r=>r[key]===x));
  }
  console.table(groups);
}
async function main() {
  const [bot='entry', opp='v0', n='96', base='10000', style='standard',
    mode='all', tag='tmp', threads='3'] = process.argv.slice(2);
  const args={bot,opp,n,base,style,mode,tag,threads};
  const t=Date.now();
  const rows=await parallel(new URL(import.meta.url),Array.from({length:+n},(_,i)=>({...args,i})),+threads);
  const elapsed = (Date.now()-t)/1000;
  console.log(args,elapsed);
  writeFileSync(dir+tag+'.json',JSON.stringify({args,elapsed,stats:stats(rows),rows},null,1));
  show(rows);
}
if (fileURLToPath(import.meta.url) === process.argv[1]) {
  if (isMainThread) await main();
  else listen(async ({bot,opp,base,style,mode,i})=>{
    const s=scenario(i,+base,style);
    const field=fieldFor(s, await Promise.all(opp.split(',').map(loadBot)),mode);
    return evaluate(s, await loadBot(bot),field);
  });
}

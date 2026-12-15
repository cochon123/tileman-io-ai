import { Game, rank } from '../game.js';
import { scenario, fieldFor, loadBot, dir } from './league.js';
import { readFileSync,writeFileSync } from 'node:fs';
const [agent,opp,list,base='30000',style='standard',mode='all', dump='0',last='14']=process.argv.slice(2);
const original=readFileSync(dir+agent+'.js','utf8');
const tagged=original.replace('function factory(rng, {','function factory(rng, { debug,')
  .replace('    if (plan.length) return direction(here,plan.shift());',
   '    debug({plan:plan.slice(),target}); if (plan.length) return direction(here,plan.shift());');
writeFileSync(dir+'trace-'+agent+'.js',tagged);
const bot=await loadBot('trace-'+agent);
const rivals=await Promise.all(opp.split(',').map(loadBot));
for (const i of list.split(',').map(Number)) {
  const s=scenario(i,+base,style);
  const field=fieldFor(s,rivals,mode);
  let log, next, chosen;
  field[s.seat]=(rng,cfg)=>{
    const b=bot(rng,{...cfg,debug:o=>{log=o;}});
    return obs=>{log=null; chosen=b(obs);return chosen;};
  };
  const g = new Game(field, s.seed, s), p=g.players[s.seat];
  const {W,H}=s;
  const pos=q=>q.y*W+q.x;
  const label=i=>(i%W)+','+Math.floor(i/W);
  const mark=k=>k===0?'.':k===p.id?'#':String.fromCharCode(64+k);
  function draw() {
    let a=[];
    for(let y=0;y<H;y++) {
      let z='';
      for(let x=0;x<W;x++) {
        const j=y*W+x,q=g.players.find(q=>q.alive&&pos(q)===j);
        z+=q ? (q===p?'@':'*') : g.walls[j]?'X':g.trail[j]===p.id?'+':g.trail[j]?mark(g.trail[j]).toLowerCase():log?.plan.includes(j)?'~':mark(g.owner[j]);
      }
      a.push(z);
    }
    console.log(a.join('\n'));
  }
  let trail=[],history=[],idle=0, longest=0;
  while (!g.done && p.alive) {
    const was=pos(p), out=p.out, area=p.area, prev=log;
    g.step();
    if (p.out) {trail.push(pos(p)); idle=0;}
    else {trail=[];idle++;longest=Math.max(longest,idle);}
    const deadline = log?.plan.at(-1);
    const q=g.players.filter(q=>q.id!==p.id && q.steps===p.steps)
      .map(q=>[q,Math.min(...[...trail,pos(p),...(log?.plan||[])].map(j=>Math.abs(q.x-j%W)+Math.abs(q.y-Math.floor(j/W))))])
      .sort((a,b)=>a[1]-b[1])[0];
    history.push([g.tick,label(was),'URDL'[chosen],p.out,p.area,log?.target||'-',
      deadline===undefined?'-':label(deadline)+mark(g.owner[deadline]),log?.plan.length,
      q?.[1], q?mark(q[0].id)+label(pos(q[0]))+' o'+q[0].out+' a'+q[0].area:'-',prev?.plan[1]===pos(p)?'':'new']);
    if (g.tick===+dump || (dump==='idle'&&idle===40)) draw();
  }
  console.log(i,s.seat+1,s.count,s.layout,s.W,s.H,p.alive,longest);
  console.log(history.slice(-last).map(a=>a.join(' ')).join('\n'));
}

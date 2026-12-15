import { readFileSync, writeFileSync } from 'node:fs';
import { dir } from './league.js';
const [template, weights, risk, count, target] = process.argv.slice(2);
const src=readFileSync(dir+template+'.js','utf8');
const model=JSON.parse(readFileSync(dir+risk+'.json'));
const params=weights==='-'?null:JSON.parse(readFileSync(dir+weights+'.json')).weights;
const marker=/\/\*weights\*\/ (\[[^;]+\]); \/\/ trained/;
let output=src.replace('/*forest*/ []',JSON.stringify(model.forest.slice(0,+count)))
  .replace('/*prior*/ 0',model.initial);
if(params) output=output.replace(marker,'/*weights*/ '+JSON.stringify(params)+'; // trained');
writeFileSync(dir+target+'.js',output);


import {readFileSync,writeFileSync} from 'node:fs';
import {dir,round} from './league.js';
const [template, params, output, gen] = process.argv.slice(2);
const marker = /\/\*weights\*\/ (\[[^;]+\]); \/\/ trained/;
const source = readFileSync(dir+template+'.js','utf8');
const data = JSON.parse(readFileSync(dir+params+'.json'));
const defaults = JSON.parse(source.match(marker)[1]);
const w = gen ? data.history[+gen-1].center : data.weights;
const values = defaults.map((v,i)=>round(w[i] ?? v));
writeFileSync(dir+output+'.js',source.replace(marker,'/*weights*/ '+JSON.stringify(values)+'; // trained'));


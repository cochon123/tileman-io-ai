import { random } from "./game.js";
import astra from "./bots/astra.js";
import sol from "./bots/sol.js";
import terra from "./bots/terra.js";
import opus from "./bots/opus.js";
import haiku from "./bots/haiku.js";
import deepseek from "./bots/deepseek.js";
import astra62 from "./bots/astra62.js";

export const roster = [
  ["GPT-6.3 Astra", "#54e1bf", astra],
  ["GPT-6.2 Sol", "#ffb555", sol],
  ["GPT-6.1 Terra", "#a199ff", terra],
  ["Claude Opus 5.5", "#ff7396", opus],
  ["Claude Haiku 5.5", "#69caff", haiku],
  ["DeepSeek V4.1 Flash", "#d2ef62", deepseek],
  ["GPT-6.2 Astra", "#ff854d", astra62],
].map(([name, color, bot]) => ({ name, color, bot }));

export function seats(offset, seed, entrants = roster) {
  const lineup = entrants.slice();
  const rng = random(seed ^ 0x73b51);
  for (let i = lineup.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [lineup[i], lineup[j]] = [lineup[j], lineup[i]];
  }
  return lineup.slice(offset).concat(lineup.slice(0, offset));
}

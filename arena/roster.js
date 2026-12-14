import { random } from "./game.js";
import astra from "./bots/astra.js";
import astra62 from "./bots/astra62.js";
import sol from "./bots/sol.js";
import sol61 from "./bots/sol61.js";
import terra from "./bots/terra.js";
import haiku from "./bots/haiku.js";
import opus from "./bots/opus.js";
import sonnet from "./bots/sonnet.js";
import deepseek from "./bots/deepseek.js";
import gemini from "./bots/gemini.js";

export const roster = [
  ["GPT-6.3 Astra", "#54e1bf", astra, "6.3 Astra"],
  ["GPT-6.2 Astra", "#ff8844", astra62, "6.2 Astra"],
  ["GPT-6.2 Sol", "#ffd255", sol, "6.2 Sol"],
  ["GPT-6.1 Sol", "#ff5b64", sol61, "6.1 Sol"],
  ["GPT-6.1 Terra", "#a299ff", terra, "Terra"],
  ["Claude Opus 5.5", "#ff81c1", opus, "Opus"],
  ["Claude Sonnet 5.5", "#41a2ff", sonnet, "Sonnet"],
  ["Claude Haiku 5.5", "#83e5ff", haiku, "Haiku"],
  ["DeepSeek V4.1 Flash", "#cbf45b", deepseek, "DeepSeek"],
  ["Gemini 4 Hydrogen", "#f6e7db", gemini, "Gemini"],
].map(([name, color, bot, short]) => ({ name, color, bot, short }));

export const formats = [
  { name: "Sprint", W: 52, H: 39, LIMIT: 360, count: 4 },
  { name: "Classic", W: 74, H: 50, LIMIT: 650, count: 7 },
  { name: "Royale", W: 96, H: 64, LIMIT: 900, count: roster.length },
];

export function seats(offset, seed, format) {
  const lineup = roster.slice();
  const rng = random(seed ^ 0x73b51);
  for (let i = lineup.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [lineup[i], lineup[j]] = [lineup[j], lineup[i]];
  }
  return lineup
    .slice(offset)
    .concat(lineup.slice(0, offset))
    .slice(0, formats[format].count);
}

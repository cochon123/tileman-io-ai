import { createHash } from "node:crypto";
import { random } from "./game.js";
export const authors = {
  a63: "GPT-6.3 Astra",
  a62: "GPT-6.2 Astra",
  s62: "GPT-6.2 Sol",
  s61: "GPT-6.1 Sol",
  terra: "GPT-6.1 Terra",
  opus: "Claude Opus 5.5",
  sonnet: "Claude Sonnet 5.5",
  haiku: "Claude Haiku 5.5",
  flash: "DeepSeek V4.1 Flash",
  gemini: "Gemini 4 Hydrogen",
};
export const ids = Object.keys(authors);
// Late entry, added after the December 14 trial. Its entries take over one existing
// seat in every ranked standard game, so the field, maps and seeds stay identical.
// It is kept out of ids so the published board order does not change.
export const late = {
  id: "dsk",
  name: "DeepSeek V4.1 Flash 1214",
  seat: "flash",
  waves: 2,
};
export const formats = ["sprint", "classic", "royale"];
export const specialties = ["expansion", "combat", "survival"];
export const commitment =
  "d21a02212682102d19e09eaddf81a2617fea0322d95d0a31de8e0c8f92b48ed6";
export const digest = (data) => createHash("sha256").update(data).digest("hex");
const sizes = {
  sprint: [4, 49, 65, 37, 46, 320, 470],
  classic: [7, 63, 84, 44, 61, 490, 740],
  royale: [10, 71, 101, 52, 76, 710, 1050],
  expansion: [4, 89, 108, 63, 80, 460, 610],
  combat: [7, 48, 54, 36, 40, 420, 580],
  survival: [10, 56, 76, 41, 53, 880, 1200],
  final: [11, 73, 103, 52, 75, 680, 980],
  previous: [11, 73, 103, 52, 75, 680, 980],
};
export function board(key, format, map) {
  const seed = parseInt(digest([key, format, map].join("/")).slice(0, 8), 16);
  const rng = random(seed ^ 0x3f5ae002);
  const int = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const [count, a, b, c, d, e, f] = sizes[format];
  const layout =
    format === "previous" || format === "expansion"
      ? "open"
      : format === "survival"
        ? ["islands", "lanes", "notches"][map % 3]
        : ["open", "islands", "lanes", "notches"][map % 4];
  const cfg = { W: int(a, b), H: int(c, d), LIMIT: int(e, f), layout };
  const order = count === 11 ? [...ids, "long"] : ids.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = int(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { seed, format, map, cfg, count, order };
}
export function* schedule(key, stage) {
  const challenges = stage === "challenge";
  const lateEntry = stage === "late";
  const groups = challenges
    ? [...formats, "final", "previous"]
    : [...formats, ...specialties];
  for (const format of groups) {
    const limit = formats.includes(format)
      ? 16
      : specialties.includes(format)
        ? 8
        : 12;
    for (let map = 0; map < limit; map++) {
      const { seed, cfg, count, order } = board(key, format, map);
      const waves = format === "previous" ? 1 : lateEntry ? late.waves : 5;
      for (let wave = 1; wave <= waves; wave++) {
        for (let offset = 0; offset < order.length; offset++) {
          const lineup = order
            .slice(offset)
            .concat(order.slice(0, offset))
            .slice(0, count);
          if (challenges && count !== 11) {
            if (!lineup.includes("a63")) continue;
            lineup[lineup.indexOf("a63")] = "long";
          }
          if (lateEntry) {
            if (!lineup.includes(late.seat)) continue;
            lineup[lineup.indexOf(late.seat)] = late.id;
          }
          yield { format, map, seed, cfg, wave, offset, lineup };
        }
      }
    }
  }
}

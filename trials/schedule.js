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
// Late entries, added after the December 14 trial. Each one takes over one existing
// seat in every ranked standard game, so the field, maps and seeds stay identical.
// They are kept out of ids so the published board order does not change. Append only:
// late.json lists each entry's games in this order.
export const lateEntries = [
  { id: "dsk", name: "DeepSeek V4.1 Flash 1214", seat: "flash", waves: 2 },
  { id: "op56", name: "Claude Opus 5.6", seat: "opus", waves: 2 },
  { id: "so56", name: "Claude Sonnet 5.6", seat: "sonnet", waves: 2 },
  { id: "hel", name: "Gemini Helium", seat: "gemini", waves: 2 },
];
export const lateSlots = lateEntries.flatMap(({ id, waves }) =>
  Array.from({ length: waves }, (_, i) => id + (i + 1)),
);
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
// Combined field: every 30-minute model, late entries included, in one round robin on
// fresh maps. The key is derived from the revealed trial key, so nobody chose it.
export const fieldIds = [...ids, ...lateEntries.map((e) => e.id)];
export const fieldWaves = 2;
export const stageKey = (key, stage) => (stage === "field" ? key + "/field" : key);
export function board(key, format, map, roster) {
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
  const order = roster
    ? roster.slice()
    : count === 11
      ? [...ids, "long"]
      : ids.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = int(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { seed, format, map, cfg, count, order };
}
export function* schedule(key, stage) {
  if (stage === "field") {
    for (const format of formats)
      for (let map = 0; map < 16; map++) {
        const { seed, cfg, count, order } = board(key, format, map, fieldIds);
        for (let wave = 1; wave <= fieldWaves; wave++)
          for (let offset = 0; offset < order.length; offset++) {
            const lineup = order
              .slice(offset)
              .concat(order.slice(0, offset))
              .slice(0, count);
            yield { format, map, seed, cfg, wave, offset, lineup };
          }
      }
    return;
  }
  if (stage === "late") {
    for (const { id, seat, waves } of lateEntries)
      for (const g of schedule(key, "standard")) {
        if (g.wave > waves || !g.lineup.includes(seat)) continue;
        const lineup = g.lineup.slice();
        lineup[lineup.indexOf(seat)] = id;
        yield { ...g, lineup };
      }
    return;
  }
  const challenges = stage === "challenge";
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
      for (let wave = 1; wave <= (format === "previous" ? 1 : 5); wave++) {
        for (let offset = 0; offset < order.length; offset++) {
          const lineup = order
            .slice(offset)
            .concat(order.slice(0, offset))
            .slice(0, count);
          if (challenges && count !== 11) {
            if (!lineup.includes("a63")) continue;
            lineup[lineup.indexOf("a63")] = "long";
          }
          yield { format, map, seed, cfg, wave, offset, lineup };
        }
      }
    }
  }
}

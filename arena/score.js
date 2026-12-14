import { rank, standard } from "./game.js";

// Simultaneous pairwise Elo updates. Split first place and average tied ranks.
export function summarize(names, games, formats = [standard]) {
  const stats = names.map((name) => ({
    name,
    elo: 1500,
    wins: 0,
    played: 0,
    place: 0,
    steps: 0,
    peak: 0,
    kills: 0,
  }));
  for (const { result, format = 0 } of games) {
    const { W, H } = formats[format];
    const first = result.filter((p) => !rank(p, result[0])).length;
    const delta = stats.map(() => 0);
    for (const p of result) {
      const s = stats[p.index];
      if (!rank(p, result[0])) s.wins += 1 / first;
      s.played++;
      s.place++;
      s.steps += p.steps;
      s.peak += (100 * p.peak) / (W * H);
      s.kills += p.kills;
      for (const q of result)
        if (p !== q) {
          const actual = (1 - Math.sign(rank(p, q))) / 2;
          const expected = 1 / (1 + 10 ** ((stats[q.index].elo - s.elo) / 400));
          delta[p.index] += (24 * (actual - expected)) / (result.length - 1);
          s.place += 1 - actual;
        }
    }
    stats.forEach((s, i) => (s.elo += delta[i]));
  }
  for (const s of stats) {
    s.rate = (100 * s.wins) / s.played;
    for (const k of ["place", "steps", "peak", "kills"]) s[k] /= s.played;
  }
  return stats.sort((a, b) => b.wins - a.wins || a.place - b.place);
}

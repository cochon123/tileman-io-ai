import { random, rank } from "./game.js";
import { authors, ids, formats, specialties } from "./schedule.js";

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const table = (n) => Array.from({ length: n }, () => Array(5).fill(0));
const make = () =>
  Object.fromEntries(
    [...formats, ...specialties, "final", "previous"].map((f) => [
      f,
      table(formats.includes(f) ? 16 : specialties.includes(f) ? 8 : 12),
    ]),
  );
const longName = "GPT-6.3 Astra · 4 h";
export function aggregate(matches, manifest) {
  const scores = {},
    pairs = {};
  for (const id of [...ids, "long"]) {
    scores[id] = make();
    pairs[id] = make();
  }
  for (const { format, map, wave, result, playable, cfg } of matches) {
    const tied = result.filter((p) => rank(p, result[0]) === 0).length;
    for (const p of result) {
      if (
        format !== "previous" &&
        p.id !== "long" &&
        manifest.entries[p.id + wave].missing
      )
        continue;
      const value =
        format === "expansion"
          ? p.peak / playable
          : format === "survival"
            ? p.steps / cfg.LIMIT
            : format === "combat"
              ? p.kills
              : rank(p, result[0]) === 0
                ? 1 / tied
                : 0;
      const pair =
        result.reduce(
          (s, q) => s + (p === q ? 0 : (1 - Math.sign(rank(p, q))) / 2),
          0,
        ) /
        (result.length - 1);
      scores[p.id][format][map][wave - 1] += value / result.length;
      pairs[p.id][format][map][wave - 1] += pair / result.length;
    }
  }
  return { scores, pairs };
}
const perWave = (rows) =>
  Array.from({ length: 5 }, (_, i) => mean(rows.map((row) => row[i])));
const interval = (a) => {
  a.sort((x, y) => x - y);
  return [a[Math.floor(0.025 * a.length)], a[Math.floor(0.975 * a.length)]];
};
function sample(n, rng) {
  return Array.from({ length: n }, () => Math.floor(n * rng()));
}
// waveSet: which waves count. A model is averaged only over waves in waveSet where it
// actually submitted, so slots lost to provider outages are not counted as zero.
export function analyze(
  standard,
  challenge,
  manifest,
  draws = 5000,
  waveSet = [0, 1, 2, 3, 4],
) {
  const present = (id) => {
    const w = waveSet.filter(
      (i) => id === "long" || !manifest.entries[id + (i + 1)]?.missing,
    );
    return w.length ? w : waveSet;
  };
  const over = (values, id) => mean(present(id).map((i) => values[i]));
  const first = aggregate(standard, manifest);
  const second = aggregate(challenge, manifest);
  const pool = [...ids, "long"];
  const byFormat = Object.fromEntries(
    [...formats, "overall"].map((f) => [f, {}]),
  );
  for (const id of pool) {
    const { scores, pairs } = id === "long" ? second : first;
    for (const f of [...formats, "overall"]) {
      const groups = f === "overall" ? formats : [f];
      const waves = perWave(groups.flatMap((g) => scores[id][g]));
      const pair = over(perWave(groups.flatMap((g) => pairs[id][g])), id);
      byFormat[f][id] = {
        id,
        name: authors[id] ?? longName,
        rate: over(waves, id),
        attempts: present(id).length,
        used: present(id).map((i) => i + 1),
        waves,
        pair,
        boot: [],
      };
    }
  }
  const rng = random(0x61039),
    diff = [];
  for (let b = 0; b < draws; b++) {
    const drawn = sample(waveSet.length, rng).map((i) => waveSet[i]);
    const total = Object.fromEntries(pool.map((id) => [id, 0]));
    for (const f of formats) {
      const maps = sample(16, rng);
      for (const id of pool) {
        const rows = (id === "long" ? second : first).scores[id][f];
        const ok = present(id);
        let waves = drawn.filter((j) => ok.includes(j));
        if (!waves.length) waves = ok;
        let s = 0;
        for (const i of maps) for (const j of waves) s += rows[i][j];
        s /= maps.length * waves.length;
        byFormat[f][id].boot.push(s);
        total[id] += s / formats.length;
      }
    }
    for (const id of pool) byFormat.overall[id].boot.push(total[id]);
    diff.push(total.long - total.a63);
  }
  const scores = {},
    challengeScores = {},
    pairedDifferences = {};
  for (const [format, rows] of Object.entries(byFormat)) {
    for (const r of Object.values(rows)) {
      r.ci = interval(r.boot.slice());
      if (format === "overall" && r.id !== "long") {
        pairedDifferences[r.id] = {};
        for (const other of ids)
          if (other !== r.id) {
            pairedDifferences[r.id][other] = {
              delta: r.rate - rows[other].rate,
              ci: interval(r.boot.map((x, b) => x - rows[other].boot[b])),
            };
          }
      }
    }
    for (const r of Object.values(rows)) delete r.boot;
    scores[format] = ids
      .map((id) => rows[id])
      .sort((a, b) => b.rate - a.rate || b.pair - a.pair);
    challengeScores[format] = rows.long;
  }
  const paired = [byFormat.overall.a63, byFormat.overall.long],
    delta = paired[1].rate - paired[0].rate;
  const limits = interval(diff);
  const points = (x) => (100 * x).toFixed(1);
  const special = scores.overall.map(({ id, name }) => ({
    id,
    name,
    ...Object.fromEntries(
      specialties.map((f) => [f, over(perWave(first.scores[id][f]), id)]),
    ),
  }));
  const finals = pool
    .map((id) => ({
      id,
      name: authors[id] ?? longName,
      final: over(perWave(second.scores[id].final), id),
      previous: mean(second.scores[id].previous.map((row) => row[0])),
    }))
    .sort((a, b) => b.final - a.final);
  const missing = Object.entries(manifest.entries)
    .filter(([, v]) => v.missing)
    .map(([k]) => k);
  return {
    waves: waveSet.map((i) => i + 1),
    intro:
      50 -
      missing.length +
      " of 50 standard entries submitted. " +
      standard.length +
      " standard and specialty matches. " +
      challenge.length +
      " challenger matches. Every format has equal weight in the primary score.",
    scores,
    challengeScores,
    paired,
    pairedDifferences,
    delta,
    interval: limits,
    draws,
    difference:
      "The four-hour entry changed the equal-weight win rate by " +
      points(delta) +
      " percentage points (95% paired interval " +
      points(limits[0]) +
      " to " +
      points(limits[1]) +
      "). Each replay swapped only the Astra entry. The long policy is a single trained submission, so this interval does not capture variability across long training runs.",
    special,
    finals,
    missing,
    limits:
      (missing.length
        ? "Missing entries are excluded from their model's average; their seats were filled by unranked practice bots: " +
          missing.join(", ") +
          ". "
        : "") +
      "The server enforced the submission deadline. CPU and RAM limits were requested. Inference speed varied by provider. Results apply to these programs, games and opponents.",
  };
}

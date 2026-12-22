import { existsSync, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { analyze, analyzeLate, analyzeField } from "./stats.js";
import {
  schedule,
  lateEntries,
  stageKey,
  digest,
  commitment,
} from "./schedule.js";
import { rank } from "./game.js";
import { loadBots, simulate } from "./runner.js";
const file = (n) => new URL(n + ".json", import.meta.url);
const read = (n) => JSON.parse(readFileSync(file(n)));
const manifest = read("manifest");
assert.equal(digest(manifest.key), commitment);
const std = read("standard"),
  challenge = read("challenge"),
  late = existsSync(file("late")) ? read("late") : null,
  field = existsSync(file("field")) ? read("field") : null;
for (const [stage, records] of [
  ["standard", std],
  ["challenge", challenge],
  ...(late ? [["late", late]] : []),
  ...(field ? [["field", field]] : []),
]) {
  const bots = await loadBots(manifest, stage);
  let i = 0;
  for (const job of schedule(stageKey(manifest.key, stage), stage)) {
    const { playable, result, ...actual } = records[i];
    assert.deepEqual(actual, job);
    assert.equal(result.length, job.lineup.length);
    assert.deepEqual(new Set(result.map((p) => p.id)), new Set(job.lineup));
    assert.ok(
      result.every(
        (p, j) =>
          p.peak >= 25 &&
          p.peak <= playable &&
          p.steps <= job.cfg.LIMIT &&
          (!j || rank(result[j - 1], p) <= 0),
      ),
    );
    if (i % 193 === 0 || i === records.length - 1)
      assert.deepEqual(simulate(job, bots), records[i]);
    i++;
  }
  assert.equal(i, records.length);
}
// Ranked on waves 1-2, the only waves where every model could take part. Codex and
// OpenCode usage limits blocked the GPT and DeepSeek wave 3-5 slots, so Claude's wave 3-5
// entries met fields with practice bots in those seats and are not comparable.
const summary = analyze(std, challenge, manifest, 5000, [0, 1]);
summary.deviations = [
  "Ranked on waves 1-2 only. Codex usage limits stopped every GPT wave 3-5 slot, and the OpenCode free limit stopped DeepSeek waves 3-5, before their clocks started. Antigravity quota stopped Gemini waves 2-5. Claude submitted all five waves; its wave 3-5 entries played fields with practice bots in the GPT seats, so they are excluded from the ranking.",
  "The four-hour GPT-6.3 Astra challenger was stopped twice by the Codex usage limit. It got about 38 active minutes in total (16:50-17:10Z and 22:00-22:19Z) out of 240 and made 7 receipts. The user chose to score it as is. Its window was extended once to restore lost time, then closed at 00:11Z.",
  "The clock server crashed for about 20 minutes (18:45-19:05Z). With the user's approval, sonnet2's final local file, saved before its deadline, was accepted as an exception.",
  "Waves 2-5 launched later than planned because of orchestrator rate limits. haiku2 needed one confirmation message before it would start. Some entrants self-reported brief CPU-thread or latency overruns of guidance limits.",
];
if (late) {
  summary.late = lateEntries.map((entry) => analyzeLate(std, late, manifest, entry));
  for (const l of summary.late) console.log(l.name, l.entry.overall, l.delta);
}
if (field) {
  summary.field = analyzeField(field, manifest);
  console.table(summary.field.rows.map(({ name, rate, ci }) => ({ name, rate, ci })));
}
console.table(
  summary.scores.overall.map(({ name, rate, ci }) => ({ name, rate, ci })),
);
console.table(summary.finals);
console.log(summary.difference);
writeFileSync(file("summary"), JSON.stringify(summary, null, 2) + "\n");

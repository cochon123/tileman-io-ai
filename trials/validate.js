import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { loadBots } from "./runner.js";
import { play } from "./game.js";
import { spar, veteran } from "./practice.js";
import { lateSlots } from "./schedule.js";
const manifest = JSON.parse(
  readFileSync(new URL("manifest.json", import.meta.url)),
);
const stage = process.argv[2];
if (!["standard", "challenge", "late"].includes(stage))
  throw Error("Choose standard, challenge or late");
const library = await loadBots(manifest, stage);
const diagnose = [];
for (const [slot, policy] of library) {
  if (
    (stage === "challenge" && slot !== "long") ||
    (stage === "late" && !lateSlots.includes(slot)) ||
    manifest.entries[slot]?.missing
  )
    continue;
  const start = performance.now();
  try {
    let progress = 0,
      decisions = 0;
    for (const [count, W, H, LIMIT, layout] of [
      [3, 51, 40, 320, "open"],
      [7, 67, 49, 380, "notches"],
      [10, 78, 50, 400, "lanes"],
      [16, 104, 71, 450, "islands"],
    ]) {
      const field = Array.from({ length: count - 1 }, (_, i) =>
        i % 4 === 0 ? veteran : spar(5 + (i % 3), i % 2 === 0),
      );
      field.push(policy);
      const cfg = { W, H, LIMIT, layout };
      const result = play(field, 74291 + count, cfg);
      const p = result.find((r) => r.id === count);
      if (p.peak > 25) progress++;
      decisions += p.steps;
      assert.deepEqual(
        play(field, 74291 + count, cfg),
        result,
        "non-reproducible replay",
      );
    }
    console.log(
      slot,
      "expanded in",
      progress,
      "of 4 high-seat checks, decisions",
      decisions,
      "total test ms",
      Math.round(performance.now() - start),
    );
    if (progress !== 4) diagnose.push(slot);
  } catch (error) {
    console.error(slot, error);
    process.exitCode = 1;
  }
}
if (diagnose.length)
  console.log(
    "Inspect nonexpansion before scoring. Poor strategy is not a disqualification.",
    diagnose,
  );

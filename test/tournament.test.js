import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roster, seats, formats } from "../arena/roster.js";
import { play } from "../arena/game.js";
import { spar } from "../arena/practice.js";
import { summarize } from "../arena/score.js";

const { stats, games } = JSON.parse(
  readFileSync(new URL("../arena/results.json", import.meta.url), "utf8"),
);

test("each entrant plays every seat on every map and scores reproduce", () => {
  const n = roster.length;
  assert.ok(games.length);
  assert.equal(games.length % (n * formats.length), 0);
  for (let i = 0; i < games.length; i += n) {
    const { seed, format } = games[i];
    const lineups = games.slice(i, i + n).map((g) => {
      assert.equal(seed, g.seed);
      assert.equal(format, g.format);
      const field = seats(g.offset, seed, format);
      assert.deepEqual(
        new Set(g.result.map((p) => roster[p.index])),
        new Set(field),
      );
      return field;
    });
    for (let j = 0; j < formats[format].count; j++)
      assert.equal(new Set(lineups.map((row) => row[j])).size, n);
  }
  assert.deepEqual(
    summarize(
      roster.map((r) => r.name),
      games,
      formats,
    ),
    stats,
  );
});

test("first and last matches of each format replay exactly", () => {
  formats.forEach((config, format) => {
    const batch = games.filter((g) => g.format === format);
    for (const { seed, offset, result } of [batch[0], batch.at(-1)]) {
      const lineup = seats(offset, seed, format);
      const replay = play(
        lineup.map((r) => r.bot),
        seed,
        config,
      );
      assert.deepEqual(
        replay.map(({ id, alive, steps, area, peak, kills }) => ({
          index: roster.indexOf(lineup[id - 1]),
          alive,
          steps,
          area,
          peak,
          kills,
        })),
        result,
      );
    }
  });
});

test("every bot can expand from the highest ID on unfamiliar boards", () => {
  for (const { name, bot } of roster)
    for (const [count, W, H] of [
      [3, 49, 37],
      [16, 103, 71],
    ]) {
      const trials = [409, 820, 601].map((seed) =>
        play([...Array(count - 1).fill(spar(6, false)), bot], seed, {
          W,
          H,
          LIMIT: 320,
        }).find((p) => p.id === count),
      );
      assert.ok(
        trials.some((p) => p.peak > 25),
        name + " failed at ID " + count,
      );
    }
});

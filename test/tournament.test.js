import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roster, seats } from "../arena/roster.js";
import { play } from "../arena/game.js";
import { summarize } from "../arena/score.js";

const { stats, games } = JSON.parse(
  readFileSync(new URL("../arena/results.json", import.meta.url), "utf8"),
);

test("tournament rotates every entry through every seat per seed", () => {
  const n = roster.length;
  assert.equal(games.length % n, 0);
  assert.ok(games.length);
  for (let i = 0; i < games.length; i += n) {
    const lineups = games.slice(i, i + n).map(({ seed, offset }) => {
      assert.equal(seed, games[i].seed);
      return seats(offset, seed);
    });
    for (let j = 0; j < n; j++)
      assert.equal(new Set(lineups.map((row) => row[j])).size, n);
  }
  assert.deepEqual(
    summarize(
      roster.map((r) => r.name),
      games,
    ),
    stats,
  );
});

test("published matches replay with the submitted bots", () => {
  for (const { seed, offset, result } of [games[0], games.at(-1)]) {
    const field = seats(offset, seed);
    const replay = play(
      field.map((r) => r.bot),
      seed,
    );
    assert.deepEqual(
      replay.map(({ id, alive, steps, area, peak, kills }) => ({
        index: roster.indexOf(field[id - 1]),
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

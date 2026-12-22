import test from "node:test";
import assert from "node:assert/strict";
import {
  schedule,
  formats,
  ids,
  lateEntries,
  fieldIds,
} from "./schedule.js";
import { Game, play } from "./game.js";
import { veteran, spar } from "./practice.js";
import { analyze } from "./stats.js";
import { simulate } from "./runner.js";
const standard = Array.from(schedule("fixture", "standard"));
const challenge = Array.from(schedule("fixture", "challenge"));
test("rotations span every seat, with no blank or duplicate slots", () => {
  assert.equal(standard.length, 3600);
  assert.equal(challenge.length, 2472);
  for (const set of [
    standard,
    challenge.filter((g) => !formats.includes(g.format)),
  ]) {
    for (let i = 0; i < set.length;) {
      const n = set[i].lineup.length === 11 ? 11 : 10;
      const block = set.slice(i, i + n);
      for (let j = 0; j < set[i].lineup.length; j++) {
        assert.equal(new Set(block.map((g) => g.lineup[j])).size, n);
      }
      i += n;
    }
  }
  const original = standard.filter(
    (g) => formats.includes(g.format) && g.lineup.includes("a63"),
  );
  assert.equal(original.length, 1680);
  original.forEach((g, i) =>
    assert.deepEqual(challenge[i], {
      ...g,
      lineup: g.lineup.map((id) => (id === "a63" ? "long" : id)),
    }),
  );
});
test("walls never overlap spawns and obstacle hits eliminate players", () => {
  const straight =
    () =>
    ({ me }) =>
      me.dir;
  for (const g of standard.filter((g) => g.offset === 0 && g.wave === 1)) {
    const game = new Game(
      g.lineup.map(() => straight),
      g.seed,
      g.cfg,
    );
    assert.ok(!game.owner.some((x, i) => x && game.walls[i]));
    assert.equal(game.owner.filter(Boolean).length, g.lineup.length * 25);
    if (g.cfg.layout === "open") continue;
    const i = game.walls.findIndex((v, j) => v && j % g.cfg.W > 0);
    assert.ok(i > 0);
    Object.assign(game.players[0], {
      x: (i % g.cfg.W) - 1,
      y: Math.floor(i / g.cfg.W),
      dir: 1,
    });
    game.step();
    assert.equal(game.players[0].alive, false);
  }
});
test("no shared wall buffers and repeated matches are identical", () => {
  const evil = (_, cfg) => {
    cfg.walls.fill(1);
    return ({ me }) => me.dir;
  };
  const game = new Game([evil, evil], 10);
  assert.ok(!game.walls.some(Boolean));
  const cfg = { W: 49, H: 38, LIMIT: 310, layout: "lanes" };
  const field = [veteran, spar(5, true), spar(9, false)];
  assert.deepEqual(play(field, 4, cfg), play(field, 4, cfg));
  const g = standard[0],
    bots = new Map(ids.map((id) => [id + 1, veteran]));
  assert.equal(simulate(g, bots).result.length, 4);
});
test("equal-weight score, paired bootstrap, tie splitting and missing-wave exclusion", () => {
  const stub = (g) => ({
    ...g,
    playable: 100,
    result: g.lineup.map((id) => ({
      id,
      steps: 100,
      area: 25,
      peak: 25,
      kills: 0,
      alive: true,
    })),
  });
  const std = standard.map(stub),
    other = challenge.map(stub);
  const manifest = {
    entries: Object.fromEntries(
      ids.flatMap((id) => [1, 2, 3, 4, 5].map((w) => [id + w, {}])),
    ),
  };
  const report = analyze(std, other, manifest, 100);
  assert.ok(
    Math.abs(report.scores.overall[0].rate - (1 / 4 + 1 / 7 + 1 / 10) / 3) <
      1e-9,
  );
  assert.equal(report.delta, 0);
  assert.deepEqual(report.interval, [0, 0]);
  assert.equal(report.special[0].expansion, 0.25);
  assert.ok(Math.abs(report.finals[0].previous - 1 / 11) < 1e-9);
  manifest.entries.a631 = { missing: "deadline" };
  const missing = analyze(std, other, manifest, 100);
  // A missing attempt still shows as zero in the raw per-wave row, but it is left out
  // of the model's average rather than counted as a zero (provider outages, not skill).
  assert.equal(missing.paired[0].waves[0], 0);
  assert.equal(missing.paired[0].attempts, 4);
  assert.ok(Math.abs(missing.delta) < 1e-9);
  const early = analyze(std, other, manifest, 100, [0, 1]);
  assert.deepEqual(early.waves, [1, 2]);
  assert.equal(early.paired[0].attempts, 1);
  assert.equal(early.paired[1].attempts, 2);
});

test("each late entry replays exactly the ranked games that held its seat", () => {
  const all = Array.from(schedule("fixture", "late"));
  let start = 0;
  for (const late of lateEntries) {
    const held = standard.filter(
      (g) => g.wave <= late.waves && g.lineup.includes(late.seat),
    );
    const lateGames = all.slice(start, (start += held.length));
    assert.equal(lateGames.length, held.length);
    lateGames.forEach((g, i) => {
      assert.ok(!g.lineup.includes(late.seat));
      assert.deepEqual(
        g.lineup.map((id) => (id === late.id ? late.seat : id)),
        held[i].lineup,
      );
      const { lineup, ...rest } = g;
      const { lineup: _, ...same } = held[i];
      assert.deepEqual(rest, same);
    });
    assert.ok(!ids.includes(late.id));
  }
  assert.equal(start, all.length);
});

test("combined field gives every model the same seats and game count", () => {
  const field = Array.from(schedule("fixture/field", "field"));
  assert.equal(field.length, formats.length * 16 * 2 * fieldIds.length);
  const seen = Object.fromEntries(fieldIds.map((id) => [id, 0]));
  for (const g of field) {
    assert.equal(new Set(g.lineup).size, g.lineup.length);
    for (const id of g.lineup) seen[id]++;
  }
  assert.equal(new Set(Object.values(seen)).size, 1);
  for (let i = 0; i < field.length; i += fieldIds.length) {
    const block = field.slice(i, i + fieldIds.length);
    for (let j = 0; j < block[0].lineup.length; j++)
      assert.equal(new Set(block.map((g) => g.lineup[j])).size, fieldIds.length);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, play, rank, standard } from "../arena/game.js";
import { spar } from "../arena/practice.js";
import { summarize } from "../arena/score.js";

const { W, H } = standard;
const straight =
  () =>
  ({ me }) =>
    me.dir;

test("expanded rosters start with distinct, complete territories", () => {
  for (let count = 3; count <= 16; count++) {
    for (let seed = 0; seed < 20; seed++) {
      const W = seed % 2 ? 48 : 108,
        H = seed % 4 < 2 ? 36 : 80;
      const game = new Game(Array(count).fill(straight), seed, {
        W,
        H,
        LIMIT: 300,
      });
      for (const { id, x, y } of game.players) {
        assert.ok(x >= 2 && x < W - 2 && y >= 2 && y < H - 2);
        assert.equal(game.owner[y * W + x], id);
        assert.equal(game.owner.filter((cell) => cell === id).length, 25);
      }
    }
  }
  assert.throws(() => new Game(Array(17).fill(straight), 1), RangeError);
});

test("shared world with private observations and simultaneous head collisions", () => {
  const game = new Game(
    [
      () => (obs) => {
        obs.players[1].x = 0;
        obs.trail.fill(2);
        return 1;
      },
      () => (obs) => {
        assert.equal(obs.me.x, 12);
        assert.ok(!obs.trail.some(Boolean));
        return 3;
      },
    ],
    1,
  );
  Object.assign(game.players[0], { x: 10, y: 12, dir: 1 });
  Object.assign(game.players[1], { x: 12, y: 12, dir: 3 });
  game.step();
  assert.ok(game.done);
  assert.ok(!game.owner.some(Boolean));
  assert.equal(rank(...game.players), 0);
});

test("mutual trail cuts count on the same tick and clear both trails", () => {
  const game = new Game([straight, straight], 17);
  for (const p of game.players) {
    p.dir = 1;
    game.trail[p.y * W + p.x + 1] = 3 - p.id;
  }
  game.step();
  assert.ok(!game.trail.some(Boolean));
  assert.deepEqual(
    game.players.map((p) => [p.alive, p.kills]),
    [
      [false, 1],
      [false, 1],
    ],
  );
});

test("closing a loop claims the interior and the trail", () => {
  const game = new Game([straight, straight], 10);
  const p = game.players[0];
  const i = p.y * W + p.x;
  p.dir = 3;
  p.x += 3;
  p.out = 7;
  for (const d of [3, 4, 5, 5 + W, 5 + 2 * W, 4 + 2 * W, 3 + 2 * W])
    game.trail[i + d] = 1;
  game.step();
  assert.equal(p.area, 34);
  assert.equal(game.owner[i + 4 + W], 1);
  assert.equal(p.out, 0);
});

test("replaying seeded opponents gives identical final records", () => {
  const field = Array.from({ length: 6 }, (_, i) => spar(i + 3, true));
  assert.deepEqual(play(field, 555), play(field, 555));
});

test("ties split wins and placement, Elo conserves points", () => {
  const result = [10, 10, 3].map((steps, index) => ({
    index,
    steps,
    alive: false,
    area: 0,
    peak: 25,
    kills: 0,
  }));
  const stats = summarize(["a", "b", "c"], [{ result }]);
  assert.deepEqual(
    stats.map((s) => s.wins),
    [0.5, 0.5, 0],
  );
  assert.deepEqual(
    stats.map((s) => s.place),
    [1.5, 1.5, 3],
  );
  assert.equal(
    stats.reduce((n, s) => n + s.elo, 0),
    4500,
  );
});

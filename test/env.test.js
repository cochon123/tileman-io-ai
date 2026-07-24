import test from "node:test";
import assert from "node:assert/strict";
import { OWNED, TRAIL, TilemanEnv } from "../src/env.js";
import { RectangleBot } from "../src/bot.js";

test("reset creates a centered owned spawn", () => {
  const env = new TilemanEnv({ cols: 20, rows: 20, spawnSize: 3 });
  assert.equal(env.area, 9);
  assert.equal(env.cell(10, 10), OWNED);
  assert.equal(env.getObservation().grid.length, 400);
});

test("moving outside creates a trail", () => {
  const env = new TilemanEnv({ cols: 20, rows: 20, spawnSize: 3 });
  env.step("right");
  env.step("right");
  assert.equal(env.cell(12, 10), TRAIL);
  assert.equal(env.trail.length, 1);
});

test("a closed route captures its enclosed tiles", () => {
  const env = new TilemanEnv({ cols: 20, rows: 20, spawnSize: 3 });
  const initialArea = env.area;
  const route = ["right", "right", "right", "down", "down", "left", "left", "left", "up", "up"];
  let result;
  for (const action of route) result = env.step(action);
  assert.equal(result.terminated, false);
  assert.equal(env.trail.length, 0);
  assert.equal(env.captures, 1);
  assert.ok(env.area > initialArea);
});

test("crossing an exposed trail terminates the episode", () => {
  const env = new TilemanEnv({ cols: 20, rows: 20, spawnSize: 3 });
  for (const action of ["right", "right", "right", "down", "left", "up"]) env.step(action);
  assert.equal(env.terminated, true);
  assert.match(env.deathReason, /trail/i);
});

test("leaving the board terminates the episode", () => {
  const env = new TilemanEnv({ cols: 8, rows: 8, spawnSize: 3 });
  let result;
  for (let i = 0; i < 10 && !env.terminated; i += 1) result = env.step("right");
  assert.equal(result.terminated, true);
  assert.match(result.info.reason, /boundary/i);
});

test("the baseline bot completes multiple captures", () => {
  const env = new TilemanEnv();
  const bot = new RectangleBot();
  for (let step = 0; step < 250 && !env.terminated; step += 1) env.step(bot.act(env));
  assert.equal(env.terminated, false);
  assert.ok(env.captures >= 2);
  assert.ok(env.area > 100);
});

import { DIRECTIONS, EMPTY, OWNED, TRAIL } from "./env.js";

const names = ["up", "right", "down", "left"];

export class RectangleBot {
  constructor() { this.plan = []; }
  reset() { this.plan = []; }

  act(env) {
    if (this.plan.length === 0) this.plan = this.makePlan(env);
    return this.plan.shift() || env.player.direction;
  }

  makePlan(env) {
    const start = { x: env.player.x, y: env.player.y };
    const candidates = [];
    for (const outward of names) {
      if (outward === DIRECTIONS[env.player.direction].opposite) continue;
      for (const side of [names[(names.indexOf(outward) + 1) % 4], names[(names.indexOf(outward) + 3) % 4]]) {
        for (const width of [5, 7, 9, 3]) {
          for (const height of [5, 7, 3]) {
            const plan = this.rectangleFrom(env, start, outward, side, width, height);
            if (plan) candidates.push(plan);
          }
        }
      }
    }
    candidates.sort((a, b) => b.length - a.length);
    return candidates[0] || [names[(names.indexOf(env.player.direction) + 1) % 4]];
  }

  rectangleFrom(env, start, outward, side, width, height) {
    const out = DIRECTIONS[outward];
    let distanceToEmpty = 0;
    let x = start.x;
    let y = start.y;
    while (distanceToEmpty < 12) {
      x += out.x; y += out.y; distanceToEmpty += 1;
      if (!env.inside(x, y)) return null;
      if (env.cell(x, y) === EMPTY) break;
    }
    if (env.cell(x, y) !== EMPTY) return null;

    const reverseOut = DIRECTIONS[outward].opposite;
    const reverseSide = DIRECTIONS[side].opposite;
    const segments = [
      [outward, distanceToEmpty + width], [side, height],
      [reverseOut, distanceToEmpty + width], [reverseSide, height],
    ];
    const plan = segments.flatMap(([direction, count]) => Array(count).fill(direction));

    x = start.x; y = start.y;
    let hasExited = false;
    const plannedTrail = new Set();
    for (let i = 0; i < plan.length; i += 1) {
      const vector = DIRECTIONS[plan[i]];
      x += vector.x; y += vector.y;
      if (!env.inside(x, y) || env.cell(x, y) === TRAIL) return null;
      const value = env.cell(x, y);
      if (value === EMPTY) {
        const index = env.index(x, y);
        if (plannedTrail.has(index)) return null;
        plannedTrail.add(index);
        hasExited = true;
      }
      if (hasExited && value === OWNED) return plan.slice(0, i + 1);
    }
    return null;
  }
}

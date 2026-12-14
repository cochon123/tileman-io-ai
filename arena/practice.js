import { play } from "./game.js";
export const spar =
  (size, hunt) =>
  (rng, { W, H }) => {
    let turns = 0;
    return ({ me: p, players, trail, tick }) => {
      const { x, y, dir: d } = p;
      if (tick % (size + 1) === size) turns++;
      const preferred =
        tick % (size + 1) === size ? (d + (turns % 8 < 4 ? 1 : 3)) % 4 : d;
      const options = [d, (d + 1) % 4, (d + 3) % 4].map((dir) => {
        const a = x + [0, 1, 0, -1][dir],
          b = y + [-1, 0, 1, 0][dir],
          hit = trail[b * W + a];
        let score = rng() + (dir === preferred ? 2 : 0);
        if (hunt)
          for (const q of players)
            if (q.alive && q.id !== p.id && q.out)
              score += 40 / (1 + Math.abs(q.x - a) + Math.abs(q.y - b));
        if (hit) score += 100;
        if (a < 0 || b < 0 || a >= W || b >= H || hit === p.id) score = -1000;
        return { dir, score };
      });
      return options.sort((a, b) => b.score - a.score)[0].dir;
    };
  };
export function practice(bot, n = 30) {
  let wins = 0,
    peak = 0,
    steps = 0;
  for (let i = 0; i < n; i++) {
    const [count, W, H, LIMIT] = [
      [4, 48, 36, 350],
      [8, 72, 48, 600],
      [12, 90, 60, 750],
      [16, 100, 72, 900],
      [7, 64, 56, 500],
    ][i % 5];
    const seat = count - 1 - (Math.floor(i / 5) % count);
    const field = Array.from({ length: count }, (_, j) =>
      j === seat ? bot : spar(4 + (j % 6), j % 3 !== 0),
    );
    const result = play(field, 1 + i, { W, H, LIMIT }),
      p = result.find((q) => q.id === seat + 1);
    wins += result[0] === p;
    peak += p.peak / (W * H);
    steps += p.steps / LIMIT;
  }
  return { wins, n, peak: peak / n, survival: steps / n };
}

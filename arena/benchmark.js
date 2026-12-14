import {
  Worker,
  isMainThread,
  workerData,
  parentPort,
} from "node:worker_threads";
import { writeFileSync } from "node:fs";
import { Game, rank, random } from "./game.js";
import { seats, roster, formats } from "./roster.js";
import { summarize } from "./score.js";

if (!isMainThread) {
  const matches = [];
  for (const { seed, format } of workerData) {
    for (let offset = 0; offset < roster.length; offset++) {
      const lineup = seats(offset, seed, format);
      const game = new Game(
        lineup.map((r) => r.bot),
        seed,
        formats[format],
      );
      const events = {};
      let leader = 0;
      while (!game.done) {
        const before = game.players.map((p) => [p.area, p.kills]);
        game.step();
        const tick = game.tick;
        let high = 0,
          first = 0;
        for (const { id, area, kills } of game.players) {
          const [land, previous] = before[id - 1];
          const gain = area - land;
          if (gain > (events.gain?.gain ?? 0)) events.gain = { id, tick, gain };
          if (kills > previous) events.cut = { id, tick };
          if (area > high) {
            high = area;
            first = id;
          } else if (area === high) first = 0;
        }
        if (first && leader && leader !== first)
          events.pass = { id: first, tick, from: leader };
        if (first) leader = first;
      }
      const result = game.players
        .slice()
        .sort(rank)
        .map(({ id, alive, steps, area, peak, kills }) => ({
          index: roster.indexOf(lineup[id - 1]),
          alive,
          steps,
          area,
          peak,
          kills,
        }));
      matches.push({ seed, offset, format, result, events });
    }
  }
  parentPort.postMessage(matches);
} else {
  const count = Number(process.argv[2] ?? 40);
  if (!Number.isSafeInteger(count) || count < 1)
    throw Error("Expected positive map count");
  const rng = random(0xafd2947);
  const seeds = Array.from({ length: count }, () =>
    formats.map((_, format) => ({
      seed: Math.floor(rng() * 4294967296),
      format,
    })),
  ).flat();
  const size = Math.ceil(seeds.length / 8);
  const batches = [];
  for (let i = 0; i < seeds.length; i += size) {
    batches.push(
      new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), {
          workerData: seeds.slice(i, i + size),
        });
        worker.once("message", resolve);
        worker.once("error", reject);
      }),
    );
  }
  const games = (await Promise.all(batches)).flat();
  const stats = summarize(
    roster.map((r) => r.name),
    games,
    formats,
  );
  console.table(stats);
  writeFileSync(
    new URL("results.json", import.meta.url),
    JSON.stringify({ stats, games }) + "\n",
  );
}

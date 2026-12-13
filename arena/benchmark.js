import {
  Worker,
  isMainThread,
  workerData,
  parentPort,
} from "node:worker_threads";
import { writeFileSync } from "node:fs";
import { play, random } from "./game.js";
import { seats, roster } from "./roster.js";
import { summarize } from "./score.js";

if (!isMainThread) {
  const matches = [];
  for (const seed of workerData) {
    for (let offset = 0; offset < roster.length; offset++) {
      const lineup = seats(offset, seed);
      const result = play(
        lineup.map((r) => r.bot),
        seed,
      ).map(({ id, alive, steps, area, peak, kills }) => ({
        index: roster.indexOf(lineup[id - 1]),
        alive,
        steps,
        area,
        peak,
        kills,
      }));
      matches.push({ seed, offset, result });
    }
  }
  parentPort.postMessage(matches);
} else {
  const count = Number(process.argv[2] ?? 240);
  if (!Number.isSafeInteger(count) || count < 1)
    throw Error("Expected positive map count");
  const rng = random(837149101);
  const seeds = Array.from({ length: count }, () =>
    Math.floor(rng() * 4294967296),
  );
  const size = Math.ceil(count / 6);
  const batches = [];
  for (let i = 0; i < count; i += size) {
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
  );
  console.table(stats);
  writeFileSync(
    new URL("results.json", import.meta.url),
    JSON.stringify({ stats, games }) + "\n",
  );
}

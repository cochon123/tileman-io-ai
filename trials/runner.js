import {
  Worker,
  workerData,
  isMainThread,
  parentPort,
} from "node:worker_threads";
import { readFileSync, writeFileSync } from "node:fs";
import { Game, rank } from "./game.js";
import { veteran } from "./practice.js";
import {
  schedule,
  ids,
  lateSlots,
  stageKey,
  commitment,
  digest,
} from "./schedule.js";

const local = (path) => new URL(path, import.meta.url);
const legacy = {
  a63: "astra",
  a62: "astra62",
  s62: "sol",
  s61: "sol61",
  terra: "terra",
  opus: "opus",
  sonnet: "sonnet",
  haiku: "haiku",
  flash: "deepseek",
  gemini: "gemini",
};

export function slot(id, g) {
  if (id === "long") return id;
  return g.format === "previous" ? "previous-" + id : id + g.wave;
}

export function simulate(g, bots) {
  const field = g.lineup.map((id) => bots.get(slot(id, g)));
  if (field.some((b) => typeof b !== "function")) throw Error("Missing bot");
  const game = new Game(field, g.seed, g.cfg);
  const playable = game.walls.length - game.walls.reduce((a, b) => a + b, 0);
  while (!game.done) game.step();
  const result = game.players
    .slice()
    .sort(rank)
    .map(({ id, steps, alive, kills, area, peak }) => ({
      id: g.lineup[id - 1],
      steps,
      alive,
      kills,
      area,
      peak,
    }));
  return { ...g, playable, result };
}

export async function loadBots(manifest, stage) {
  const bots = new Map();
  for (const id of ids) {
    for (let wave = 1; wave <= 5; wave++) {
      const name = id + wave;
      const entry = manifest.entries[name];
      if (!entry) throw Error("Not frozen " + name);
      if (entry.missing) {
        bots.set(name, veteran);
        continue;
      }
      bots.set(name, await load(name, entry));
    }
    if (stage === "challenge")
      bots.set(
        "previous-" + id,
        (await import("../arena/bots/" + legacy[id] + ".js")).default,
      );
  }
  if (stage === "challenge")
    bots.set("long", await load("long", manifest.entries.long));
  if (stage === "late" || stage === "field")
    for (const name of lateSlots) {
      const entry = manifest.entries[name];
      if (!entry) throw Error("Not frozen " + name);
      bots.set(name, entry.missing ? veteran : await load(name, entry));
    }
  return bots;
}

async function load(name, entry) {
  const url = local("entries/" + name + ".js");
  if (!entry?.hash || digest(readFileSync(url)) !== entry.hash)
    throw Error("Entry mismatch " + name);
  const factory = (await import(url.href)).default;
  if (typeof factory !== "function") throw Error("No default factory " + name);
  return factory;
}

async function run() {
  const [stage, keyPath] = process.argv.slice(2);
  if (!["standard", "challenge", "late", "field"].includes(stage))
    throw Error("Expected standard, challenge, late or field");
  const manifest = JSON.parse(readFileSync(local("manifest.json")));
  const key = keyPath ? readFileSync(keyPath, "utf8") : manifest.key;
  if (digest(key) !== commitment) throw Error("Wrong schedule key");
  const jobs = Array.from(schedule(stageKey(key, stage), stage));
  const results = Array(jobs.length);
  const n = 8;
  let completed = 0;
  await Promise.all(
    Array.from(
      { length: n },
      (_, i) =>
        new Promise((resolve, reject) => {
          const batch = jobs
            .map((game, j) => ({ game, j }))
            .filter(({ j }) => j % n === i);
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { batch, stage, manifest },
          });
          worker.on("message", ({ j, result }) => {
            results[j] = result;
            if (++completed % 250 === 0)
              console.log(stage, completed, "/", jobs.length);
          });
          worker.once("error", reject);
          worker.once("exit", (code) =>
            code ? reject(Error("Worker failed " + code)) : resolve(),
          );
        }),
    ),
  );
  if (completed !== jobs.length) throw Error("Incomplete results");
  writeFileSync(local(stage + ".json"), JSON.stringify(results) + "\n");
  console.log("Recorded", stage, completed);
}
if (!isMainThread) {
  const { manifest, stage, batch } = workerData;
  const bots = await loadBots(manifest, stage);
  for (const { game, j } of batch) {
    try {
      parentPort.postMessage({ j, result: simulate(game, bots) });
    } catch (err) {
      console.error("Failed job", game);
      throw err;
    }
  }
} else if (process.argv[1]?.endsWith("runner.js")) await run();

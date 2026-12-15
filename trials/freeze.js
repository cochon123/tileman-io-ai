// Freeze accepted bytes outside the competition worktrees. Never execute a submission here.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, basename } from "node:path";
import { ids, late, digest, commitment } from "./schedule.js";
const [base, stage] = process.argv.slice(2);
if (!base || !["standard", "challenge", "late"].includes(stage))
  throw Error("Expected path to batch and standard, challenge or late");
const src = join(base, "receipts");
const dest = new URL("./entries/", import.meta.url);
mkdirSync(dest, { recursive: true });
const manifestFile = new URL("./manifest.json", import.meta.url);
const key = readFileSync(join(base, "key"), "utf8");
if (digest(key) !== commitment) throw Error("Incorrect schedule key");
const manifest = existsSync(manifestFile)
  ? JSON.parse(readFileSync(manifestFile))
  : { commitment, entries: {} };
// Organiser-fault exceptions approved by the user (see RUN.md deviations).
const exceptionsFile = join(base, "exceptions.json");
const exceptions = existsSync(exceptionsFile)
  ? JSON.parse(readFileSync(exceptionsFile))
  : {};
const slots =
  stage === "challenge"
    ? ["long"]
    : stage === "late"
      ? Array.from({ length: late.waves }, (_, i) => late.id + (i + 1))
      : Array.from({ length: 5 }, (_, i) => ids.map((x) => x + (i + 1))).flat();
for (const id of slots) {
  const file = join(src, id + ".json");
  if (!existsSync(file)) {
    manifest.entries[id] = { missing: "No clock registration" };
    console.warn(id, "NO REGISTRATION");
    continue;
  }
  const record = JSON.parse(readFileSync(file));
  const { start, deadline, entries } = record;
  const exception = exceptions[id];
  const allowed =
    (id === "long" ? 240 : 30) + (exception?.extensionMinutes ?? 0);
  if (
    record.id !== id ||
    Date.parse(deadline) - Date.parse(start) !== allowed * 60000
  )
    throw Error("Invalid clock " + id);
  if (Date.now() < Date.parse(deadline))
    throw Error(id + " window still open until " + deadline);
  const last = exception?.acceptedFile
    ? {
        name: exception.acceptedFile,
        hash: exception.hash,
        received: exception.received,
      }
    : entries.at(-1);
  if (!last) {
    console.warn(id, "NO SUBMISSION");
    manifest.entries[id] = {
      start,
      deadline,
      missing: "No accepted checkpoint",
    };
    continue;
  }
  if (
    last.name !== basename(last.name) ||
    !last.name.startsWith(id + "-") ||
    !(last.received >= start && last.received < deadline)
  )
    throw Error("Invalid receipt " + id);
  const bytes = readFileSync(join(src, last.name));
  if (bytes.length > 2097152 || digest(bytes) !== last.hash)
    throw Error("Invalid digest " + id);
  const target = new URL(id + ".js", dest);
  if (existsSync(target) && digest(readFileSync(target)) !== last.hash)
    throw Error("Refusing to overwrite a different frozen entry " + id);
  writeFileSync(target, bytes);
  manifest.entries[id] = {
    start,
    deadline,
    received: last.received,
    hash: last.hash,
    checkpoints: entries.length,
    ...(exception ? { exception } : {}),
  };
  console.log(id, last.received, bytes.length);
}
if (stage === "challenge") {
  if (!manifest.entries.long.hash) throw Error("No trained challenger");
  manifest.key = key;
}
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n");

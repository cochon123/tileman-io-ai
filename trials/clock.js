import { readFileSync } from "node:fs";
const [, , action, id] = process.argv;
const source =
  action === "submit" ? readFileSync("arena/entry.js", "utf8") : "";
const r = await fetch("http://127.0.0.1:4297/" + action + "/" + id, {
  method: "POST",
  body: source,
});
console.log(await r.text());
if (!r.ok) process.exitCode = 1;

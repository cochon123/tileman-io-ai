import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
const root = join(process.cwd(), "receipts");
mkdirSync(root, { recursive: true });
const iso = (t) => new Date(t).toISOString();
const server = createServer(async (req, res) => {
  const fail = (msg, code = 400) => {
    res.writeHead(code);
    res.end(msg);
  };
  const match =
    /^\/(start|time|submit)\/(long|test|(?:a63|a62|s62|s61|terra|opus|haiku|sonnet|gemini|flash)[1-5]|(?:dsk|op56|so56|hel)[12])$/.exec(
      req.url,
    );
  if (
    !match ||
    req.method !== "POST" ||
    req.headers.origin ||
    req.headers.host !== "127.0.0.1:4297"
  )
    return fail("invalid request");
  const [, action, id] = match;
  const file = join(root, id + ".json");
  try {
    let bytes = 0;
    const data = [];
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 2097152) return fail("Too large");
      data.push(chunk);
    }
    const now = Date.now();
    if (action === "start" && !existsSync(file)) {
      const minutes = id === "long" ? 240 : id === "test" ? 0.05 : 30;
      writeFileSync(
        file,
        JSON.stringify({
          id,
          start: iso(now),
          deadline: iso(now + minutes * 60000),
          entries: [],
        }),
        { flag: "wx" },
      );
    }
    if (!existsSync(file)) return fail("start first");
    const state = JSON.parse(readFileSync(file));
    const ms = Date.parse(state.deadline) - now;
    if (action === "submit") {
      if (ms <= 0) return fail("Deadline passed", 409);
      if (!bytes || state.entries.length >= 150)
        return fail("Empty or too many submissions");
      const source = Buffer.concat(data);
      const hash = createHash("sha256").update(source).digest("hex");
      const name = id + "-" + now + ".js";
      writeFileSync(join(root, name), source, { flag: "wx" });
      state.entries.push({ name, hash, received: iso(now) });
      writeFileSync(file, JSON.stringify(state));
    }
    res.end(
      JSON.stringify({
        id,
        start: state.start,
        deadline: state.deadline,
        remainingSeconds: Math.max(0, ms / 1000),
        submissions: state.entries.length,
        latest: state.entries.at(-1),
      }),
    );
  } catch (e) {
    fail("Could not process request", 500);
  }
});
server.listen(4297, "127.0.0.1");

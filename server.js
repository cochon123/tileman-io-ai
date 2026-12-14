import { createServer } from "node:http";
import { access, readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { extname, join, normalize } from "node:path";

const root = process.cwd();
const port = Number(process.env.PORT || 4173);
const spectatorPort = 4174;
const types = {
  ".mp4": "video/mp4",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};
const aiCatalog = [
  {
    slug: "first",
    name: "The First",
    shortName: "First",
    description: "Our original territory policy. Conservative, steady, and focused on completing safe loops.",
    path: "runs/ppo-conservative/best/best_model.zip",
    accent: "#eab74a",
  },
  {
    slug: "killer",
    name: "The Killer",
    shortName: "Killer",
    description: "The Rust-trained combat specialist. It was explicitly rewarded for cutting exposed enemy trails.",
    path: "runs/ppo-killer-v1-cuda/best/best_model.zip",
    accent: "#ff5f73",
  },
  {
    slug: "champion",
    name: "The Champion",
    shortName: "Champ",
    description: "Our tournament-selected all-rounder. Strong territory control with balanced survival and pressure.",
    path: "runs/ppo-champion/best_model.zip",
    accent: "#b978ff",
  },
];

let spectator = null;
let spectatorState = { status: "idle", message: "No simulation is running" };

function json(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  response.end(payload);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 32_768) throw new Error("Request body is too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function availableCatalog() {
  return Promise.all(aiCatalog.map(async (ai) => {
    try {
      await access(join(root, ai.path));
      return { ...ai, available: true };
    } catch {
      return { ...ai, available: false };
    }
  }));
}

function stopSpectator() {
  if (!spectator || spectator.exitCode !== null) return;
  spectator.kill("SIGINT");
  spectatorState = { status: "stopping", message: "Stopping the current world" };
}

function waitForSpectatorExit() {
  if (!spectator || spectator.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      if (spectator?.exitCode === null) spectator.kill("SIGTERM");
    }, 2500);
    spectator.once("exit", () => {
      clearTimeout(timeout);
      resolve();
    });
    stopSpectator();
  });
}

function validateConfiguration(body) {
  const cols = Number(body.cols);
  const rows = Number(body.rows);
  const tickRate = Number(body.tickRate || 10);
  if (!Number.isInteger(cols) || cols < 64 || cols > 512) {
    throw new Error("World width must be between 64 and 512 tiles");
  }
  if (!Number.isInteger(rows) || rows < 64 || rows > 360) {
    throw new Error("World height must be between 64 and 360 tiles");
  }
  if (!Number.isFinite(tickRate) || tickRate < 2 || tickRate > 30) {
    throw new Error("Tick rate must be between 2 and 30");
  }
  if (!Array.isArray(body.roster) || body.roster.length < 1 || body.roster.length > 3) {
    throw new Error("Choose between one and three AI types");
  }
  const seen = new Set();
  const roster = body.roster.map((entry) => {
    const ai = aiCatalog.find((candidate) => candidate.slug === entry.slug);
    const count = Number(entry.count);
    if (!ai) throw new Error(`Unknown AI: ${entry.slug}`);
    if (seen.has(ai.slug)) throw new Error(`${ai.name} is already in the roster`);
    if (!Number.isInteger(count) || count < 1 || count > 48) {
      throw new Error(`Instance count for ${ai.name} must be between 1 and 48`);
    }
    seen.add(ai.slug);
    return { ai, count };
  });
  const total = roster.reduce((sum, entry) => sum + entry.count, 0);
  if (total > 48) throw new Error("A world can contain at most 48 AI instances");
  return { cols, rows, tickRate, roster, total };
}

async function startSpectator(configuration) {
  await waitForSpectatorExit();
  const { cols, rows, tickRate, roster, total } = configuration;
  const first = roster[0];
  const args = [
    "-u", "-m", "tileman_rl.spectator_server",
    "--model", first.ai.path,
    "--label", first.ai.shortName.toUpperCase(),
    "--count", String(first.count),
    "--agents", String(total),
    "--cols", String(cols),
    "--rows", String(rows),
    "--tick-rate", String(tickRate),
    "--device", "cuda",
    "--port", String(spectatorPort),
  ];
  if (roster[1]) {
    args.push(
      "--model-b", roster[1].ai.path,
      "--label-b", roster[1].ai.shortName.toUpperCase(),
      "--count-b", String(roster[1].count),
    );
  }
  if (roster[2]) {
    args.push(
      "--model-c", roster[2].ai.path,
      "--label-c", roster[2].ai.shortName.toUpperCase(),
      "--count-c", String(roster[2].count),
    );
  }

  spectatorState = { status: "starting", message: "Loading policies onto the GPU" };
  spectator = spawn("python3", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  spectator.stdout.setEncoding("utf8");
  spectator.stderr.setEncoding("utf8");
  spectator.stdout.on("data", (chunk) => {
    process.stdout.write(`[spectator] ${chunk}`);
    if (chunk.includes("Tileman spectator:")) {
      spectatorState = {
        status: "ready",
        message: `${total} agents ready`,
        url: `http://127.0.0.1:${spectatorPort}`,
      };
    }
  });
  spectator.stderr.on("data", (chunk) => {
    process.stderr.write(`[spectator] ${chunk}`);
    if (spectatorState.status === "starting") {
      spectatorState = { status: "starting", message: "Loading model weights and CUDA" };
    }
  });
  spectator.on("error", (error) => {
    spectatorState = { status: "error", message: error.message };
  });
  spectator.on("exit", (code, signal) => {
    if (spectatorState.status !== "stopping") {
      spectatorState = {
        status: code === 0 || signal === "SIGINT" ? "idle" : "error",
        message: code === 0 || signal === "SIGINT"
          ? "Simulation stopped"
          : `Spectator exited with code ${code ?? signal}`,
      };
    } else {
      spectatorState = { status: "idle", message: "Simulation stopped" };
    }
  });
}

const server = createServer(async (request, response) => {
  const urlPath = new URL(request.url, `http://${request.headers.host}`).pathname;

  if (request.method === "GET" && urlPath === "/api/ai-catalog") {
    json(response, 200, { ais: await availableCatalog(), maxAgents: 48 });
    return;
  }
  if (request.method === "GET" && urlPath === "/api/spectator/status") {
    json(response, 200, spectatorState);
    return;
  }
  if (request.method === "POST" && urlPath === "/api/spectator/start") {
    try {
      const configuration = validateConfiguration(await readJson(request));
      for (const { ai } of configuration.roster) await access(join(root, ai.path));
      await startSpectator(configuration);
      json(response, 202, spectatorState);
    } catch (error) {
      json(response, 400, { status: "error", message: error.message });
    }
    return;
  }
  if (request.method === "POST" && urlPath === "/api/spectator/stop") {
    stopSpectator();
    json(response, 202, spectatorState);
    return;
  }

  const requested = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = normalize(join(root, requested));
  if (!filePath.startsWith(root)) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": types[extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Tileman AI selector is running at http://127.0.0.1:${port}`);
});

function shutdown() {
  stopSpectator();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

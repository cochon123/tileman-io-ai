// Optional offline broadcast renderer. See arena/README.md.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { Game, rank, random } from "../arena/game.js";
import { roster, seats, formats } from "../arena/roster.js";
const require = createRequire(import.meta.url);
const { createCanvas } = require("@napi-rs/canvas");
const ffmpeg = require("@ffmpeg-installer/ffmpeg").path;
const { stats, games } = JSON.parse(readFileSync("arena/results.json", "utf8"));
const champ = roster.find((r) => r.name === stats[0].name);
const canvas = createCanvas(1280, 720),
  c = canvas.getContext("2d");
const ink = "#090f1a",
  white = "#f4fafc",
  muted = "#9bb2cb",
  lime = "#cafa68";
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => 1 - (1 - clamp(x)) ** 3;
function box(x, y, w, h, color) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}
function txt(
  s,
  x,
  y,
  size,
  color = white,
  weight = 700,
  align = "left",
  face = "Segoe UI",
) {
  c.font = weight + " " + size + 'px "' + face + '"';
  c.fillStyle = color;
  c.textAlign = align;
  c.fillText(String(s), x, y);
}
const mono = (s, x, y, size = 18, col = muted, align = "left") =>
  txt(s, x, y, size, col, 600, align, "Consolas");
function background(t) {
  box(0, 0, 1280, 720, ink);
  for (let x = 0; x < 1280; x += 32)
    for (let y = 0; y < 720; y += 32) box(x, y, 2, 2, "#1b2938");
  box(50, 38, 15, 15, lime);
  box(68, 38, 15, 15, lime);
  box(50, 56, 15, 15, lime);
  box(71, 59, 15, 15, lime);
  mono("TILEMAN    /    MODEL ROYALE", 104, 63, 21, white);
  mono("ADAPTIVE SERIES     •     01", 1230, 63, 19, lime, "right");
  box(50, 91, 1180, 1, "#2b3748");
  box(0, 715, (1280 * t) / 64, 5, lime);
}
function pick(format, key, score) {
  const list = games.filter(
    (g) => g.format === format && g.events[key] && g.events[key].tick > 65,
  );
  return list.sort((a, b) => score(b) - score(a))[0];
}
const clips = [
  [pick(0, "gain", (g) => g.events.gain.gain), "gain", "LAND GRAB"],
  [pick(1, "cut", (g) => g.events.cut.tick), "cut", "TRAIL CUT"],
  [pick(2, "pass", (g) => g.events.pass.tick), "pass", "LEAD CHANGE"],
  [
    games
      .filter((g) => g.format === 2 && roster[g.result[0].index] === champ)
      .sort((a, b) => b.result[0].area - a.result[0].area)[0],
    "finish",
    "WINNER'S RUN",
  ],
].map(([g, key, title]) => {
  const cfg = formats[g.format],
    field = seats(g.offset, g.seed, g.format);
  const game = new Game(
    field.map((r) => r.bot),
    g.seed,
    cfg,
  );
  const event = g.events[key] ?? {
    id: field.indexOf(champ) + 1,
    tick: g.result[0].steps,
  };
  const frames = [];
  while (true) {
    frames.push({
      players: game.players.map((p) => ({ ...p })),
      owner: game.owner.slice(),
      trail: game.trail.slice(),
    });
    if (game.done) break;
    game.step();
  }
  const who = field[event.id - 1];
  const end = game.players.slice().sort(rank);
  if (
    !end.every(
      (p, i) =>
        p.area === g.result[i].area &&
        p.steps === g.result[i].steps &&
        field[p.id - 1] === roster[g.result[i].index],
    )
  )
    throw Error("Replay mismatch");
  const num = games.indexOf(g) + 1;
  console.log(title, num, who.name, event);
  return { cfg, field, frames, event, num, title, who, key };
});
function board(clip, tick, x, y, w, h, focus = 0) {
  const {
    cfg: { W, H },
    field,
    frames,
  } = clip;
  const f = frames[tick];
  const scale = Math.min(w / W, h / H);
  x += (w - scale * W) / 2;
  y += (h - scale * H) / 2;
  box(x - 2, y - 2, scale * W + 4, scale * H + 4, "#38495d");
  box(x, y, scale * W, scale * H, "#101c2a");
  for (let i = 0; i < W * H; i++) {
    const a = x + (i % W) * scale,
      b = y + Math.floor(i / W) * scale;
    if (f.owner[i])
      box(a, b, scale - 0.45, scale - 0.45, field[f.owner[i] - 1].color + "a8");
    if (f.trail[i])
      box(a + 0.5, b + 0.5, scale - 1, scale - 1, field[f.trail[i] - 1].color);
  }
  for (const p of f.players)
    if (p.alive) {
      const a = x + (p.x + 0.5) * scale,
        b = y + (p.y + 0.5) * scale,
        m = field[p.id - 1];
      box(a - 8, b - 8, 16, 16, ink);
      box(a - 6, b - 6, 12, 12, m.color);
      box(a - 3, b - 3, 2, 4, ink);
      box(a + 1, b - 3, 2, 4, ink);
      if (p.id === focus) {
        c.beginPath();
        c.arc(a, b, 16 + 2 * Math.sin(tick * 0.3), 0, 2 * Math.PI);
        c.lineWidth = 3;
        c.strokeStyle = white;
        c.stroke();
        const tx = Math.max(x + 61, Math.min(x + W * scale - 61, a)),
          ty = b < y + 60 ? b + 44 : b - 24;
        box(tx - 60, ty - 21, 120, 29, ink);
        mono(m.short, tx, ty, 18, m.color, "center");
      }
    }
  return f;
}
function highlight(i, t) {
  const clip = clips[i],
    { cfg, field, frames, event, num, title, who, key } = clip;
  const end = frames.length - 1;
  const distance = key === "finish" ? end : Math.min(96, event.tick);
  const tick = Math.min(
    end,
    Math.max(
      0,
      Math.floor(
        event.tick + (t < 5 ? (t / 5 - 1) * (distance - 12) - 12 : (t - 7) * 6),
      ),
    ),
  );
  const f = board(clip, tick, 45, 120, 786, 551, event.id);
  const hit = t >= 7;
  mono("0" + (i + 1) + "   /   " + title, 868, 142, 21, lime);
  txt(who.short, 868, 202, 47, who.color);
  mono(cfg.name.toUpperCase() + "  /  MATCH #" + num, 868, 240);
  mono("TICK " + tick + " / " + cfg.LIMIT, 868, 269, 18, white);
  box(868, 286, 355, 4, "#293b4b");
  box(868, 286, (355 * tick) / cfg.LIMIT, 4, who.color);
  const lines =
    key === "gain"
      ? ["Watch the loop close", "+" + event.gain + " tiles in one move"]
      : key === "cut"
        ? ["An exposed trail", "Trail cut  /  +1 kill"]
        : key === "pass"
          ? ["Chasing " + field[event.from - 1].short, "Takes the lead"]
          : [
              "From spawn to finish",
              "Wins with " + f.players[event.id - 1].area + " tiles",
            ];
  if (hit) box(854, 309, 381, 54, who.color);
  txt(lines[+hit], 868, 345, 25, hit ? ink : white);
  mono("TERRITORY", 868, 407);
  mono("TILES", 1223, 407, 18, muted, "right");
  const sorted = f.players.slice().sort(rank);
  sorted.slice(0, 5).forEach((p, j) => {
    const m = field[p.id - 1],
      y = 445 + j * 43;
    box(868, y - 16, 13, 13, m.color);
    txt(m.short, 894, y, 21, p.alive ? white : muted);
    mono(p.alive ? p.area : "OUT", 1223, y, 22, m.color, "right");
    box(894, y + 8, (264 * p.area) / Math.max(1, sorted[0].area), 3, m.color);
  });
  mono(cfg.W + " × " + cfg.H + "   /   " + cfg.count + " STARTERS", 868, 669);
}

function render(t) {
  background(t);
  if (t < 6) {
    box(0, 0, 1280, 720, ink);
    board(
      clips[3],
      Math.min(clips[3].frames.length - 1, Math.floor(32 + t * 54)),
      0,
      0,
      1280,
      720,
    );
    box(0, 0, 1280, 720, "#050a16b8");
    mono("T I L E M A N    /    A I   L A B", 640, 178, 23, lime, "center");
    txt("MODEL", 640, 326, 139, white, 900, "center");
    txt("ROYALE", 640, 463, 146, lime, 900, "center");
    box(288, 510, 704 * ease(t / 1.5), 4, lime);
    mono(
      roster.length +
        " MODELS    /    3 FORMATS    /    " +
        games.length +
        " MATCHES",
      640,
      567,
      24,
      white,
      "center",
    );
  } else if (t < 12) {
    txt("One life. Three formats.", 54, 185, 64);
    txt(
      "Close a loop to claim land. Cut a rival’s trail to knock them out.",
      56,
      244,
      30,
      muted,
      500,
    );
    formats.forEach((f, j) => {
      const x = 56 + j * 399,
        y = 290 + 60 * (1 - ease((t - 6 - j * 0.2) * 1.6));
      box(x, y, 370, 241, "#142235");
      box(x, y, 370, 6, [lime, "#64ccfa", "#f589a9"][j]);
      mono("0" + (j + 1) + "  /  " + f.name.toUpperCase(), x + 24, y + 51, 24);
      txt(f.count + " bots", x + 22, y + 133, 58);
      mono(
        f.W + " × " + f.H + "   •   " + f.LIMIT + " TICKS",
        x + 24,
        y + 202,
        22,
        white,
      );
    });
    txt(
      "Last survivor wins. At the buzzer, the most land wins.",
      56,
      624,
      34,
      lime,
    );
  } else if (t < 52) highlight(Math.floor((t - 12) / 10), (t - 12) % 10);
  else if (t < 60) {
    txt("Final standings", 52, 161, 52);
    mono("WIN RATE", 843, 154, 20, muted, "right");
    mono("ELO", 999, 154, 20, muted, "right");
    mono("AVG PEAK MAP", 1222, 154, 20, muted, "right");
    stats.forEach((s, i) => {
      const r = roster.find((r) => r.name === s.name),
        y = 210 + i * 48;
      const f = ease((t - 52 - i * 0.09) / 1.4);
      mono(String(i + 1).padStart(2, "0"), 56, y, 21, muted);
      txt(s.name, 106, y, 23, r.color);
      box(389, y - 15, 355, 13, "#19273a");
      box(389, y - 15, (355 * f * s.rate) / stats[0].rate, 13, r.color);
      mono(s.rate.toFixed(1) + "%", 843, y, 23, white, "right");
      mono(Math.round(s.elo), 999, y, 23, white, "right");
      mono(s.peak.toFixed(1) + "%", 1222, y, 23, white, "right");
    });
    mono(
      stats[0].played + " GAMES PER BOT    /    ALL STARTING SEATS ROTATED",
      56,
      696,
      17,
    );
  } else {
    const clip = clips[3];
    box(0, 0, 1280, 720, ink);
    board(clip, clip.frames.length - 1, 0, 0, 1280, 720);
    box(0, 0, 1280, 720, "#060d1ddd");
    mono("A D A P T I V E    C H A M P I O N", 640, 218, 26, lime, "center");
    txt(champ.name, 640, 362, 98, champ.color, 900, "center");
    mono(
      stats[0].rate.toFixed(1) +
        "% WIN RATE    /    " +
        Math.round(stats[0].elo) +
        " ELO",
      640,
      451,
      36,
      white,
      "center",
    );
    mono("TILEMAN    /    MODEL ROYALE", 640, 585, 21, muted, "center");
  }
  const elapsed =
    t - [0, 6, 12, 22, 32, 42, 52, 60].filter((v) => v <= t).at(-1);
  if (t > 0.3 && elapsed < 0.22)
    box(0, 0, 1280 * (1 - ease(elapsed / 0.22)), 720, lime);
  if (t > 63)
    ((c.globalAlpha = clamp(t - 63)),
      box(0, 0, 1280, 720, ink),
      (c.globalAlpha = 1));
}
// Original 120 BPM synth score with percussive accents on the replay moments.
function music() {
  const rate = 44100,
    data = Buffer.alloc(rate * 64 * 2),
    rng = random(91822);
  const sin = (x) => Math.sin(2 * Math.PI * x);
  let noise = 0;
  for (let i = 0; i < rate * 64; i++) {
    const t = i / rate,
      b = t % 0.5,
      p = t % 0.125,
      step = Math.floor(t * 8),
      root = [110, 87.307, 130.813, 98][Math.floor(t / 2) % 4];
    const tone = root * 2 * 2 ** ([0, 7, 12, 15, 7, 12, 19, 7][step % 8] / 12);
    const hit = [19, 29, 39, 49, 60].find((e) => t >= e && t < e + 0.75);
    const kick =
      sin(49 * b + 2.9 * (1 - Math.exp(-32 * b))) * Math.exp(-13 * b);
    const n = rng() * 2 - 1,
      hat = (n - noise) * Math.exp(-92 * p);
    noise = n;
    let v =
      0.18 * sin((root * t) / 2) * Math.exp(-2.8 * b) +
      0.085 * sin(tone * t) * Math.exp(-13 * p) * Math.min(1, 1000 * p);
    if (t >= 6 && t < 60)
      v +=
        0.35 * kick +
        0.046 * hat +
        (t % 1 > 0.5 ? 0.11 * n * Math.exp(-22 * b) : 0);
    if (hit)
      v += 0.14 * (sin(660 * t) + sin(990 * t)) * Math.exp(-5 * (t - hit));
    data.writeInt16LE(
      Math.round(31000 * Math.tanh(v) * clamp(t * 2) * clamp(64 - t)),
      2 * i,
    );
  }
  return data;
}
const tmp = mkdtempSync(join(tmpdir(), "royale-"));
const sound = join(tmp, "score.pcm");
writeFileSync(sound, music());
const fps = 24;
const encoder = spawn(
  ffmpeg,
  [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    "1280x720",
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    "-f",
    "s16le",
    "-ar",
    "44100",
    "-ac",
    "1",
    "-i",
    sound,
    "-c:v",
    "libx264",
    "-threads",
    "6",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "arena/highlights.mp4",
  ],
  { stdio: ["pipe", "inherit", "inherit"], windowsHide: true },
);
const done = once(encoder, "close");
for (let frame = 0; frame < 64 * fps; frame++) {
  render(frame / fps);
  if (!encoder.stdin.write(Buffer.from(canvas.data())))
    await once(encoder.stdin, "drain");
}
encoder.stdin.end();
if ((await done)[0] !== 0) throw Error("Encoding failed");
rmSync(sound);
rmSync(tmp, { recursive: true });

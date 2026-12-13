import { Game, W, H, LIMIT, rank } from "./game.js";
import { roster as all, seats } from "./roster.js";
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const archives = [6, 5].filter((n) => n < all.length);
const requested = Number(params.get("bots"));
const count = archives.includes(requested) ? requested : all.length;
const roster = all.slice(0, count);
for (const n of [all.length, ...archives]) {
  $("field").add(new Option(n + " bots", n, false, n === count));
}
$("field").onchange = () => (location.search = "?bots=" + $("field").value);
const results =
  count === all.length ? "results.json" : "results-" + count + ".json";
$("download").href = results;
const ctx = document.querySelector("canvas").getContext("2d");
const pct = (n) => ((100 * n) / (W * H)).toFixed(1) + "%";
const label = (r) =>
  '<strong><i class="dot" style="--color:' +
  r.color +
  '"></i>' +
  r.name +
  "</strong>";
let game,
  field,
  running = false,
  last = 0,
  credit = 0;
const team = (p) => field[p.id - 1];

function setup(
  seed = Math.floor(Math.random() * 2 ** 32),
  offset = Math.floor(Math.random() * roster.length),
) {
  history.replaceState(
    null,
    "",
    "?bots=" + count + "&seed=" + seed + "&seat=" + offset,
  );
  field = seats(offset, seed, roster);
  game = new Game(
    field.map((r) => r.bot),
    seed,
  );
  $("seed").textContent = "SEED " + seed;
  $("note").textContent =
    "Close loops to capture land. Cut an exposed trail to eliminate a rival.";
  credit = 0;
  draw();
}
function draw() {
  ctx.fillStyle = "#101822";
  ctx.fillRect(0, 0, W * 20, H * 20);
  for (let i = 0; i < W * H; i++) {
    const x = (i % W) * 20,
      y = Math.floor(i / W) * 20;
    const owner = field[game.owner[i] - 1],
      trail = field[game.trail[i] - 1];
    ctx.fillStyle = owner ? owner.color + "88" : "#17222f";
    ctx.fillRect(x, y, 19, 19);
    if (trail) {
      ctx.fillStyle = trail.color;
      ctx.fillRect(x + 2, y + 2, 16, 16);
    }
  }
  const alive = game.players.filter((p) => p.alive);
  ctx.font = "bold 22px system-ui";
  ctx.textAlign = "center";
  for (const p of alive) {
    const { name, color } = team(p),
      x = p.x * 20 + 10,
      y = p.y * 20 + 10;
    const short = name.endsWith(" Astra")
      ? name.slice(4)
      : name.replace(/^Claude |^GPT-[\d.]+ /, "").split(" ")[0];
    const w = ctx.measureText(short).width + 22;
    const a = Math.max(w / 2, Math.min(W * 20 - w / 2, x)),
      b = y < 65 ? y + 50 : y - 30;
    ctx.fillStyle = "#080e19ee";
    ctx.fillRect(a - w / 2, b - 24, w, 32);
    ctx.fillStyle = color;
    ctx.fillText(short, a, b);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((p.dir * Math.PI) / 2);
    ctx.fillStyle = "#08111e";
    ctx.fillRect(-15, -15, 30, 30);
    ctx.fillStyle = color;
    ctx.fillRect(-12, -12, 24, 24);
    ctx.fillStyle = "#08111e";
    ctx.fillRect(-8, -7, 5, 6);
    ctx.fillRect(3, -7, 5, 6);
    ctx.restore();
  }
  const sorted = game.players.slice().sort(rank);
  $("entries").innerHTML = sorted
    .map(
      (p) =>
        '<div class="item ' +
        (p.alive ? "" : "out") +
        '" style="--color:' +
        team(p).color +
        '"><div class="row">' +
        label(team(p)) +
        "<span>" +
        (p.alive ? pct(p.area) : "OUT · " + p.steps) +
        '</span></div><div class="bar"><div style="width:' +
        pct(p.area) +
        '"></div></div><div class="meta">' +
        p.kills +
        (p.kills === 1 ? " kill" : " kills") +
        " · Peak " +
        pct(p.peak) +
        "</div></div>",
    )
    .join("");
  $("count").textContent = alive.length + " / " + field.length + " ALIVE";
  $("clock").textContent = "TICK " + game.tick + " / " + LIMIT;
  if (game.done) {
    running = false;
    const top = sorted.filter((p) => rank(p, sorted[0]) === 0);
    $("note").textContent =
      (top.length === 1 ? "Winner • " : "Draw • ") +
      top.map((p) => team(p).name).join(" & ") +
      " — " +
      (alive.length === 1
        ? "last survivor"
        : alive.length
          ? "time limit · " + pct(top[0].area) + " held"
          : "all eliminated");
  }
  $("state").textContent = game.done
    ? "FINAL"
    : running
      ? "● LIVE"
      : game.tick
        ? "PAUSED"
        : "READY";
  $("start").textContent = game.done
    ? "▶ New battle"
    : running
      ? "Ⅱ Pause"
      : game.tick
        ? "▶ Resume"
        : "▶ Launch battle";
}
function frame(now) {
  if (running) {
    credit += (Math.min(120, now - last) * Number($("speed").value)) / 1000;
    if (credit >= 1) {
      while (credit >= 1 && !game.done) {
        game.step();
        credit--;
      }
      draw();
    }
  }
  last = now;
  requestAnimationFrame(frame);
}
$("start").onclick = () => {
  if (game.done) setup();
  running = !running;
  draw();
};
$("fresh").onclick = () => {
  running = true;
  setup();
};
const seed = Number(params.get("seed")),
  offset = Number(params.get("seat"));
if (
  params.has("seed") &&
  Number.isInteger(seed) &&
  seed >= 0 &&
  seed < 2 ** 32 &&
  Number.isInteger(offset) &&
  offset >= 0 &&
  offset < roster.length
)
  setup(seed, offset);
else setup();
requestAnimationFrame(frame);

const { stats, games } = await (await fetch(results)).json();
$("sample").textContent =
  games.length + " MATCHES · " + games.length / roster.length + " MAPS";
document.querySelector("tbody").innerHTML = stats
  .map((s) => {
    const r = roster.find((r) => r.name === s.name);
    const cells = [
      label(r),
      +s.wins.toFixed(2),
      s.rate.toFixed(1) + "%",
      Math.round(s.elo),
      s.place.toFixed(2),
      Math.round(s.steps),
      s.peak.toFixed(1) + "%",
      s.kills.toFixed(2),
    ];
    return "<tr>" + cells.map((c) => "<td>" + c + "</td>").join("") + "</tr>";
  })
  .join("");
games.forEach((g, i) =>
  $("match").add(
    new Option("#" + (i + 1) + " · " + g.result[0].steps + " ticks", i),
  ),
);
$("watch").onclick = () => {
  const { seed, offset } = games[$("match").value];
  running = true;
  setup(seed, offset);
  window.scrollTo(0, 0);
};

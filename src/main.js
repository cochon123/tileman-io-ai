import { EMPTY, OWNED, TRAIL, TilemanEnv } from "./env.js";
import { RectangleBot } from "./bot.js";

const canvas = document.querySelector("#arena");
const context = canvas.getContext("2d");
const env = new TilemanEnv();
const bot = new RectangleBot();
const ui = Object.fromEntries(["score", "coverage", "steps", "captures", "reward", "best", "pause", "reset", "game-over", "end-reason", "restart-overlay", "status-label", "controller-hint"].map((id) => [id, document.getElementById(id)]));
let mode = "human";
let running = false;
let accumulator = 0;
let previousTime = performance.now();
const stepTime = 86;
let nextAction = "right";

function resize() {
  const ratio = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * ratio);
  canvas.height = Math.round(rect.height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw();
}

function draw() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const cellWidth = width / env.cols;
  const cellHeight = height / env.rows;
  context.fillStyle = "#0b1016";
  context.fillRect(0, 0, width, height);

  for (let y = 0; y < env.rows; y += 1) {
    for (let x = 0; x < env.cols; x += 1) {
      const value = env.cell(x, y);
      context.fillStyle = value === OWNED ? "#087f75" : value === TRAIL ? "#ef25b7" : "#161d25";
      context.fillRect(x * cellWidth + 0.7, y * cellHeight + 0.7, cellWidth - 1.4, cellHeight - 1.4);
    }
  }

  const px = (env.player.x + 0.5) * cellWidth;
  const py = (env.player.y + 0.5) * cellHeight;
  context.shadowColor = "#44ffe0";
  context.shadowBlur = 14;
  context.fillStyle = "#b9fff4";
  context.beginPath();
  context.arc(px, py, Math.max(3.5, Math.min(cellWidth, cellHeight) * 0.38), 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;
}

function updateUi() {
  ui.score.textContent = env.area;
  ui.coverage.textContent = `${(env.area / env.grid.length * 100).toFixed(1)}%`;
  ui.steps.textContent = env.steps;
  ui.captures.textContent = env.captures;
  ui.reward.textContent = env.totalReward.toFixed(2);
  ui.best.textContent = env.bestArea;
  ui.pause.textContent = running ? "Pause episode" : env.steps ? "Resume episode" : "Start episode";
  document.querySelector(".status").classList.toggle("running", running);
  ui["status-label"].textContent = env.terminated ? "TERMINATED" : running ? `${mode.toUpperCase()} RUNNING` : "PAUSED";
}

function tick(time) {
  const elapsed = Math.min(time - previousTime, 250);
  previousTime = time;
  if (running && !env.terminated) {
    accumulator += elapsed;
    while (accumulator >= stepTime) {
      accumulator -= stepTime;
      const action = mode === "bot" ? bot.act(env) : nextAction;
      const result = env.step(action);
      if (result.terminated) {
        running = false;
        ui["end-reason"].textContent = result.info.reason;
        ui["game-over"].hidden = false;
      }
    }
  }
  draw();
  updateUi();
  requestAnimationFrame(tick);
}

function reset() {
  env.reset(); bot.reset(); nextAction = "right"; accumulator = 0;
  ui["game-over"].hidden = true;
  draw(); updateUi();
}

const keyActions = { ArrowUp: "up", w: "up", ArrowRight: "right", d: "right", ArrowDown: "down", s: "down", ArrowLeft: "left", a: "left" };
window.addEventListener("keydown", (event) => {
  const action = keyActions[event.key];
  if (action) { event.preventDefault(); nextAction = action; }
  if (event.code === "Space") { event.preventDefault(); running = !running && !env.terminated; }
});
window.addEventListener("resize", resize);
ui.pause.addEventListener("click", () => { if (!env.terminated) running = !running; });
ui.reset.addEventListener("click", reset);
ui["restart-overlay"].addEventListener("click", () => { reset(); running = true; });
document.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => {
  mode = button.dataset.mode;
  bot.reset();
  document.querySelectorAll("[data-mode]").forEach((item) => item.classList.toggle("active", item === button));
  ui["controller-hint"].textContent = mode === "bot" ? "A deterministic rectangle planner is controlling the same four actions an RL policy will use." : "Use WASD or the arrow keys. Reconnect your trail to claim an area.";
}));

window.tileman = {
  env,
  actions: ["up", "right", "down", "left"],
  reset: () => { reset(); return env.getObservation(); },
  step: (action) => { const result = env.step(action); draw(); updateUi(); return result; },
  observation: () => env.getObservation(),
};

resize();
requestAnimationFrame(tick);

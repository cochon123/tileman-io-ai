const canvas = document.querySelector("#world");
const context = canvas.getContext("2d", { alpha: false });
const viewport = document.querySelector("#viewport");
const leaderboard = document.querySelector("#leaderboard");
const ui = Object.fromEntries([
  "active-count", "world-size", "tick-count", "connection-status", "camera-label",
  "agent-detail", "zoom-value", "zoom-out", "zoom-in", "fit-world", "detached-toast", "loading",
  "join-game", "play-instructions", "loss-menu", "try-again", "dismiss-loss",
].map((id) => [id, document.getElementById(id)]));
const exitWorld = document.querySelector("#exit-world");

const BASE_CELL = 18;
const camera = { x: 128, y: 90, targetX: 128, targetY: 90, zoom: 0.8, targetZoom: 0.8, followId: 0 };
const displayAgents = new Map();
const keys = new Set();
let state = null;
let territory = null;
let trails = null;
let previousTime = performance.now();
let lastLeaderboardUpdate = 0;
let dragging = null;
let toastTimer = 0;
let fetching = false;
let playerId = null;
let dismissedDeathCount = -1;

async function playerCommand(command, direction) {
  const response = await fetch("/api/player", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command, direction }),
  });
  if (!response.ok) throw new Error(`Player command failed: ${response.status}`);
  const result = await response.json();
  playerId = result.playerId;
  return result;
}

function decodeGrid(encoded) {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Uint16Array(bytes.buffer);
}

async function pollState() {
  if (fetching) return;
  fetching = true;
  try {
    const response = await fetch("/api/state", { cache: "no-store" });
    if (!response.ok) throw new Error(`State request failed: ${response.status}`);
    const next = await response.json();
    territory = decodeGrid(next.territory);
    trails = decodeGrid(next.trails);
    state = next;
    playerId = state.playerId;
    for (const agent of state.agents) {
      const displayed = displayAgents.get(agent.id);
      if (!displayed || Math.hypot(displayed.x - agent.x, displayed.y - agent.y) > 18) {
        displayAgents.set(agent.id, { x: agent.x, y: agent.y, targetX: agent.x, targetY: agent.y });
      } else {
        displayed.targetX = agent.x;
        displayed.targetY = agent.y;
      }
    }
    ui.loading.classList.add("hidden");
    document.querySelector(".leaderboard-panel footer").classList.remove("offline");
    ui["connection-status"].textContent = `${state.model} · ${state.tickRate} HZ`;
  } catch (error) {
    document.querySelector(".leaderboard-panel footer").classList.add("offline");
    ui["connection-status"].textContent = "SIMULATION DISCONNECTED";
  } finally {
    fetching = false;
  }
}

function resize() {
  const ratio = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * ratio);
  canvas.height = Math.round(rect.height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function followedAgent() {
  return state?.agents.find((agent) => agent.id === camera.followId) || null;
}

function follow(agentId) {
  camera.followId = agentId;
  const agent = state?.agents.find((item) => item.id === agentId);
  if (agent) {
    const displayed = displayAgents.get(agent.id);
    camera.targetX = displayed?.x ?? agent.x;
    camera.targetY = displayed?.y ?? agent.y;
  }
  updateLeaderboard(true);
}

function detachFollow(showToast = true) {
  if (camera.followId === null) return;
  camera.followId = null;
  if (showToast) {
    ui["detached-toast"].classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui["detached-toast"].classList.remove("show"), 1300);
  }
  updateLeaderboard(true);
}

function setZoom(nextZoom, anchorX = canvas.clientWidth / 2, anchorY = canvas.clientHeight / 2) {
  const zoom = Math.max(0.12, Math.min(3.2, nextZoom));
  const worldX = camera.targetX + (anchorX - canvas.clientWidth / 2) / (BASE_CELL * camera.targetZoom);
  const worldY = camera.targetY + (anchorY - canvas.clientHeight / 2) / (BASE_CELL * camera.targetZoom);
  if (camera.followId === null) {
    camera.targetX = worldX - (anchorX - canvas.clientWidth / 2) / (BASE_CELL * zoom);
    camera.targetY = worldY - (anchorY - canvas.clientHeight / 2) / (BASE_CELL * zoom);
  }
  camera.targetZoom = zoom;
}

function fitWorld() {
  if (!state) return;
  detachFollow(false);
  const zoomX = (canvas.clientWidth - 34) / (state.cols * BASE_CELL);
  const zoomY = (canvas.clientHeight - 34) / (state.rows * BASE_CELL);
  camera.targetZoom = Math.max(0.12, Math.min(zoomX, zoomY));
  camera.targetX = state.cols / 2;
  camera.targetY = state.rows / 2;
}

function updateLeaderboard(force = false) {
  if (!state || (!force && performance.now() - lastLeaderboardUpdate < 350)) return;
  lastLeaderboardUpdate = performance.now();
  const sorted = [...state.agents].sort((a, b) => b.area - a.area || b.kills - a.kills || a.id - b.id);
  const fragment = document.createDocumentFragment();
  for (const [index, agent] of sorted.entries()) {
    const row = document.createElement("button");
    row.className = `leader-row${agent.id === camera.followId ? " followed" : ""}${agent.alive ? "" : " dead"}`;
    row.dataset.agentId = agent.id;
    row.innerHTML = `
      <span class="rank">${String(index + 1).padStart(2, "0")}</span>
      <i class="swatch" style="color:${agent.color};background:${agent.color}"></i>
      <span class="identity"><strong>${agent.name} <em class="policy-tag policy-${agent.policy.toLowerCase()}">${agent.policy}</em></strong><small>${agent.alive ? `${agent.captures} captures · ${agent.kills} kills` : "respawning"}</small></span>
      <span class="leader-score">${agent.area.toLocaleString()}</span>`;
    row.addEventListener("click", () => follow(agent.id));
    fragment.append(row);
  }
  const scrollTop = leaderboard.scrollTop;
  leaderboard.replaceChildren(fragment);
  leaderboard.scrollTop = scrollTop;
}

function clampCamera() {
  if (!state) return;
  const halfCols = canvas.clientWidth / (2 * BASE_CELL * camera.targetZoom);
  const halfRows = canvas.clientHeight / (2 * BASE_CELL * camera.targetZoom);
  if (halfCols * 2 < state.cols) camera.targetX = Math.max(halfCols, Math.min(state.cols - halfCols, camera.targetX));
  else camera.targetX = state.cols / 2;
  if (halfRows * 2 < state.rows) camera.targetY = Math.max(halfRows, Math.min(state.rows - halfRows, camera.targetY));
  else camera.targetY = state.rows / 2;
}

function updateCamera(deltaSeconds) {
  for (const displayed of displayAgents.values()) {
    const smoothing = 1 - Math.exp(-deltaSeconds * 14);
    displayed.x += (displayed.targetX - displayed.x) * smoothing;
    displayed.y += (displayed.targetY - displayed.y) * smoothing;
  }

  const horizontal = Number(keys.has("d") || keys.has("ArrowRight")) - Number(keys.has("a") || keys.has("ArrowLeft"));
  const vertical = Number(keys.has("s") || keys.has("ArrowDown")) - Number(keys.has("w") || keys.has("ArrowUp"));
  if (horizontal || vertical) {
    detachFollow();
    const speed = 32 / Math.sqrt(camera.targetZoom);
    camera.targetX += horizontal * speed * deltaSeconds;
    camera.targetY += vertical * speed * deltaSeconds;
  }

  const followed = followedAgent();
  if (followed) {
    const displayed = displayAgents.get(followed.id);
    camera.targetX = displayed?.x ?? followed.x;
    camera.targetY = displayed?.y ?? followed.y;
  }
  clampCamera();
  const positionSmoothing = 1 - Math.exp(-deltaSeconds * 7);
  const zoomSmoothing = 1 - Math.exp(-deltaSeconds * 10);
  camera.x += (camera.targetX - camera.x) * positionSmoothing;
  camera.y += (camera.targetY - camera.y) * positionSmoothing;
  camera.zoom += (camera.targetZoom - camera.zoom) * zoomSmoothing;
}

function draw() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  context.fillStyle = "#0a0e14";
  context.fillRect(0, 0, width, height);
  if (!state || !territory || !trails) return;

  const cell = BASE_CELL * camera.zoom;
  const left = width / 2 - camera.x * cell;
  const top = height / 2 - camera.y * cell;
  const minX = Math.max(0, Math.floor(camera.x - width / (2 * cell)) - 1);
  const maxX = Math.min(state.cols - 1, Math.ceil(camera.x + width / (2 * cell)) + 1);
  const minY = Math.max(0, Math.floor(camera.y - height / (2 * cell)) - 1);
  const maxY = Math.min(state.rows - 1, Math.ceil(camera.y + height / (2 * cell)) + 1);
  const colorByCode = ["", ...state.agents.map((agent) => agent.color)];
  const gap = cell >= 5 ? Math.max(0.7, Math.min(2.2, cell * 0.09)) : 0;

  if (cell >= 5) {
    context.fillStyle = "#171d25";
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        context.fillRect(left + x * cell + gap, top + y * cell + gap, cell - gap * 2, cell - gap * 2);
      }
    }
  } else {
    context.fillStyle = "#171d25";
    context.fillRect(left, top, state.cols * cell, state.rows * cell);
  }

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const index = y * state.cols + x;
      const ownerCode = territory[index];
      const trailCode = trails[index];
      if (ownerCode) {
        context.globalAlpha = 0.72;
        context.fillStyle = colorByCode[ownerCode];
        context.fillRect(left + x * cell + gap, top + y * cell + gap, cell - gap * 2, cell - gap * 2);
      }
      if (trailCode) {
        context.globalAlpha = 1;
        context.fillStyle = colorByCode[trailCode];
        const trailGap = cell >= 6 ? gap * 0.45 : 0;
        context.fillRect(left + x * cell + trailGap, top + y * cell + trailGap, cell - trailGap * 2, cell - trailGap * 2);
      }
    }
  }
  context.globalAlpha = 1;

  context.strokeStyle = "#65718166";
  context.lineWidth = 1;
  context.strokeRect(left, top, state.cols * cell, state.rows * cell);

  for (const agent of state.agents) {
    if (!agent.alive) continue;
    const displayed = displayAgents.get(agent.id) || agent;
    const screenX = left + (displayed.x + 0.5) * cell;
    const screenY = top + (displayed.y + 0.5) * cell;
    if (screenX < -30 || screenX > width + 30 || screenY < -30 || screenY > height + 30) continue;
    const radius = Math.max(3.2, Math.min(10, cell * 0.46));
    context.shadowColor = agent.color;
    context.shadowBlur = agent.id === camera.followId ? 18 : 8;
    context.fillStyle = agent.color;
    context.beginPath();
    context.arc(screenX, screenY, radius, 0, Math.PI * 2);
    context.fill();
    context.shadowBlur = 0;
    if (agent.id === camera.followId) {
      context.strokeStyle = "#ffffff";
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(screenX, screenY, radius + 4, 0, Math.PI * 2);
      context.stroke();
    }
    if (cell > 13 || agent.id === camera.followId) {
      context.fillStyle = "#f3f7fa";
      context.font = "700 10px ui-monospace, monospace";
      context.textAlign = "center";
      context.fillText(agent.name, screenX, screenY - radius - 8);
    }
  }
}

function updateUi() {
  if (!state) return;
  const active = state.agents.filter((agent) => agent.alive).length;
  ui["active-count"].textContent = active;
  ui["world-size"].textContent = `${state.cols}×${state.rows}`;
  ui["tick-count"].textContent = state.tick.toLocaleString();
  ui["zoom-value"].textContent = `${Math.round(camera.targetZoom * 100)}%`;
  const followed = followedAgent();
  const player = state.agents.find((agent) => agent.id === playerId);
  ui["join-game"].classList.toggle("playing", playerId !== null);
  ui["join-game"].textContent = playerId === null ? "JOIN THE GAME" : state.playerPaused ? "PAUSED · PRESS P" : "YOU ARE PLAYING";
  ui["play-instructions"].classList.toggle("hidden", playerId === null);
  if (player && !player.alive && player.deaths !== dismissedDeathCount) ui["loss-menu"].classList.remove("hidden");
  if (followed) {
    ui["camera-label"].textContent = followed.alive ? "FOLLOW CAMERA" : "FOLLOWING RESPAWN";
    ui["agent-detail"].textContent = `${followed.name} · ${followed.area.toLocaleString()} tiles · ${followed.trailLength} trail`;
  } else {
    ui["camera-label"].textContent = "FREE CAMERA";
    ui["agent-detail"].textContent = `Position ${camera.x.toFixed(0)}, ${camera.y.toFixed(0)}`;
  }
  updateLeaderboard();
}

function frame(time) {
  const deltaSeconds = Math.min((time - previousTime) / 1000, 0.1);
  previousTime = time;
  updateCamera(deltaSeconds);
  draw();
  updateUi();
  requestAnimationFrame(frame);
}

window.addEventListener("resize", resize);
window.addEventListener("keydown", (event) => {
  if (playerId !== null && ["w", "a", "s", "d", "ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].includes(event.key)) {
    event.preventDefault();
    const directions = { w: 0, ArrowUp: 0, d: 1, ArrowRight: 1, s: 2, ArrowDown: 2, a: 3, ArrowLeft: 3 };
    playerCommand("direction", directions[event.key]);
    return;
  }
  if (playerId !== null && event.key.toLowerCase() === "p" && !event.repeat) {
    event.preventDefault(); playerCommand("pause"); return;
  }
  if (["w", "a", "s", "d", "ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].includes(event.key)) {
    event.preventDefault(); keys.add(event.key);
  }
});
window.addEventListener("keyup", (event) => keys.delete(event.key));
window.addEventListener("blur", () => keys.clear());
viewport.addEventListener("wheel", (event) => {
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  setZoom(camera.targetZoom * Math.exp(-event.deltaY * 0.0012), event.clientX - rect.left, event.clientY - rect.top);
}, { passive: false });
viewport.addEventListener("pointerdown", (event) => {
  if (event.target.closest("button")) return;
  detachFollow();
  dragging = { x: event.clientX, y: event.clientY, cameraX: camera.targetX, cameraY: camera.targetY };
  viewport.classList.add("dragging");
  viewport.setPointerCapture(event.pointerId);
});
viewport.addEventListener("pointermove", (event) => {
  if (!dragging) return;
  camera.targetX = dragging.cameraX - (event.clientX - dragging.x) / (BASE_CELL * camera.targetZoom);
  camera.targetY = dragging.cameraY - (event.clientY - dragging.y) / (BASE_CELL * camera.targetZoom);
});
viewport.addEventListener("pointerup", () => { dragging = null; viewport.classList.remove("dragging"); });
ui["zoom-in"].addEventListener("click", () => setZoom(camera.targetZoom * 1.25));
ui["zoom-out"].addEventListener("click", () => setZoom(camera.targetZoom / 1.25));
ui["fit-world"].addEventListener("click", fitWorld);
ui["join-game"].addEventListener("click", async () => {
  if (playerId !== null) return;
  const result = await playerCommand("join");
  follow(result.playerId);
});
ui["try-again"].addEventListener("click", async () => {
  await playerCommand("retry");
  ui["loss-menu"].classList.add("hidden");
  dismissedDeathCount = -1;
});
ui["dismiss-loss"].addEventListener("click", () => {
  const player = state?.agents.find((agent) => agent.id === playerId);
  dismissedDeathCount = player?.deaths ?? -1;
  ui["loss-menu"].classList.add("hidden");
});
exitWorld.addEventListener("click", () => {
  navigator.sendBeacon("http://127.0.0.1:4173/api/spectator/stop");
});

resize();
setInterval(pollState, 100);
pollState().then(() => {
  if (state?.agents.length) follow(state.agents[0].id);
});
requestAnimationFrame(frame);

const form = document.querySelector("#world-form");
const rosterElement = document.querySelector("#roster");
const template = document.querySelector("#roster-row-template");
const addButton = document.querySelector("#add-ai");
const populationCount = document.querySelector("#population-count");
const populationFill = document.querySelector("#population-fill");
const launchButton = document.querySelector("#launch-button");
const errorElement = document.querySelector("#form-error");
const overlay = document.querySelector("#launch-overlay");
const launchStatus = document.querySelector("#launch-status");
const colsInput = document.querySelector("#world-cols");
const rowsInput = document.querySelector("#world-rows");
const tickInput = document.querySelector("#tick-rate");

let catalog = [];
let maxAgents = 48;

function selectedSlugs(exceptRow = null) {
  return new Set(
    [...rosterElement.querySelectorAll(".roster-row")]
      .filter((row) => row !== exceptRow)
      .map((row) => row.querySelector(".ai-select").value),
  );
}

function updateRow(row) {
  const select = row.querySelector(".ai-select");
  const ai = catalog.find((entry) => entry.slug === select.value);
  if (!ai) return;
  row.style.setProperty("--ai-accent", ai.accent);
  row.querySelector(".ai-description").textContent = ai.description;
  row.querySelector(".ai-swatch").title = ai.name;
  for (const option of select.options) {
    const unavailable = !catalog.find((entry) => entry.slug === option.value)?.available;
    option.disabled = unavailable || (option.value !== select.value && selectedSlugs(row).has(option.value));
  }
}

function updateRoster() {
  const rows = [...rosterElement.querySelectorAll(".roster-row")];
  const total = rows.reduce((sum, row) => {
    const value = Number(row.querySelector(".ai-count").value);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
  populationCount.textContent = total;
  populationFill.style.width = `${Math.min(total / maxAgents, 1) * 100}%`;
  populationFill.style.background = total > maxAgents ? "#ff5f73" : "";
  launchButton.disabled = total < 1 || total > maxAgents || rows.length < 1;
  addButton.disabled = rows.length >= Math.min(3, catalog.filter((ai) => ai.available).length);
  rows.forEach(updateRow);
}

function addRosterRow(preferredSlug = null, count = 8) {
  const used = selectedSlugs();
  const ai = catalog.find((entry) => entry.slug === preferredSlug && entry.available && !used.has(entry.slug))
    || catalog.find((entry) => entry.available && !used.has(entry.slug));
  if (!ai) return;
  const row = template.content.firstElementChild.cloneNode(true);
  const select = row.querySelector(".ai-select");
  for (const entry of catalog) {
    const option = document.createElement("option");
    option.value = entry.slug;
    option.textContent = `${entry.name} · ${entry.slug}`;
    option.disabled = !entry.available || used.has(entry.slug);
    select.append(option);
  }
  select.value = ai.slug;
  const countInput = row.querySelector(".ai-count");
  countInput.value = count;
  select.addEventListener("change", () => { updateRow(row); updateRoster(); });
  countInput.addEventListener("input", updateRoster);
  row.querySelector(".count-down").addEventListener("click", () => {
    countInput.value = Math.max(1, Number(countInput.value || 1) - 1);
    updateRoster();
  });
  row.querySelector(".count-up").addEventListener("click", () => {
    countInput.value = Math.min(maxAgents, Number(countInput.value || 0) + 1);
    updateRoster();
  });
  row.querySelector(".remove-ai").addEventListener("click", () => {
    row.remove();
    updateRoster();
  });
  rosterElement.append(row);
  updateRoster();
}

function setWorldSize(cols, rows) {
  colsInput.value = cols;
  rowsInput.value = rows;
  document.querySelectorAll(".world-preset").forEach((button) => {
    button.classList.toggle(
      "active",
      Number(button.dataset.cols) === Number(cols) && Number(button.dataset.rows) === Number(rows),
    );
  });
}

async function waitForSpectator() {
  const started = performance.now();
  while (performance.now() - started < 45_000) {
    const response = await fetch("/api/spectator/status", { cache: "no-store" });
    const status = await response.json();
    launchStatus.textContent = status.message;
    if (status.status === "ready") {
      window.location.assign(status.url);
      return;
    }
    if (status.status === "error") throw new Error(status.message);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The policies took too long to load");
}

async function launch(event) {
  event.preventDefault();
  errorElement.hidden = true;
  const roster = [...rosterElement.querySelectorAll(".roster-row")].map((row) => ({
    slug: row.querySelector(".ai-select").value,
    count: Number(row.querySelector(".ai-count").value),
  }));
  overlay.hidden = false;
  launchStatus.textContent = "Preparing the simulator…";
  try {
    const response = await fetch("/api/spectator/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cols: Number(colsInput.value),
        rows: Number(rowsInput.value),
        tickRate: Number(tickInput.value),
        roster,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Could not start the world");
    await waitForSpectator();
  } catch (error) {
    overlay.hidden = true;
    errorElement.textContent = error.message;
    errorElement.hidden = false;
  }
}

async function initialize() {
  try {
    const response = await fetch("/api/ai-catalog", { cache: "no-store" });
    const result = await response.json();
    catalog = result.ais;
    maxAgents = result.maxAgents;
    addRosterRow("first", 12);
    addRosterRow("killer", 12);
  } catch (error) {
    errorElement.textContent = `Could not load the AI catalog: ${error.message}`;
    errorElement.hidden = false;
    launchButton.disabled = true;
  }
}

document.querySelectorAll(".world-preset").forEach((button) => {
  button.addEventListener("click", () => setWorldSize(button.dataset.cols, button.dataset.rows));
});
[colsInput, rowsInput].forEach((input) => {
  input.addEventListener("input", () => setWorldSize(colsInput.value, rowsInput.value));
});
addButton.addEventListener("click", () => addRosterRow(null, 8));
form.addEventListener("submit", launch);
initialize();

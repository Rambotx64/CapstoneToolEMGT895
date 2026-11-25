// Entry point: connects the form, the scoring model, the results, the saved plants, the exports and
// the printed report.

import { DEFAULT_MODEL, DEFAULT_PRESET, PRESETS } from "../config.js";
import { assess } from "../model.js";
import { STORAGE_KEY, browserStorage, createStore } from "../store.js";
import { createTransfer } from "./export.js";
import { createInputs } from "./inputs.js";
import { createReport } from "./report.js";
import { createResults } from "./results.js";
import { createSavedPlants } from "./saved.js";

const model = DEFAULT_MODEL;
const store = createStore(browserStorage());
const presetButtons = [...document.querySelectorAll("button.preset")];
const presetButton = (name) => presetButtons.find((button) => button.dataset.preset === name);
const exampleName = (name) => presetButton(name).textContent;

const results = createResults(model);
const report = createReport(document.getElementById("report"), model, exampleName);
const transfer = createTransfer({
  model,
  store,
  exampleKeys: Object.keys(PRESETS),
  onImported: () => saved.refresh(),
});
const inputs = createInputs(document.getElementById("inputs"), model, () => {
  clearPresetButtons();
  refresh();
  saved.formEdited();
});

// Assigned below. Creating it already reports a change, before there is anything to report to.
let saved = null;
saved = createSavedPlants({
  model,
  store,
  inputs,
  exampleName,
  onLoad() {
    clearPresetButtons();
    refresh();
  },
  onChange() {
    if (!saved) return;
    transfer.update(saved.plants());
    renderReport();
  },
});

function refresh() {
  const form = inputs.read();
  const result = assess(model, form);
  results.update(result);
  renderReport(form, result);
}

/** Keeps the printed report in step with the scorecard, so any way of printing gets it current. */
function renderReport(form = inputs.read(), result = assess(model, form)) {
  if (!saved) return;
  report.update({ form, result, showing: saved.current(), printedAt: new Date() });
}

function clearPresetButtons() {
  presetButtons.forEach((button) => button.setAttribute("aria-pressed", "false"));
}

function loadPreset(name) {
  presetButton(name).setAttribute("aria-pressed", "true");
  inputs.write(PRESETS[name]);
  refresh();
  saved.showExample(name);
}

presetButtons.forEach((button) =>
  button.addEventListener("click", () => {
    clearPresetButtons();
    loadPreset(button.dataset.preset);
  }),
);
document.getElementById("reset").addEventListener("click", () => {
  clearPresetButtons();
  loadPreset(DEFAULT_PRESET);
});

for (const button of document.querySelectorAll("[data-print]")) {
  button.addEventListener("click", () => {
    renderReport();
    window.print();
  });
}
// The name typed in the save form isn't watched, and the date moves on.
window.addEventListener("beforeprint", () => renderReport());

// Another tab saved, renamed or deleted a plant (key is null when it cleared storage).
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === STORAGE_KEY) saved.refresh();
});

// Open in a realistic working state.
loadPreset(DEFAULT_PRESET);

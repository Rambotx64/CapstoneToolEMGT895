// Entry point: connects the form, the scoring model, the results, the saved plants, the exports,
// the printed report and the Settings panel.

import { DEFAULT_MODEL, DEFAULT_PRESET, PRESETS } from "../config.js";
import { assess } from "../model.js";
import { formFromPlant, keyedAssessment } from "../plants.js";
import { MODEL_KEY, STORAGE_KEY, browserStorage, createModelStore, createStore } from "../store.js";
import { createTransfer } from "./export.js";
import { createInputs } from "./inputs.js";
import { createReport } from "./report.js";
import { createResults } from "./results.js";
import { createSavedPlants } from "./saved.js";
import { createSettings } from "./settings.js";

const storage = browserStorage();
const store = createStore(storage);
const modelStore = createModelStore(storage);
const firstRead = modelStore.read();
let model = firstRead.model; // the default unless an edited model is stored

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

const settings = createSettings({
  modelStore,
  initial: firstRead,
  onApply: applyModel,
  savedPlants: () => saved.plants(),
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

/**
 * Switches everything to another scoring model. The scores in the form carry over by criterion key:
 * a criterion new to the model starts at the middle setting, and a removed one's score is dropped.
 */
function applyModel(next) {
  const values = keyedAssessment(model, inputs.read());
  model = next;
  inputs.setModel(next);
  inputs.write(formFromPlant(next, values));
  results.setModel(next);
  report.setModel(next);
  transfer.setModel(next);
  saved.setModel(next);
  refresh();
}

function clearPresetButtons() {
  presetButtons.forEach((button) => button.setAttribute("aria-pressed", "false"));
}

/**
 * The example plants are written for the tool's default model, so they are matched to the model in
 * use by criterion key, as a saved plant is.
 */
function loadPreset(name) {
  presetButton(name).setAttribute("aria-pressed", "true");
  inputs.write(formFromPlant(model, keyedAssessment(DEFAULT_MODEL, PRESETS[name])));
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

// Another tab saved, renamed or deleted a plant, or changed the scoring model (key is null when it
// cleared storage).
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === MODEL_KEY) settings.externalChange(modelStore.read());
  if (event.key === null || event.key === STORAGE_KEY) saved.refresh();
});

// Open in a realistic working state.
loadPreset(DEFAULT_PRESET);

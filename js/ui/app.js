// Entry point: connects the form, the scoring model, the results and the saved plants.

import { DEFAULT_MODEL, DEFAULT_PRESET, PRESETS } from "../config.js";
import { assess } from "../model.js";
import { STORAGE_KEY, browserStorage, createStore } from "../store.js";
import { createInputs } from "./inputs.js";
import { createResults } from "./results.js";
import { createSavedPlants } from "./saved.js";

const model = DEFAULT_MODEL;
const presetButtons = [...document.querySelectorAll("button.preset")];
const presetButton = (name) => presetButtons.find((button) => button.dataset.preset === name);

const results = createResults(model);
const inputs = createInputs(document.getElementById("inputs"), model, () => {
  clearPresetButtons();
  refresh();
  saved.formEdited();
});
const saved = createSavedPlants({
  model,
  store: createStore(browserStorage()),
  inputs,
  exampleName: (name) => presetButton(name).textContent,
  onLoad() {
    clearPresetButtons();
    refresh();
  },
});

function refresh() {
  results.update(assess(model, inputs.read()));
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

// Another tab saved, renamed or deleted a plant (key is null when it cleared storage).
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === STORAGE_KEY) saved.refresh();
});

// Open in a realistic working state.
loadPreset(DEFAULT_PRESET);

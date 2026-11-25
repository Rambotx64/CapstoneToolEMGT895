// Entry point: connects the form, the scoring model and the results.

import { DEFAULT_MODEL, DEFAULT_PRESET, PRESETS } from "../config.js";
import { assess } from "../model.js";
import { createInputs } from "./inputs.js";
import { createResults } from "./results.js";

const model = DEFAULT_MODEL;
const presetButtons = [...document.querySelectorAll("button.preset")];

const results = createResults(model);
const inputs = createInputs(document.getElementById("inputs"), model, () => {
  clearPresetButtons();
  refresh();
});

function refresh() {
  results.update(assess(model, inputs.read()));
}

function clearPresetButtons() {
  presetButtons.forEach((button) => button.setAttribute("aria-pressed", "false"));
}

function loadPreset(name) {
  presetButtons
    .find((button) => button.dataset.preset === name)
    .setAttribute("aria-pressed", "true");
  inputs.write(PRESETS[name]);
  refresh();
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

// Open in a realistic working state.
loadPreset(DEFAULT_PRESET);

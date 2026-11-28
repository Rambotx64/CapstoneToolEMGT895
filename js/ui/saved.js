// Saved plants: saving the scorecard under a name, the list of saved plants with load, rename,
// duplicate and delete, and the choice of plants to compare. Names and notes are the manager's own
// text, so they are only ever set as text.

import { NAME_MAX, NOTES_MAX, keyedAssessment, nameProblem } from "../plants.js";
import { criterionNames, plantStanding, standingSentences, versionLabel } from "../settings.js";
import { hiddenMessage } from "../store.js";
import { COMPARE_MAX, COMPARE_MIN, createComparison } from "./compare.js";
import { askName, confirmAction } from "./dialog.js";
import { el } from "./dom.js";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function formatDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date);
}

const quoted = (name) => `“${name}”`;

/**
 * Wires up the Saved plants section in index.html. inputs is the form (read/write), exampleName(key)
 * gives an example plant's display name, and onLoad runs after a saved plant is written to the form.
 * onChange runs whenever the saved plants or what the scorecard shows may have changed.
 * Returns showExample(key) and formEdited(), which tell it what the form shows, refresh(),
 * setModel(model) for a new scoring model, and current() and plants(), which report what it knows.
 * Saved plants are re-scored under the current model (Aaron, 2026-11-27); one saved under another
 * model is marked, with what changed since.
 */
export function createSavedPlants({ model: initialModel, store, inputs, exampleName, onLoad, onChange = () => {} }) {
  let model = initialModel;
  const byId = (id) => document.getElementById(id);
  const showingLines = [byId("showingTop"), byId("showingSave")];
  const storeMessage = byId("storeMsg");
  const form = byId("saveForm");
  const nameInput = byId("plantName");
  const nameError = byId("plantNameError");
  const notesInput = byId("plantNotes");
  const saveNew = byId("saveNew");
  const saveChanges = byId("saveChanges");
  const saveStatus = byId("saveStatus");
  const saveError = byId("saveError");
  const listTitle = byId("listTitle");
  const listCount = byId("listCount");
  const list = byId("plantList");
  const empty = byId("plantsEmpty");
  const compareHint = byId("compareHint");
  const listStatus = byId("listStatus");
  const listError = byId("listError");
  const comparison = createComparison(byId("compareBody"), model);

  nameInput.maxLength = NAME_MAX;
  notesInput.maxLength = NOTES_MAX;

  // What the form shows: a saved plant (loadedId), an example plant (example), or neither.
  // edited: scores or priorities changed since then.
  let loadedId = null;
  let loadedName = null;
  let example = null;
  let edited = false;

  let entries = []; // { plant, form, result, standing } per saved plant, in stored order
  let models = {}; // the stored copy of each model a plant was saved under, by hash
  let selected = []; // ids of the plants to compare, in the order they were ticked
  let notice = null; // a one-time notice from the store, kept on screen for this visit

  const findEntry = (id) => entries.find((entry) => entry.plant.id === id);

  /** Shows the outcome of the latest action beside it, and clears any older one in either card. */
  function say(statusEl, errorEl, text, isError = false) {
    for (const element of [saveStatus, listStatus]) element.textContent = "";
    for (const element of [saveError, listError]) {
      element.textContent = "";
      element.hidden = true;
    }
    (isError ? errorEl : statusEl).textContent = text;
    errorEl.hidden = !isError || !text;
  }
  const sayInSave = (text, isError) => say(saveStatus, saveError, text, isError);
  const sayInList = (text, isError) => say(listStatus, listError, text, isError);

  function showNameError(text) {
    nameError.textContent = text;
    nameError.hidden = false;
    nameInput.setAttribute("aria-invalid", "true");
    nameInput.focus();
  }
  function clearNameError() {
    nameError.hidden = true;
    nameError.textContent = "";
    nameInput.removeAttribute("aria-invalid");
  }
  nameInput.addEventListener("input", clearNameError);

  /** "In the scorecard: …", in the header and above the save form. */
  function drawShowing() {
    let parts;
    const loaded = loadedId && findEntry(loadedId)?.plant;
    if (loaded) {
      parts = ["saved plant ", quoted(loaded.name)];
      if (edited) parts.push(", with unsaved changes");
      else if (loaded.exampleOf) parts.push(" (example figures, not real data)");
      if (!findEntry(loadedId).standing.onCurrent) parts.push(", saved under a different scoring model");
    } else if (example) {
      parts = edited
        ? ["unsaved scores, started from the example plant ", quoted(exampleName(example))]
        : ["the example plant ", quoted(exampleName(example)), " (example figures, not real data)"];
    } else {
      parts = ["unsaved scores"];
    }
    for (const line of showingLines) {
      line.replaceChildren(el("b", {}, "In the scorecard:"), " ", ...parts, ".");
    }
    saveChanges.hidden = !loaded;
    if (loaded) saveChanges.textContent = `Save changes to ${quoted(loaded.name)}`;
    onChange();
  }

  function plantItem({ plant, result, standing }) {
    const checkboxId = `compare-${plant.id}`;
    const checkbox = el("input", { type: "checkbox", id: checkboxId, "aria-describedby": "compareHint" });
    checkbox.checked = selected.includes(plant.id);
    checkbox.disabled = !checkbox.checked && selected.length >= COMPARE_MAX;
    checkbox.addEventListener("change", () => {
      selected = checkbox.checked ? [...selected, plant.id] : selected.filter((id) => id !== plant.id);
      drawSelection();
    });

    const action = (name, label, handler) => {
      const button = el(
        "button",
        { type: "button", "data-action": name },
        label,
        el("span", { class: "sr-only" }, ` ${plant.name}`),
      );
      if (name === "rename" || name === "delete") button.setAttribute("aria-haspopup", "dialog");
      button.addEventListener("click", () => handler(plant));
      return button;
    };

    const tags = [];
    if (plant.exampleOf) tags.push(el("span", { class: "tag" }, "Example plant"));
    if (!standing.onCurrent) tags.push(el("span", { class: "tag warn" }, "Different model"));
    if (plant.id === loadedId) tags.push(el("span", { class: "tag current" }, "In the scorecard"));
    const about = standingSentences(standing);

    return el(
      "li",
      { class: "plant", "data-id": plant.id },
      el(
        "div",
        { class: "plant-top" },
        checkbox,
        el(
          "div",
          { class: "plant-title" },
          el("label", { for: checkboxId, class: "plant-name" }, el("span", { class: "sr-only" }, "Compare "), plant.name),
          ...tags,
        ),
      ),
      el(
        "p",
        { class: "plant-meta" },
        el("b", { class: "mono" }, String(result.overall)),
        ` · ${result.verdict.label} · Saved ${formatDate(plant.updatedAt)}`,
      ),
      ...(about.length ? [el("p", { class: "plant-standing" }, about.join(" "))] : []),
      ...(plant.notes ? [el("p", { class: "plant-notes" }, plant.notes)] : []),
      el(
        "div",
        { class: "plant-actions" },
        action("load", "Load", loadPlant),
        action("rename", "Rename", renamePlant),
        action("duplicate", "Duplicate", duplicatePlant),
        action("delete", "Delete", deletePlant),
      ),
    );
  }

  /** The compare checkboxes' limit, the hint and the comparison itself. */
  function drawSelection() {
    const full = selected.length >= COMPARE_MAX;
    for (const checkbox of list.querySelectorAll("input[type=checkbox]")) {
      checkbox.disabled = !checkbox.checked && full;
    }
    compareHint.textContent = full
      ? `You've ticked ${COMPARE_MAX} plants, the most a comparison shows. Untick one to choose another.`
      : `Tick ${COMPARE_MIN} to ${COMPARE_MAX} plants to compare them below.`;
    comparison.update(selected.map(findEntry));
  }

  /** Re-reads storage and redraws everything that depends on it. */
  function refresh() {
    const read = store.read();
    notice = read.notice ?? notice;

    models = read.models;
    entries = read.plants.map((plant) => {
      const standing = plantStanding(plant, model, models[plant.modelHash] ?? null);
      return { plant, form: standing.form, result: standing.now, standing };
    });
    selected = selected.filter((id) => findEntry(id));

    // The loaded plant may have been renamed or deleted, here or in another tab.
    const loaded = loadedId && findEntry(loadedId)?.plant;
    if (loadedId && !loaded) {
      loadedId = null;
      loadedName = null;
      edited = true; // its scores are still in the form, now saved nowhere
    } else if (loaded && loaded.name !== loadedName) {
      if (nameInput.value === loadedName) nameInput.value = loaded.name;
      loadedName = loaded.name;
    }

    const messages = [read.message, notice, read.hidden ? hiddenMessage(read.hidden) : null].filter(Boolean);
    storeMessage.replaceChildren(...messages.map((text) => el("p", {}, text)));
    storeMessage.hidden = messages.length === 0;

    const canSave = read.status === "ok";
    for (const control of [nameInput, notesInput, saveNew, saveChanges]) control.disabled = !canSave;

    list.replaceChildren(...entries.map(plantItem));
    list.hidden = entries.length === 0;
    empty.hidden = entries.length > 0 || !canSave;
    listCount.textContent = entries.length ? `(${entries.length})` : "";

    drawSelection();
    drawShowing();
  }

  function focusAction(id, action) {
    const target = list.querySelector(`[data-id="${CSS.escape(id)}"] [data-action="${action}"]`);
    (target ?? listTitle).focus();
  }

  function currentAssessment() {
    return keyedAssessment(model, inputs.read());
  }

  // Saving -------------------------------------------------------------------------------------

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = nameInput.value;
    const problem = nameProblem(name, entries.map((entry) => entry.plant));
    if (problem) {
      showNameError(problem);
      sayInSave("");
      return;
    }
    const wasExample = (loadedId ? findEntry(loadedId)?.plant.exampleOf : example) ?? null;
    const result = store.create({
      name,
      notes: notesInput.value,
      assessment: currentAssessment(),
      model,
      exampleOf: edited ? null : wasExample,
    });
    if (!result.ok) {
      sayInSave(result.message, true);
      refresh();
      return;
    }
    loadedId = result.plant.id;
    loadedName = result.plant.name;
    example = null;
    edited = false;
    nameInput.value = result.plant.name;
    clearNameError();
    refresh();
    sayInSave(`Saved ${quoted(result.plant.name)}.`);
  });

  saveChanges.addEventListener("click", () => {
    const loaded = findEntry(loadedId)?.plant;
    if (!loaded) return;
    const problem = nameProblem(
      nameInput.value,
      entries.map((entry) => entry.plant).filter((plant) => plant.id !== loaded.id),
    );
    if (problem) {
      showNameError(problem);
      sayInSave("");
      return;
    }
    const result = store.update(loaded.id, {
      name: nameInput.value,
      notes: notesInput.value,
      assessment: currentAssessment(),
      model,
      exampleOf: edited ? null : loaded.exampleOf,
    });
    if (!result.ok) {
      sayInSave(result.message, true);
      refresh();
      return;
    }
    loadedName = result.plant.name;
    nameInput.value = result.plant.name;
    clearNameError();
    edited = false;
    refresh();
    sayInSave(`Saved changes to ${quoted(result.plant.name)}.`);
  });

  // List actions -------------------------------------------------------------------------------

  async function loadPlant(plant) {
    if (edited) {
      const confirmed = await confirmAction({
        title: ["Replace the scores in the scorecard?"],
        message: [
          "The scorecard has changes that aren't saved. Loading ",
          quoted(plant.name),
          " replaces them.",
        ],
        confirmLabel: "Load plant",
      });
      if (!confirmed) {
        focusAction(plant.id, "load");
        return;
      }
    }
    const standing = plantStanding(plant, model, models[plant.modelHash] ?? null);
    const values = standing.form;
    inputs.write(values);
    loadedId = plant.id;
    loadedName = plant.name;
    example = null;
    edited = false;
    nameInput.value = plant.name;
    notesInput.value = plant.notes;
    clearNameError();
    sayInSave("");
    onLoad();
    refresh();
    focusAction(plant.id, "load");

    let message = `Loaded ${quoted(plant.name)} into the scorecard.`;
    if (!standing.onCurrent) {
      message += ` It was saved under a different scoring model, version ${versionLabel(standing.savedHash)}, and is scored here under the current one. Save its changes to record it under the current model.`;
    }
    if (values.missing.length) {
      const one = values.missing.length === 1;
      message += ` It has no saved value for ${criterionNames(values.missing)}, so ${one ? "it starts" : "those start"} at the middle setting.`;
    }
    if (standing.ignored.length) {
      const one = standing.ignored.length === 1;
      message += ` Its saved ${one ? "score" : "scores"} for ${criterionNames(standing.ignored)} no longer ${one ? "counts" : "count"}: the current model has no such criterion.`;
    }
    sayInList(message);
  }

  async function renamePlant(plant) {
    const name = await askName({
      title: ["Rename ", quoted(plant.name)],
      label: "New name",
      value: plant.name,
      maxLength: NAME_MAX,
      confirmLabel: "Rename",
      check: (value) =>
        nameProblem(
          value,
          entries.map((entry) => entry.plant).filter((other) => other.id !== plant.id),
        ),
    });
    if (name === null || name === plant.name) {
      focusAction(plant.id, "rename");
      return;
    }
    const result = store.rename(plant.id, name);
    refresh();
    focusAction(plant.id, "rename");
    sayInList(result.ok ? `Renamed to ${quoted(result.plant.name)}.` : result.message, !result.ok);
  }

  function duplicatePlant(plant) {
    const result = store.duplicate(plant.id);
    refresh();
    focusAction(plant.id, "duplicate");
    sayInList(result.ok ? `Saved a copy as ${quoted(result.plant.name)}.` : result.message, !result.ok);
  }

  async function deletePlant(plant) {
    const confirmed = await confirmAction({
      title: ["Delete ", quoted(plant.name), "?"],
      message: ["This removes the saved plant from this browser. It can't be undone."],
      confirmLabel: "Delete plant",
      danger: true,
    });
    if (!confirmed) {
      focusAction(plant.id, "delete");
      return;
    }
    const index = entries.findIndex((entry) => entry.plant.id === plant.id);
    const wasLoaded = plant.id === loadedId;
    const result = store.remove(plant.id);
    refresh();
    if (!result.ok) {
      focusAction(plant.id, "delete");
      sayInList(result.message, true);
      return;
    }
    // Focus moves to the plant that took its place, else the one before it, else the list heading.
    const next = entries[index] ?? entries[index - 1];
    if (next) focusAction(next.plant.id, "delete");
    else listTitle.focus();
    sayInList(
      `Deleted ${quoted(plant.name)}.` + (wasLoaded ? " Its scores are still in the scorecard, unsaved." : ""),
    );
  }

  refresh();

  return {
    /** The form now shows example plant key, unedited. */
    showExample(key) {
      if (loadedId) {
        // Leaving a saved plant: its name and notes no longer describe the form.
        nameInput.value = "";
        notesInput.value = "";
        clearNameError();
      }
      loadedId = null;
      loadedName = null;
      example = key;
      edited = false;
      sayInSave("");
      refresh();
    },
    /** The manager changed a score or a priority. */
    formEdited() {
      if (edited) return;
      edited = true;
      drawShowing();
    },
    refresh,
    /** The scoring model changed: the plants are re-scored under it. */
    setModel(next) {
      model = next;
      comparison.setModel(next);
      refresh();
    },
    /**
     * What the scorecard shows: plant is the saved plant loaded into it (or null), example the example
     * plant's key (or null), and edited whether scores or priorities changed since. typedName and notes
     * are what the save form holds now.
     */
    current() {
      const entry = loadedId ? findEntry(loadedId) : null;
      const loaded = entry?.plant;
      return {
        plant: loaded
          ? {
              name: loaded.name,
              updatedAt: loaded.updatedAt,
              exampleOf: loaded.exampleOf,
              standing: {
                onCurrent: entry.standing.onCurrent,
                savedHash: entry.standing.savedHash,
                changes: entry.standing.changes,
              },
            }
          : null,
        example,
        edited,
        typedName: nameInput.value.trim(),
        notes: notesInput.value,
      };
    },
    /** The saved plants that could be read, in stored order. */
    plants() {
      return entries.map((entry) => entry.plant);
    },
  };
}

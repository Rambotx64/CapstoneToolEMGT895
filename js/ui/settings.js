// The Settings panel ("Scoring model"): the model's editable values in a form, saved as the model
// in use, restored to the tool's default, downloaded, or taken from a file. Edits are a draft held
// in the form; nothing changes until they are saved. Errors are listed at the top of the form, each
// linked to its field, and shown beside the field itself.

import { CRITERIA_MAX, IMPORT_MESSAGES, LABEL_MAX, MAX_FILE_BYTES, TEXT_MAX, backupFile } from "../backup.js";
import { DEFAULT_MODEL } from "../config.js";
import { canonicalJson } from "../plants.js";
import { callLabel, dateStamp } from "../report.js";
import {
  DEFAULT_HASH,
  SCORE_MAX,
  THRESHOLD_NAMES,
  WEIGHT_MAX,
  anchorScores,
  bandsSummary,
  blankCriterion,
  changesText,
  draftFromModel,
  modelChanges,
  modelFromDraft,
  pilotIndex,
  prepareIndex,
  readModelFile,
  versionLabel,
} from "../settings.js";
import { confirmAction } from "./dialog.js";
import { el } from "./dom.js";
import { download } from "./export.js";

const quoted = (text) => `“${text}”`;
const criteriaCount = (n) => (n === 1 ? "1 criterion" : `${n} criteria`);
const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const longDateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "short" });
const screenReaderText = (text) => el("span", { class: "sr-only" }, text);
const domId = (field) => `model-${field}`;
const wholeOrNull = (text) => (/^\s*\d+\s*$/.test(text) ? Number(text) : null);

/**
 * Wires up the Scoring model section in index.html. modelStore is createModelStore()'s store and
 * initial its first read(). onApply(model) switches the scorecard to a model just saved; savedPlants()
 * gives the saved plants (stored shape). Returns externalChange(read), for a model changed in
 * another tab (read is a fresh modelStore.read()).
 */
export function createSettings({ modelStore, initial, onApply, savedPlants }) {
  const byId = (id) => document.getElementById(id);
  const modelLine = byId("modelLine");
  const howBands = byId("howBands");
  const storeMessage = byId("modelMsg");
  const statusLine = byId("modelStatus");
  const form = byId("modelForm");
  const formStatus = byId("modelFormStatus");
  const formError = byId("modelFormError");
  const downloadButton = byId("modelDownload");
  const uploadButton = byId("modelUpload");
  const fileInput = byId("modelFile");
  const fileStatus = byId("modelFileStatus");
  const fileError = byId("modelFileError");

  let state = initial; // modelStore.read() for the model in use
  let notice = initial.notice; // a one-time notice from the store, kept on screen for this visit

  // Built by build(): the form's fields by problem field id, and each dimension's criteria.
  let fields = new Map(); // field → { input, error, hint?, details? }
  let dimensions = []; // { dimension, details, list, count, add, addNote, error, criteria: Map(key → row) }
  let summary = null;
  let summaryList = null;
  let summaryTitle = null;
  let unsavedNote = null;
  let bandPreview = null;
  let bvbHints = {};
  let actions = {}; // the Save, Discard and Restore buttons

  /** Shows the outcome of the latest action beside it, and clears any older one. */
  function say(where, text, isError = false) {
    for (const element of [formStatus, fileStatus]) element.textContent = "";
    for (const element of [formError, fileError]) {
      element.textContent = "";
      element.hidden = true;
    }
    const [status, error] = where === "file" ? [fileStatus, fileError] : [formStatus, formError];
    (isError ? error : status).textContent = text;
    error.hidden = !isError || !text;
  }

  // Building the form ----------------------------------------------------------------------------

  /** A labelled text field (a textarea if multiline) for a problem field id, with a hint if given. */
  function field(fieldId, label, { value, hint, multiline = false, inputmode, maxLength, className } = {}) {
    const id = domId(fieldId);
    const errorId = `${id}-error`;
    const hintId = `${id}-hint`;
    const described = [hint ? hintId : null, errorId].filter(Boolean).join(" ");
    const input = multiline
      ? el("textarea", { id, rows: 2, "aria-describedby": described })
      : el("input", { id, type: "text", autocomplete: "off", spellcheck: "false", "aria-describedby": described });
    if (inputmode) input.setAttribute("inputmode", inputmode);
    if (maxLength) input.maxLength = maxLength;
    input.value = value;
    const hintEl = hint ? el("p", { class: "hint", id: hintId }, hint) : null;
    const error = el("p", { class: "field-error", id: errorId, hidden: "" });
    input.addEventListener("input", () => {
      clearFieldError(fieldId);
      draftChanged();
    });
    fields.set(fieldId, { input, error, hint: hintEl });
    return el("div", { class: `field${className ? ` ${className}` : ""}` }, el("label", { for: id }, label), ...(hintEl ? [hintEl] : []), input, error);
  }

  function build(model) {
    fields = new Map();
    dimensions = [];
    const draft = draftFromModel(model);

    summaryTitle = el("h3", { id: "modelErrorsTitle" });
    summaryList = el("ul");
    summary = el(
      "div",
      { class: "error-summary", tabindex: "-1", role: "alert", "aria-labelledby": "modelErrorsTitle", hidden: "" },
      summaryTitle,
      summaryList,
    );

    // Priority weights
    const weights = el(
      "fieldset",
      { class: "settings-group" },
      el("legend", {}, "Priority weights"),
      el(
        "p",
        { class: "hint" },
        `How much a dimension counts in the overall score at each priority level: any number above 0, up to ${WEIGHT_MAX}. The tool's default is ${Object.entries(DEFAULT_MODEL.weights)
          .map(([level, weight]) => `${level} ${weight}`)
          .join(", ")}.`,
      ),
      el(
        "div",
        { class: "settings-numbers" },
        ...Object.keys(model.weights).map((level) =>
          field(`weight-${level}`, `${level} priority`, { value: draft.weights[level], inputmode: "decimal", className: "number" }),
        ),
      ),
    );

    // Verdict bands
    const lowest = model.bands[model.bands.length - 1];
    bandPreview = el("p", { class: "hint band-preview", id: "model-band-preview" });
    const bands = el(
      "fieldset",
      { class: "settings-group" },
      el("legend", {}, "Verdict bands"),
      el(
        "p",
        { class: "hint" },
        `Where each verdict starts on the 0–${SCORE_MAX} overall score: whole numbers, each above the one below it. ${lowest.label} covers every score below ${model.bands[model.bands.length - 2].label}.`,
      ),
      el(
        "div",
        { class: "settings-numbers" },
        ...model.bands
          .slice(0, -1)
          .map((band, i) => field(`band-${i}`, `${band.label} starts at`, { value: draft.bands[i], inputmode: "numeric", className: "number" })),
      ),
      bandPreview,
    );

    // Build vs. buy
    const { outcomes, readinessKey } = model.buildVsBuy;
    const call = (key) => quoted(callLabel(outcomes[key]));
    const readinessName = model.dimensions.find((dimension) => dimension.key === readinessKey).name;
    const labels = {
      notYetBelow: `${call("notYet")} applies below an overall score of`,
      buyOverall: `${call("buy")} starts at an overall score of`,
      buildOverall: `${call("build")} needs an overall score of at least`,
      buildReadiness: `${call("build")} also needs ${readinessName} of at least`,
    };
    const bvb = el(
      "fieldset",
      { class: "settings-group" },
      el("legend", {}, "Build vs. buy"),
      el(
        "p",
        { class: "hint" },
        "The call must never contradict the verdict, so its overall-score thresholds stay in step with the verdict bands. Whole numbers from 0 to 100.",
      ),
      el(
        "div",
        { class: "settings-numbers wide" },
        ...THRESHOLD_NAMES.map((name) =>
          field(`bvb-${name}`, labels[name], { value: draft.thresholds[name], hint: " ", inputmode: "numeric", className: "number" }),
        ),
      ),
    );
    bvbHints = Object.fromEntries(THRESHOLD_NAMES.map((name) => [name, fields.get(`bvb-${name}`).hint]));

    // Criteria
    const criteria = el(
      "div",
      { class: "settings-criteria" },
      el("h3", { class: "settings-subtitle" }, "Criteria"),
      el(
        "p",
        { class: "hint" },
        `Each dimension needs at least one criterion and at most ${CRITERIA_MAX}, each with a name and a description of a plant scoring ${anchorScores(model.scale).join(", ").replace(/, (\d+)$/, " and $1")}. Saved plants have no score for a criterion added here, so for them it takes the middle setting until they are scored again. A removed criterion's saved scores are kept, and count again if it comes back with Restore defaults.`,
      ),
      ...model.dimensions.map((dimension) => dimensionPanel(model, dimension, draft.criteria[dimension.key])),
    );

    // Actions
    const saveButton = el("button", { type: "submit", class: "primary" }, "Save model");
    const discardButton = el("button", { type: "button" }, "Discard changes");
    const restoreButton = el("button", { type: "button", "aria-haspopup": "dialog" }, "Restore defaults");
    discardButton.addEventListener("click", discard);
    restoreButton.addEventListener("click", restore);
    actions = { save: saveButton, discard: discardButton, restore: restoreButton };
    unsavedNote = el("p", { class: "unsaved", hidden: "" }, "You have unsaved changes to the model.");

    form.replaceChildren(
      summary,
      weights,
      bands,
      bvb,
      criteria,
      el("div", { class: "form-actions" }, saveButton, discardButton, restoreButton),
      unsavedNote,
    );
    drawLiveHints();
  }

  /** One dimension's criteria, in a collapsible panel. */
  function dimensionPanel(model, dimension, list) {
    const count = el("span", { class: "settings-dim-count" });
    const listEl = el("ol", { class: "crit-edit-list" });
    const addId = domId(`add-${dimension.key}`);
    const add = el("button", { type: "button", id: addId, "aria-describedby": `${addId}-note` }, "Add a criterion", screenReaderText(` to ${dimension.name}`));
    const addNote = el("p", { class: "hint", id: `${addId}-note` });
    const error = el("p", { class: "field-error", id: `${domId(`dim-${dimension.key}`)}-error`, hidden: "" });
    const details = el(
      "details",
      { class: "settings-dim" },
      el("summary", {}, el("span", { class: "settings-dim-name" }, dimension.name), " ", count),
      el("div", { class: "settings-dim-body" }, listEl, error, el("div", { class: "form-actions" }, add), addNote),
    );
    const panel = { dimension, details, list: listEl, count, add, addNote, error, criteria: new Map(), model };
    dimensions.push(panel);
    fields.set(`dim-${dimension.key}`, { input: add, error, details });

    for (const criterion of list) listEl.append(criterionRow(panel, criterion));
    add.addEventListener("click", () => addCriterion(panel));
    renumber(panel);
    return details;
  }

  /** One criterion's name and rubric text, with its Remove button. */
  function criterionRow(panel, criterion) {
    const { dimension, model } = panel;
    const { min, max } = model.scale;
    const legend = el("legend");
    const remove = el("button", { type: "button", class: "remove" });
    const base = `crit-${dimension.key}-${criterion.key}`;
    const fieldset = el(
      "fieldset",
      { class: "crit-edit" },
      legend,
      field(`${base}-name`, "Name", { value: criterion.name, maxLength: LABEL_MAX }),
      ...anchorScores(model.scale).map((score) =>
        field(
          `${base}-anchor-${score}`,
          `A plant scoring ${score}${score === min ? " (weak)" : score === max ? " (strong)" : ""}`,
          { value: criterion.anchors[score] ?? "", multiline: true, maxLength: TEXT_MAX },
        ),
      ),
      remove,
    );
    const row = el("li", { "data-key": criterion.key }, fieldset);
    const entry = { key: criterion.key, row, legend, remove, base };
    panel.criteria.set(criterion.key, entry);
    remove.addEventListener("click", () => removeCriterion(panel, entry));
    for (const fieldId of [`${base}-name`, ...anchorScores(model.scale).map((score) => `${base}-anchor-${score}`)]) {
      fields.get(fieldId).details = panel.details;
    }
    return row;
  }

  /** Numbers the criteria, and sets the count and what Add and Remove allow. */
  function renumber(panel) {
    const rows = [...panel.list.children];
    const count = rows.length;
    rows.forEach((row, i) => {
      const entry = panel.criteria.get(row.dataset.key);
      entry.legend.textContent = `Criterion ${i + 1}`;
      entry.remove.replaceChildren(`Remove criterion ${i + 1}`, screenReaderText(` from ${panel.dimension.name}`));
      entry.remove.disabled = count <= 1;
      if (count <= 1) entry.remove.setAttribute("aria-describedby", panel.addNote.id);
      else entry.remove.removeAttribute("aria-describedby");
    });
    panel.count.textContent = `· ${criteriaCount(count)}`;
    panel.add.disabled = count >= CRITERIA_MAX;
    panel.addNote.textContent =
      count <= 1
        ? `${panel.dimension.name} needs at least one criterion, so its last one can't be removed.`
        : count >= CRITERIA_MAX
          ? `${panel.dimension.name} has ${CRITERIA_MAX} criteria, the most a dimension can have.`
          : "";
    panel.addNote.hidden = panel.addNote.textContent === "";
  }

  function addCriterion(panel) {
    const taken = dimensions.flatMap((other) => [...other.criteria.keys(), ...other.dimension.criteria.map((c) => c.key)]);
    const criterion = blankCriterion(panel.model, taken);
    panel.list.append(criterionRow(panel, criterion));
    renumber(panel);
    clearFieldError(`dim-${panel.dimension.key}`);
    draftChanged();
    const position = panel.list.children.length;
    fields.get(`crit-${panel.dimension.key}-${criterion.key}-name`).input.focus();
    say(
      "form",
      `Added criterion ${position} to ${panel.dimension.name}. Give it a name and describe a plant scoring ${anchorScores(panel.model.scale).join(", ").replace(/, (\d+)$/, " and $1")}. It is added to the model when you save.`,
    );
  }

  function removeCriterion(panel, entry) {
    const rows = [...panel.list.children];
    const index = rows.indexOf(entry.row);
    const name = fields.get(`${entry.base}-name`).input.value.trim();
    entry.row.remove();
    panel.criteria.delete(entry.key);
    for (const fieldId of [...fields.keys()]) if (fieldId.startsWith(`${entry.base}-`)) fields.delete(fieldId);
    renumber(panel);
    draftChanged();
    // Focus moves to the criterion that took its place, else the one before it.
    const next = panel.list.children[index] ?? panel.list.children[index - 1];
    const target = next ? fields.get(`crit-${panel.dimension.key}-${next.dataset.key}-name`).input : panel.add;
    target.focus();
    say(
      "form",
      `Removed criterion ${index + 1}${name ? ` (${quoted(name)})` : ""} from ${panel.dimension.name}. It leaves the model when you save; Discard changes brings it back.`,
    );
  }

  // The draft -----------------------------------------------------------------------------------

  /** The form's values, in the draft shape of js/settings.js. */
  function readDraft() {
    const value = (fieldId) => fields.get(fieldId)?.input.value ?? "";
    const model = state.model;
    return {
      weights: Object.fromEntries(Object.keys(model.weights).map((level) => [level, value(`weight-${level}`)])),
      bands: model.bands.slice(0, -1).map((_, i) => value(`band-${i}`)),
      thresholds: Object.fromEntries(THRESHOLD_NAMES.map((name) => [name, value(`bvb-${name}`)])),
      criteria: Object.fromEntries(
        dimensions.map((panel) => [
          panel.dimension.key,
          [...panel.list.children].map((row) => {
            const base = `crit-${panel.dimension.key}-${row.dataset.key}`;
            return {
              key: row.dataset.key,
              name: value(`${base}-name`),
              anchors: Object.fromEntries(anchorScores(model.scale).map((score) => [score, value(`${base}-anchor-${score}`)])),
            };
          }),
        ]),
      ),
    };
  }

  const isDirty = () => canonicalJson(readDraft()) !== canonicalJson(draftFromModel(state.model));

  function draftChanged() {
    unsavedNote.hidden = !isDirty();
    drawLiveHints();
  }

  /** The band preview and the build-vs-buy hints, which follow the band fields as they are typed. */
  function drawLiveHints() {
    const model = state.model;
    const starts = model.bands.slice(0, -1).map((_, i) => wholeOrNull(fields.get(`band-${i}`).input.value));
    const valid = starts.every((value, i) => value !== null && value >= 1 && value <= SCORE_MAX && (i === 0 || value < starts[i - 1]));
    bandPreview.textContent = valid
      ? `With these starts: ${bandsSummary(model.bands.map((band, i) => ({ ...band, min: i < starts.length ? starts[i] : band.min })))}.`
      : "The bands show here once each start is a whole number from 1 to 100, above the one below it.";

    const at = (index) => {
      const label = model.bands[index].label;
      const value = starts[index];
      return value === null ? `where ${label} starts` : `where ${label} starts (${value})`;
    };
    bvbHints.notYetBelow.textContent = `Must equal ${at(prepareIndex(model))}.`;
    bvbHints.buyOverall.textContent = `Must equal ${at(pilotIndex(model))}.`;
    bvbHints.buildOverall.textContent = `At least ${at(pilotIndex(model))}.`;
    bvbHints.buildReadiness.textContent = "Any whole number from 0 to 100.";
  }

  // Errors --------------------------------------------------------------------------------------

  function clearFieldError(fieldId) {
    const entry = fields.get(fieldId);
    if (!entry) return;
    entry.error.textContent = "";
    entry.error.hidden = true;
    if (entry.input.tagName !== "BUTTON") entry.input.removeAttribute("aria-invalid");
  }

  function clearErrors() {
    for (const fieldId of fields.keys()) clearFieldError(fieldId);
    summary.hidden = true;
    summaryList.replaceChildren();
  }

  /** Opens the panel a field is in and puts focus on it. */
  function focusField(fieldId) {
    const entry = fields.get(fieldId);
    if (!entry) return;
    if (entry.details) entry.details.open = true;
    entry.input.focus();
  }

  function showErrors(problems) {
    clearErrors();
    const items = [];
    for (const { field: fieldId, message } of problems) {
      const entry = fieldId ? fields.get(fieldId) : null;
      if (entry) {
        if (!entry.error.textContent) {
          entry.error.textContent = message;
          entry.error.hidden = false;
        }
        if (entry.input.tagName !== "BUTTON") entry.input.setAttribute("aria-invalid", "true");
        if (entry.details) entry.details.open = true;
        const link = el("a", { href: `#${entry.input.id}` }, message);
        link.addEventListener("click", (event) => {
          event.preventDefault();
          focusField(fieldId);
        });
        items.push(el("li", {}, link));
      } else {
        items.push(el("li", {}, message));
      }
    }
    const count = problems.length;
    summaryTitle.textContent =
      count === 1 ? "Fix 1 problem before the model can be saved" : `Fix ${count} problems before the model can be saved`;
    summaryList.replaceChildren(...items);
    summary.hidden = false;
    summary.focus();
  }

  // Saving, discarding and restoring -------------------------------------------------------------

  /**
   * "2 of your 3 saved plants were saved under another model…", or "" if none. target names the
   * model with this hash; future is for a confirmation, before the switch.
   */
  function flaggedText(hash, { target = "this one", future = false } = {}) {
    const plants = savedPlants();
    const flagged = plants.filter((plant) => plant.modelHash !== hash).length;
    if (flagged === 0) return "";
    const which =
      flagged === plants.length
        ? plants.length === 1
          ? "Your saved plant was"
          : plants.length === 2
            ? "Both saved plants were"
            : `All ${plants.length} saved plants were`
        : `${flagged} of your ${plants.length} saved plants ${flagged === 1 ? "was" : "were"}`;
    const subject = flagged === 1 ? "it" : "they";
    const verb = future ? `${subject} will be` : `${subject} ${flagged === 1 ? "is" : "are"}`;
    return ` ${which} saved under a different model: ${verb} re-scored under ${target} and marked “Different model”.`;
  }

  /** Switches the scorecard to the model just stored and rebuilds the form from it. */
  function applyStored() {
    state = modelStore.read();
    notice = state.notice ?? notice;
    onApply(state.model);
    build(state.model);
    drawStatus();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const { model, problems } = modelFromDraft(state.model, readDraft());
    if (problems.length) {
      say("form", "");
      showErrors(problems);
      return;
    }
    clearErrors();
    if (canonicalJson(model) === canonicalJson(state.model)) {
      say("form", "There are no changes to save.");
      return;
    }
    const result = modelStore.save(model);
    if (!result.ok) {
      say("form", result.message, true);
      return;
    }
    applyStored();
    actions.save.focus();
    say(
      "form",
      `Saved. The scorecard now uses model version ${versionLabel(state.hash)}.${flaggedText(state.hash)}${result.kept ? "" : ` ${result.message}`}`,
    );
  });

  async function discard() {
    if (!isDirty()) {
      clearErrors();
      say("form", "There are no unsaved changes to discard.");
      return;
    }
    const confirmed = await confirmAction({
      title: ["Discard your changes to the model?"],
      message: [`The form goes back to the model the scorecard uses now, version ${versionLabel(state.hash)}.`],
      confirmLabel: "Discard changes",
      danger: true,
    });
    if (confirmed) {
      build(state.model);
      say("form", "Discarded your changes. The form shows the model the scorecard uses.");
    }
    actions.discard.focus();
  }

  async function restore() {
    const focusRestore = () => actions.restore.focus();
    const dirty = isDirty();
    if (!state.edited) {
      if (!dirty) {
        clearErrors();
        say("form", `The scorecard already uses the tool's default model, version ${DEFAULT_HASH}.`);
        return;
      }
      const confirmed = await confirmAction({
        title: ["Discard your changes to the model?"],
        message: ["The scorecard already uses the tool's default model, so restoring defaults only discards the changes in the form."],
        confirmLabel: "Discard changes",
        danger: true,
      });
      if (confirmed) {
        build(state.model);
        say("form", "Discarded your changes. The form shows the tool's default model.");
      }
      focusRestore();
      return;
    }

    const confirmed = await confirmAction({
      title: ["Restore the tool's default model?"],
      message: [
        `The scorecard goes back to the default scoring model, version ${DEFAULT_HASH}. Your edited model, version ${state.hash}, is removed from this browser: download it first if you may want it again.`,
        flaggedText(DEFAULT_HASH, { target: "the default model", future: true }),
        dirty ? " Unsaved changes in the form are discarded too." : "",
      ],
      confirmLabel: "Restore defaults",
      danger: true,
    });
    if (!confirmed) {
      focusRestore();
      return;
    }
    const result = modelStore.restoreDefaults();
    if (!result.ok) {
      focusRestore();
      say("form", result.message, true);
      return;
    }
    applyStored();
    focusRestore();
    say("form", `Restored the tool's default model, version ${DEFAULT_HASH}.${flaggedText(DEFAULT_HASH)}`);
  }

  // Model files ---------------------------------------------------------------------------------

  downloadButton.addEventListener("click", () => {
    const now = new Date();
    const file = backupFile({ plants: [], models: {}, model: state.model, exportedAt: now.toISOString() });
    const name = `scorecard-model-${state.hash}-${dateStamp(now)}.json`;
    download(name, `${JSON.stringify(file, null, 2)}\n`, "application/json");
    say(
      "file",
      `Downloading ${quoted(name)}, with the model the scorecard uses now, version ${versionLabel(state.hash)}.${isDirty() ? " Unsaved changes in the form aren't in it." : ""}`,
    );
  });

  uploadButton.addEventListener("click", () => {
    fileInput.value = ""; // so choosing the same file again still counts as a choice
    fileInput.click();
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const refuse = (reason) => {
      say("file", `Couldn't use the model in ${quoted(file.name)}. ${reason} The scoring model wasn't changed.`, true);
      uploadButton.focus();
    };
    if (file.size > MAX_FILE_BYTES) return refuse(IMPORT_MESSAGES.tooLarge);
    let text;
    try {
      text = await file.text();
    } catch {
      return refuse("The browser couldn't read the file.");
    }
    const read = readModelFile(text);
    if (!read.ok) return refuse(read.message);
    if (read.hash === state.hash) {
      say("file", `${quoted(file.name)} has the model the scorecard already uses, version ${versionLabel(read.hash)}. Nothing was changed.`);
      uploadButton.focus();
      return;
    }

    const confirmed = await confirmAction({
      title: ["Use the scoring model from ", quoted(file.name), "?"],
      message: [
        `It is model version ${versionLabel(read.hash)}, exported on ${longDate.format(new Date(read.exportedAt))}. It replaces the model the scorecard uses now, version ${versionLabel(state.hash)}, and differs from it in ${changesText(modelChanges(state.model, read.model))}. Its plants, if it has any, aren't imported.`,
        flaggedText(read.hash, { target: "the file's model", future: true }),
        isDirty() ? " Unsaved changes in the form are discarded." : "",
      ],
      confirmLabel: "Use this model",
    });
    if (!confirmed) {
      uploadButton.focus();
      return;
    }
    const result = modelStore.save(read.model);
    if (!result.ok) return refuse(result.message);
    applyStored();
    uploadButton.focus();
    say(
      "file",
      `The scorecard now uses the model from ${quoted(file.name)}, version ${versionLabel(state.hash)}.${flaggedText(state.hash)}${result.kept ? "" : ` ${result.message}`}`,
    );
  });

  // Status --------------------------------------------------------------------------------------

  /** The model lines in the header, this section and the "How it works" note. */
  function drawStatus() {
    const { model, hash, edited, savedAt, status } = state;
    modelLine.replaceChildren(
      el("b", {}, "Scoring model:"),
      " ",
      edited ? `edited, version ${hash}.` : `the tool's default, version ${hash}.`,
    );

    const parts = [];
    if (edited) {
      parts.push(`The scorecard uses an edited scoring model, version ${hash}`);
      if (savedAt) parts.push(`, saved ${longDateTime.format(new Date(savedAt))}`);
      if (status === "unavailable") parts.push(", kept for this page only");
      parts.push(`. Compared with the tool's default model, version ${DEFAULT_HASH}, it changes ${changesText(modelChanges(DEFAULT_MODEL, model))}.`);
    } else {
      parts.push(`The scorecard uses the tool's default scoring model, version ${hash}.`);
    }
    statusLine.textContent = parts.join("");

    howBands.textContent = `The verdict bands${edited ? " in your edited scoring model" : ""} are ${bandsSummary(model.bands)}.`;

    const messages = [state.message, notice].filter(Boolean);
    storeMessage.replaceChildren(...messages.map((text) => el("p", {}, text)));
    storeMessage.hidden = messages.length === 0;
  }

  build(state.model);
  drawStatus();

  return {
    /** The model was changed in another tab (or storage was cleared). */
    externalChange(read) {
      if (read.hash === state.hash && read.status === state.status) return;
      const dirty = isDirty();
      const changed = read.hash !== state.hash;
      state = read;
      notice = read.notice ?? notice;
      if (changed) onApply(state.model);
      drawStatus();
      if (!dirty) {
        build(state.model);
        if (changed) say("form", `The scoring model was changed in another tab. The scorecard now uses version ${versionLabel(state.hash)}.`);
      } else if (changed) {
        say(
          "form",
          `The scoring model was changed in another tab, and the scorecard now uses version ${versionLabel(state.hash)}. Your unsaved changes in the form are kept; saving them replaces the other tab's model.`,
        );
        draftChanged();
      }
    },
  };
}

// Export and import: saved plants downloaded as CSV (for a spreadsheet) or JSON (a backup this tool
// can read back), and plants added from a JSON export. Files are made and read in the browser;
// nothing is sent anywhere.

import { MAX_FILE_BYTES, IMPORT_MESSAGES, backupFile, parseBackup, planImport } from "../backup.js";
import { DEFAULT_MODEL } from "../config.js";
import { plantsCsv } from "../csv.js";
import { dateStamp, fileSlug } from "../report.js";
import { confirmAction } from "./dialog.js";
import { el } from "./dom.js";

const quoted = (name) => `“${name}”`;
const plantCount = (n) => (n === 1 ? "1 plant" : `${n} plants`);
const LIST_MAX = 8; // renamed and skipped plants named in the import dialog; the rest are counted
const NOTHING_SAVED = "There are no saved plants to export yet. Save a plant first.";
const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });

/** Saves text as a file in the browser's downloads. */
export function download(fileName, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = el("a", { href: url, download: fileName, hidden: "" });
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking straight away can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Wires up the Export and import card in index.html. model is the scoring model in use, exampleKeys
 * the example plants' keys, and onImported runs after plants are added. Returns update(plants),
 * which redraws the choice of plants to export from the saved plants (stored shape), and
 * setModel(model). Exports are worked out under the model in use; an import is checked against the
 * tool's default model, which every model must match in scale, priority levels and dimensions.
 */
export function createTransfer({ model: initialModel, store, exampleKeys, onImported }) {
  let model = initialModel;
  const byId = (id) => document.getElementById(id);
  const which = byId("exportWhich");
  const csvButton = byId("exportCsv");
  const jsonButton = byId("exportJson");
  const importButton = byId("importJson");
  const fileInput = byId("importFile");
  const status = byId("transferStatus");
  const error = byId("transferError");

  function say(text, isError = false) {
    status.textContent = isError ? "" : text;
    error.textContent = isError ? text : "";
    error.hidden = !isError || !text;
  }

  /** The chosen plants, fresh from storage, or null after saying why there are none. */
  function chosenPlants() {
    const data = store.exportData(which.value ? [which.value] : null);
    if (!data.ok) {
      say(data.message, true);
      return null;
    }
    if (data.plants.length === 0) {
      say(NOTHING_SAVED, true);
      return null;
    }
    return data;
  }

  function fileName(plants, extension) {
    const base = which.value && plants.length === 1 ? fileSlug(plants[0].name) : "plants";
    return `scorecard-${base}-${dateStamp(new Date())}.${extension}`;
  }

  csvButton.addEventListener("click", () => {
    const data = chosenPlants();
    if (!data) return;
    const name = fileName(data.plants, "csv");
    download(name, plantsCsv(model, data.plants), "text/csv;charset=utf-8");
    say(`Downloading ${quoted(name)}, with ${plantCount(data.plants.length)}.`);
  });

  jsonButton.addEventListener("click", () => {
    const data = chosenPlants();
    if (!data) return;
    const name = fileName(data.plants, "json");
    const file = backupFile({ ...data, model, exportedAt: new Date().toISOString() });
    download(name, `${JSON.stringify(file, null, 2)}\n`, "application/json");
    say(`Downloading ${quoted(name)}, with ${plantCount(data.plants.length)}. Keep it as a backup, or import it into this tool in another browser.`);
  });

  importButton.addEventListener("click", () => {
    fileInput.value = ""; // so choosing the same file again still counts as a choice
    fileInput.click();
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const refuse = (reason) => {
      say(`Couldn't import ${quoted(file.name)}. ${reason} Nothing was imported.`, true);
      importButton.focus();
    };
    if (file.size > MAX_FILE_BYTES) return refuse(IMPORT_MESSAGES.tooLarge);

    let text;
    try {
      text = await file.text();
    } catch {
      return refuse("The browser couldn't read the file.");
    }
    const parsed = parseBackup(text, { model: DEFAULT_MODEL, exampleKeys });
    if (!parsed.ok) return refuse(parsed.message);
    if (parsed.plants.length === 0) return refuse("It has no saved plants in it.");

    const current = store.exportData();
    if (!current.ok) return refuse(current.message);
    const plan = planImport(current.plants, parsed.plants);
    if (plan.added.length === 0) {
      say(`Every plant in ${quoted(file.name)} is already saved here, with the same scores and notes. Nothing was imported.`);
      importButton.focus();
      return;
    }

    const lines = [
      ...plan.added
        .filter((entry) => entry.renamedFrom)
        .map((entry) => `${quoted(entry.renamedFrom)} is a name already in use here, so it will be saved as ${quoted(entry.plant.name)}.`),
      ...plan.skipped.map(
        ({ plant, match }) =>
          `${quoted(plant.name)} is already saved here${match.name === plant.name ? "" : ` as ${quoted(match.name)}`}, with the same scores and notes, so it will be skipped.`,
      ),
    ];
    const listed = lines.slice(0, LIST_MAX).map((line) => el("li", {}, line));
    if (lines.length > LIST_MAX) listed.push(el("li", {}, `And ${lines.length - LIST_MAX} more.`));
    const count = plan.added.length;
    const confirmed = await confirmAction({
      title: [`Import ${plantCount(count)} from `, quoted(file.name), "?"],
      message: [
        `The file was exported on ${longDate.format(new Date(parsed.exportedAt))}. `,
        count === 1 ? "The plant is added to your saved plants." : "The plants are added to your saved plants.",
        " Nothing already saved is changed or removed.",
      ],
      details: listed.length ? [el("ul", { class: "dialog-list" }, ...listed)] : [],
      confirmLabel: count === 1 ? "Import plant" : "Import plants",
    });
    if (!confirmed) {
      importButton.focus();
      return;
    }

    const result = store.importPlants(parsed.plants, parsed.models);
    onImported();
    importButton.focus();
    if (!result.ok) return refuse(result.message);
    const renamed = result.added.filter((entry) => entry.renamedFrom).length;
    const parts = [`Imported ${plantCount(result.added.length)} from ${quoted(file.name)}.`];
    if (renamed) parts.push(renamed === 1 ? "1 was renamed because its name was in use." : `${renamed} were renamed because their names were in use.`);
    if (result.skipped.length) {
      parts.push(`${plantCount(result.skipped.length)} already saved here ${result.skipped.length === 1 ? "was" : "were"} skipped.`);
    }
    say(parts.join(" "));
  });

  return {
    update(plants) {
      const kept = which.value;
      which.replaceChildren(
        el("option", { value: "" }, plants.length ? `All saved plants (${plants.length})` : "All saved plants (none yet)"),
        ...plants.map((plant) => el("option", { value: plant.id }, plant.name)),
      );
      which.value = plants.some((plant) => plant.id === kept) ? kept : "";
    },
    setModel(next) {
      model = next;
    },
  };
}

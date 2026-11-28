// Saved plants, kept in the browser's localStorage. The storage is passed in, so this runs and is
// tested without a browser. Every storage access is in try/catch: storage can be blocked, full,
// cleared or edited by another tab at any time.
//
// Everything is one JSON record under STORAGE_KEY:
//   { schema: 1, plants: [plant, …], models: { [modelHash]: model } }
// A plant is
//   { id, name, notes, createdAt, updatedAt, exampleOf, modelHash, priorities, scores }
// with priorities as { [dimensionKey]: "Low" | "Med" | "High" } and scores as
// { [dimensionKey]: { [criterionKey]: 1–5 } }. exampleOf names the example plant it was saved from
// unchanged, or is null. models holds one copy of each model a plant was scored under. Results
// (overall, verdict, build vs. buy) are never stored; they are recomputed from the scores.

import { planImport } from "./backup.js";
import { DEFAULT_MODEL } from "./config.js";
import { canonicalJson, copyName, isStoredPlant, modelHash, nameProblem, notesProblem } from "./plants.js";
import { DEFAULT_HASH, settingsProblems } from "./settings.js";

// Projects on one GitHub Pages account share an origin, and so a localStorage: hence the prefix.
export const STORAGE_KEY = "emgt895-scorecard:plants";
export const SCHEMA = 1;

export const MESSAGES = {
  unavailable:
    "Saving isn't available: this browser is blocking the site's storage, as some private windows and strict privacy settings do. The scorecard still works, but nothing can be saved.",
  newer:
    "Your saved plants were saved by a newer version of this tool. Reload the page to get the latest version. Until then they are left untouched and saving is turned off.",
  locked:
    "Your saved plants couldn't be read or set aside, so saving is turned off to avoid overwriting them.",
  setAside:
    "Your saved plants couldn't be read. They have been kept, unchanged, in this browser's storage under a backup name, and saving starts fresh.",
  full: "Couldn't save: this browser's storage for the site is full. Nothing already saved was lost. Delete a saved plant you no longer need, then try again.",
  writeFailed: "Couldn't save: the browser refused to store the change. Nothing already saved was lost.",
  notFound: "That saved plant no longer exists. It may have been deleted in another tab.",
  modelMissing: "A saved plant can't be exported: the scoring model it was saved under is missing from this browser's storage.",
  modelClash:
    "The file can't be imported: one of its scoring models has the same version code as a different model already saved here.",
};

export function hiddenMessage(count) {
  return count === 1
    ? "1 saved plant couldn't be read, so it is hidden. It is kept unchanged."
    : `${count} saved plants couldn't be read, so they are hidden. They are kept unchanged.`;
}

/** window.localStorage, or null where the browser blocks it (even reading the property can throw). */
export function browserStorage() {
  try {
    const storage = window.localStorage;
    storage.getItem(STORAGE_KEY);
    return storage;
  } catch {
    return null;
  }
}

function randomId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID needs a secure context; getRandomValues doesn't.
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

const isQuotaError = (error) =>
  error?.name === "QuotaExceededError" ||
  error?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
  error?.code === 22 ||
  error?.code === 1014;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const copy = (value) => JSON.parse(JSON.stringify(value));

/**
 * The store over storage (a localStorage-like object, or null when unavailable). now() gives an ISO
 * timestamp and newId() a unique id; both can be replaced in tests.
 *
 * Each change reads storage afresh and writes the whole record with one setItem, so another tab's
 * changes are not overwritten and a failed write leaves what was saved before intact. Changes
 * return { ok: true, plant } or { ok: false, message }, where message can be shown to the manager.
 */
export function createStore(storage, { now = () => new Date().toISOString(), newId = randomId } = {}) {
  let pendingNotice = null; // set when unreadable data was set aside, until read() reports it

  /** { status, message, record, plants, hidden }; status is ok, unavailable, newer or locked. */
  function load() {
    const blocked = (status) => ({ status, message: MESSAGES[status], record: null, plants: [], hidden: 0 });
    if (!storage) return blocked("unavailable");

    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      return blocked("unavailable");
    }

    let record = { schema: SCHEMA, plants: [], models: {} };
    if (raw !== null) {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = undefined;
      }
      if (isObject(parsed) && Number.isInteger(parsed.schema) && parsed.schema > SCHEMA) return blocked("newer");
      if (isObject(parsed) && parsed.schema === SCHEMA && Array.isArray(parsed.plants)) {
        record = { ...parsed, models: isObject(parsed.models) ? parsed.models : {} };
      } else if (!setAside(raw)) {
        return blocked("locked");
      }
    }

    const plants = record.plants.filter(isStoredPlant);
    return { status: "ok", message: null, record, plants, hidden: record.plants.length - plants.length };
  }

  /** Moves unreadable data to a backup key, untouched. False if that couldn't be done. */
  function setAside(raw) {
    try {
      storage.setItem(`${STORAGE_KEY}:unreadable-${now()}`, raw);
      storage.removeItem(STORAGE_KEY);
      pendingNotice = MESSAGES.setAside;
      return true;
    } catch {
      return false;
    }
  }

  /** Drops model copies no plant uses, then writes the record. A message on failure, else null. */
  function save(record) {
    const used = new Set(record.plants.map((plant) => plant?.modelHash));
    record.models = Object.fromEntries(Object.entries(record.models).filter(([hash]) => used.has(hash)));
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(record));
      return null;
    } catch (error) {
      return isQuotaError(error) ? MESSAGES.full : MESSAGES.writeFailed;
    }
  }

  /** Runs change(state) on fresh data; it returns { plant } or { error }, and may edit state.record. */
  function mutate(change) {
    const state = load();
    if (state.status !== "ok") return { ok: false, message: state.message };
    const outcome = change(state);
    if (outcome.error) return { ok: false, message: outcome.error };
    const failure = save(state.record);
    if (failure) return { ok: false, message: failure };
    return { ok: true, plant: copy(outcome.plant) };
  }

  const find = (state, id) => state.plants.find((plant) => plant.id === id);
  const others = (state, id) => state.plants.filter((plant) => plant.id !== id);

  /** Records the model a plant was scored under; returns its hash. */
  function addModel(record, model) {
    const hash = modelHash(model);
    record.models[hash] ??= copy(model);
    return hash;
  }

  /** Changes any of name, notes and exampleOf, and the assessment (which then needs its model). */
  function update(id, { name, notes, assessment, model, exampleOf }) {
    return mutate((state) => {
      const plant = find(state, id);
      if (!plant) return { error: MESSAGES.notFound };
      const error =
        (name === undefined ? null : nameProblem(name, others(state, id))) ??
        (notes === undefined ? null : notesProblem(notes));
      if (error) return { error };
      if (name !== undefined) plant.name = name.trim();
      if (notes !== undefined) plant.notes = notes;
      if (exampleOf !== undefined) plant.exampleOf = exampleOf;
      if (assessment) {
        plant.priorities = copy(assessment.priorities);
        plant.scores = copy(assessment.scores);
        plant.modelHash = addModel(state.record, model);
      }
      plant.updatedAt = now();
      return { plant };
    });
  }

  return {
    /**
     * { status, message, plants, models, hidden, notice }. models holds the stored copy of each
     * model the plants were saved under, by hash; one that is missing is left out. notice reports
     * data set aside, once.
     */
    read() {
      const { status, message, record, plants, hidden } = load();
      const notice = pendingNotice;
      pendingNotice = null;
      const models = {};
      for (const plant of plants) {
        const model = record && Object.hasOwn(record.models, plant.modelHash) ? record.models[plant.modelHash] : null;
        if (isObject(model)) models[plant.modelHash] = model;
      }
      return { status, message, plants: copy(plants), models: copy(models), hidden, notice };
    },

    /** Saves a new plant. assessment is keyedAssessment() output, scored under model. */
    create({ name, notes = "", assessment, model, exampleOf = null }) {
      return mutate((state) => {
        const error = nameProblem(name, state.plants) ?? notesProblem(notes);
        if (error) return { error };
        const time = now();
        const plant = {
          id: newId(),
          name: name.trim(),
          notes,
          createdAt: time,
          updatedAt: time,
          exampleOf,
          modelHash: addModel(state.record, model),
          priorities: copy(assessment.priorities),
          scores: copy(assessment.scores),
        };
        state.record.plants.push(plant);
        return { plant };
      });
    },

    update,

    rename(id, name) {
      return update(id, { name });
    },

    /** Saves a copy, named "… (copy)", straight after the original. */
    duplicate(id) {
      return mutate((state) => {
        const original = find(state, id);
        if (!original) return { error: MESSAGES.notFound };
        const time = now();
        const plant = {
          ...copy(original),
          id: newId(),
          name: copyName(original.name, state.plants),
          createdAt: time,
          updatedAt: time,
        };
        state.record.plants.splice(state.record.plants.indexOf(original) + 1, 0, plant);
        return { plant };
      });
    },

    /**
     * The plants with these ids (all plants if ids is null), in stored order, with the models they
     * were scored under: { ok: true, plants, models } or { ok: false, message }.
     */
    exportData(ids = null) {
      const state = load();
      if (state.status !== "ok") return { ok: false, message: state.message };
      const plants = ids ? state.plants.filter((plant) => ids.includes(plant.id)) : state.plants;
      if (ids && plants.length !== new Set(ids).size) return { ok: false, message: MESSAGES.notFound };
      const models = {};
      for (const plant of plants) {
        const model = Object.hasOwn(state.record.models, plant.modelHash) ? state.record.models[plant.modelHash] : null;
        if (!isObject(model)) return { ok: false, message: MESSAGES.modelMissing };
        models[plant.modelHash] = model;
      }
      return { ok: true, plants: copy(plants), models: copy(models) };
    },

    /**
     * Adds plants read by parseBackup(), with the models they use, as planImport() says: nothing
     * saved is changed, plants already saved are skipped, and taken names get "(imported)".
     * One write, so either every plant is added or none is. Returns { ok: true, added, skipped }
     * (as planImport(), with the new ids) or { ok: false, message }.
     */
    importPlants(plants, models) {
      const state = load();
      if (state.status !== "ok") return { ok: false, message: state.message };
      for (const plant of plants) {
        const hash = plant.modelHash;
        if (Object.hasOwn(state.record.models, hash) && canonicalJson(state.record.models[hash]) !== canonicalJson(models[hash])) {
          return { ok: false, message: MESSAGES.modelClash };
        }
      }
      const plan = planImport(state.plants, plants);
      const added = plan.added.map(({ plant, renamedFrom }) => {
        const { name, notes, createdAt, updatedAt, exampleOf, modelHash: hash, priorities, scores } = plant;
        const stored = { id: newId(), name, notes, createdAt, updatedAt, exampleOf, modelHash: hash, priorities, scores };
        state.record.plants.push(copy(stored));
        state.record.models[hash] ??= copy(models[hash]);
        return { plant: stored, renamedFrom };
      });
      if (added.length) {
        const failure = save(state.record);
        if (failure) return { ok: false, message: failure };
      }
      return { ok: true, added: copy(added), skipped: copy(plan.skipped) };
    },

    remove(id) {
      return mutate((state) => {
        const plant = find(state, id);
        if (!plant) return { error: MESSAGES.notFound };
        state.record.plants.splice(state.record.plants.indexOf(plant), 1);
        return { plant };
      });
    },
  };
}

// The scoring model, once it has been edited in Settings, under its own key:
//   { schema: 1, savedAt, model }
// with model whole, in the shape of DEFAULT_MODEL. No record means the tool's default model, so
// saving a model identical to the default (as Restore defaults does) removes the record. A stored
// model is checked against every Settings rule each time it is read.
export const MODEL_KEY = "emgt895-scorecard:model";
export const MODEL_SCHEMA = 1;

export const MODEL_MESSAGES = {
  unavailable:
    "This browser is blocking the site's storage, so an edited model can't be kept: a model you save here applies only until this page is closed.",
  newer:
    "Your scoring model was saved by a newer version of this tool. Reload the page to get the latest version. Until then the scorecard uses the tool's default model, your saved model is left untouched, and saving a model is turned off.",
  locked:
    "Your saved scoring model couldn't be read or set aside, so the scorecard uses the tool's default model, and saving a model is turned off to avoid overwriting it.",
  setAside:
    "Your saved scoring model couldn't be read, so the scorecard uses the tool's default model. The unreadable copy has been kept, unchanged, in this browser's storage under a backup name.",
  invalid: "The model can't be saved: it doesn't meet the rules in Settings.",
  full: "Couldn't save the model: this browser's storage for the site is full. Nothing already saved was lost. Delete a saved plant you no longer need, then try again.",
  writeFailed: "Couldn't save the model: the browser refused to store it. Nothing already saved was lost.",
};

/**
 * The scoring model in use, over storage (a localStorage-like object, or null when unavailable).
 * Every storage access is in try/catch. Where storage is unavailable, a saved model is kept for
 * this page only.
 */
export function createModelStore(storage, { now = () => new Date().toISOString() } = {}) {
  let pendingNotice = null; // set when an unreadable model was set aside, until read() reports it
  let pageOnly = null; // { model, savedAt } while storage is unavailable

  const fallback = (status) => ({ status, message: MODEL_MESSAGES[status] ?? null, model: DEFAULT_MODEL, savedAt: null });
  const unavailable = () => ({
    status: "unavailable",
    message: MODEL_MESSAGES.unavailable,
    model: pageOnly?.model ?? DEFAULT_MODEL,
    savedAt: pageOnly?.savedAt ?? null,
  });

  /** { status, message, model, savedAt }; status is ok, unavailable, newer or locked. */
  function load() {
    if (!storage) return unavailable();
    let raw;
    try {
      raw = storage.getItem(MODEL_KEY);
    } catch {
      return unavailable();
    }
    if (raw === null) return fallback("ok");

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    if (isObject(parsed) && Number.isInteger(parsed.schema) && parsed.schema > MODEL_SCHEMA) return fallback("newer");
    if (
      isObject(parsed) &&
      parsed.schema === MODEL_SCHEMA &&
      isObject(parsed.model) &&
      settingsProblems(parsed.model).length === 0
    ) {
      return { status: "ok", message: null, model: parsed.model, savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : null };
    }
    // Unreadable, or a model that breaks the rules: kept under a backup key, untouched.
    try {
      storage.setItem(`${MODEL_KEY}:unreadable-${now()}`, raw);
      storage.removeItem(MODEL_KEY);
      pendingNotice = MODEL_MESSAGES.setAside;
      return fallback("ok");
    } catch {
      return fallback("locked");
    }
  }

  /** Stores model as the one in use: { ok: true, kept } (kept is false for this page only) or { ok: false, message }. */
  function save(model) {
    if (settingsProblems(model).length) return { ok: false, message: MODEL_MESSAGES.invalid };
    const state = load();
    if (state.status === "newer" || state.status === "locked") return { ok: false, message: state.message };
    const savedAt = now();
    const isDefault = canonicalJson(model) === canonicalJson(DEFAULT_MODEL);
    if (state.status === "unavailable") {
      pageOnly = isDefault ? null : { model: copy(model), savedAt };
      return { ok: true, kept: false, message: MODEL_MESSAGES.unavailable };
    }
    try {
      if (isDefault) storage.removeItem(MODEL_KEY);
      else storage.setItem(MODEL_KEY, JSON.stringify({ schema: MODEL_SCHEMA, savedAt, model }));
      return { ok: true, kept: true };
    } catch (error) {
      return { ok: false, message: isQuotaError(error) ? MODEL_MESSAGES.full : MODEL_MESSAGES.writeFailed };
    }
  }

  return {
    /**
     * { status, message, model, hash, edited, savedAt, notice }. model is the one in use (the
     * default unless an edited one is stored), edited whether it differs from the default, and
     * notice reports an unreadable model set aside, once.
     */
    read() {
      const state = load();
      const notice = pendingNotice;
      pendingNotice = null;
      const model = copy(state.model);
      const hash = modelHash(model);
      return { ...state, model, hash, edited: hash !== DEFAULT_HASH, notice };
    },
    save,
    /** Goes back to the tool's default model. */
    restoreDefaults() {
      return save(DEFAULT_MODEL);
    },
  };
}

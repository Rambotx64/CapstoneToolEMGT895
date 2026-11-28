// The JSON export file: writing one, and reading one back. Pure: no DOM access, no storage.
//
// A file is
//   { format: FORMAT, version: VERSION, exportedAt, currentModel, models: { [modelHash]: model }, plants: [plant, …] }
// with plants in the stored shape (see store.js). models holds the model each plant was scored under
// and the model the tool was using when the file was made, whose hash is currentModel.
//
// A file to import is untrusted: it may come from anywhere, or have been edited by hand.
// parseBackup() checks every value, rejects the whole file on the first problem, and rebuilds each
// plant from its known fields only, so nothing else in the file is ever kept.

import { NAME_MAX, NOTES_MAX, canonicalJson, modelHash, sameName, suffixedName } from "./plants.js";

export const FORMAT = "emgt895-scorecard-export";
export const VERSION = 1;
export const MAX_FILE_BYTES = 5_000_000; // more than a browser's whole storage for the site
export const MAX_PLANTS = 500;

// Limits on a model's contents. The Settings panel (js/settings.js) keeps within them too, so any
// model it saves can be exported and imported again.
export const LABEL_MAX = 200; // names in a model
export const TEXT_MAX = 2000; // descriptions and rubric text in a model
export const CRITERIA_MAX = 30;
const BANDS_MAX = 10;
const TONES = ["go", "pilot", "prep", "stop"];
const THRESHOLDS = ["notYetBelow", "buildReadiness", "buildOverall", "buyOverall"];
const OUTCOMES = ["notYet", "build", "buy", "prepareThenBuy"];
const HASH = /^[0-9a-f]{8}$/;
// Criterion keys start with a letter, so none can be a key with a special meaning such as __proto__.
export const CRITERION_KEY = /^[A-Za-z][A-Za-z0-9-]{0,63}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export const IMPORT_MESSAGES = {
  tooLarge: "The file is larger than 5 MB, far larger than any file this tool exports.",
  notJson: "The file isn't a JSON file, or it is damaged.",
  notOurs: "The file wasn't exported from the AI Adoption Readiness Scorecard. Choose a file made with its Download JSON button.",
  newer: "The file was exported by a newer version of this tool. Reload the page to get the latest version, then try again.",
};

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value, max) => typeof value === "string" && value.length <= max;
const isLabel = (value, max = LABEL_MAX) => isText(value, max) && value.trim() !== "";
const isTime = (value) => typeof value === "string" && ISO_TIME.test(value) && !Number.isNaN(Date.parse(value));

/** Whether object has exactly these own keys, in any order. */
function hasExactKeys(object, keys) {
  const own = Object.keys(object);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(object, key));
}

/** Text from the file, shortened and quoted, for a message. */
function shown(value) {
  const text = String(value);
  return `“${text.length > 40 ? `${text.slice(0, 39)}…` : text}”`;
}

/** The file to download: plants in the stored shape, the models they use, and the tool's model. */
export function backupFile({ plants, models, model, exportedAt }) {
  const currentModel = modelHash(model);
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt,
    currentModel,
    models: { ...models, [currentModel]: model },
    plants,
  };
}

/**
 * What is wrong with a model from a file, as the end of a sentence that starts with the model, or
 * null. reference is the tool's model: the scale, priority levels and five dimensions must match it.
 * The wording, weights, thresholds and criteria may differ, as an edited model's do.
 */
export function modelProblem(candidate, reference) {
  if (!isObject(candidate)) return "isn't a scoring model.";

  const { scale } = candidate;
  if (!isObject(scale) || scale.min !== reference.scale.min || scale.max !== reference.scale.max) {
    return `doesn't score criteria from ${reference.scale.min} to ${reference.scale.max}, as this tool does.`;
  }

  const levels = Object.keys(reference.weights);
  if (!isObject(candidate.weights) || !hasExactKeys(candidate.weights, levels)) {
    return `doesn't have the priority levels ${levels.join(", ")}.`;
  }
  if (!levels.every((level) => Number.isFinite(candidate.weights[level]) && candidate.weights[level] > 0)) {
    return "has a priority weight that isn't a number above 0.";
  }

  const keys = reference.dimensions.map((dimension) => dimension.key);
  const { dimensions } = candidate;
  if (
    !Array.isArray(dimensions) ||
    dimensions.length !== keys.length ||
    !dimensions.every((dimension, d) => isObject(dimension) && dimension.key === keys[d])
  ) {
    return `doesn't have this tool's ${keys.length} dimensions.`;
  }
  for (const dimension of dimensions) {
    if (!isLabel(dimension.name) || !isLabel(dimension.short, 40) || !isText(dimension.sub, TEXT_MAX)) {
      return "has a dimension without a proper name or description.";
    }
    const { criteria } = dimension;
    if (!Array.isArray(criteria) || criteria.length === 0 || criteria.length > CRITERIA_MAX) {
      return `has no criteria, or too many, for ${shown(dimension.name)}.`;
    }
    const criterionKeys = new Set();
    for (const criterion of criteria) {
      if (!isObject(criterion) || !CRITERION_KEY.test(criterion.key) || criterionKeys.has(criterion.key)) {
        return `has a criterion without its own key in ${shown(dimension.name)}.`;
      }
      criterionKeys.add(criterion.key);
      if (!isLabel(criterion.name)) return `has a criterion without a name in ${shown(dimension.name)}.`;
      const { anchors } = criterion;
      const anchorsFit =
        isObject(anchors) &&
        Object.entries(anchors).every(
          ([score, text]) =>
            /^\d+$/.test(score) && Number(score) >= scale.min && Number(score) <= scale.max && isText(text, TEXT_MAX),
        );
      if (!anchorsFit) return `has rubric text that doesn't fit the scale for ${shown(criterion.name)}.`;
    }
  }

  const { bands } = candidate;
  if (!Array.isArray(bands) || bands.length === 0 || bands.length > BANDS_MAX) return "has no verdict bands.";
  for (const [i, band] of bands.entries()) {
    if (
      !isObject(band) ||
      !Number.isFinite(band.min) ||
      !isLabel(band.label, 80) ||
      !TONES.includes(band.tone) ||
      !isText(band.text, TEXT_MAX)
    ) {
      return "has a verdict band without a proper threshold, label or description.";
    }
    if (i > 0 && !(band.min < bands[i - 1].min)) return "has verdict bands that aren't in order, highest first.";
  }

  const bvb = candidate.buildVsBuy;
  if (
    !isObject(bvb) ||
    !keys.includes(bvb.readinessKey) ||
    !isObject(bvb.thresholds) ||
    !THRESHOLDS.every((name) => Number.isFinite(bvb.thresholds[name])) ||
    !isObject(bvb.outcomes) ||
    !OUTCOMES.every((name) => isLabel(bvb.outcomes[name], TEXT_MAX))
  ) {
    return "has incomplete build-vs-buy rules.";
  }
  return null;
}

/**
 * A plant from a file, checked against the model it says it was scored under (scoredUnder), and
 * rebuilt from its known fields. { plant } or { problem }, a sentence that starts with the plant.
 */
function readPlant(value, scoredUnder, exampleKeys) {
  const { name, notes, createdAt, updatedAt, exampleOf, priorities, scores } = value;
  if (typeof name !== "string" || name.trim() === "") return { problem: "has no name." };
  if (name.trim().length > NAME_MAX) return { problem: `has a name longer than ${NAME_MAX} characters.` };
  if (!isText(notes, NOTES_MAX)) return { problem: `has notes that aren't text of ${NOTES_MAX} characters or fewer.` };
  if (!isTime(createdAt) || !isTime(updatedAt)) return { problem: "doesn't have proper dates for when it was created and saved." };
  if (exampleOf !== null && typeof exampleOf !== "string") return { problem: "doesn't say whether it is an example plant." };
  if (exampleOf !== null && !exampleKeys.includes(exampleOf)) {
    return { problem: "is marked as an example plant this tool doesn't have." };
  }

  const model = scoredUnder;
  const dimensionKeys = model.dimensions.map((dimension) => dimension.key);
  const levels = Object.keys(model.weights);
  if (!isObject(priorities) || !hasExactKeys(priorities, dimensionKeys)) {
    return { problem: "doesn't have exactly one priority for each of the five dimensions." };
  }
  for (const dimension of model.dimensions) {
    const level = priorities[dimension.key];
    if (!levels.includes(level)) {
      return { problem: `has the priority ${shown(level)} for ${dimension.name}; it must be ${levels.join(", ")}.` };
    }
  }

  if (!isObject(scores) || !hasExactKeys(scores, dimensionKeys)) {
    return { problem: "doesn't have scores for exactly the five dimensions." };
  }
  const { min, max } = model.scale;
  for (const dimension of model.dimensions) {
    const given = scores[dimension.key];
    const criterionKeys = dimension.criteria.map((criterion) => criterion.key);
    if (!isObject(given) || !hasExactKeys(given, criterionKeys)) {
      return { problem: `doesn't have one score for each criterion of ${dimension.name}.` };
    }
    for (const criterion of dimension.criteria) {
      const score = given[criterion.key];
      if (!Number.isInteger(score) || score < min || score > max) {
        return {
          problem: `has the score ${shown(score)} for ${shown(criterion.name)}; scores are whole numbers from ${min} to ${max}.`,
        };
      }
    }
  }

  return {
    plant: {
      name: name.trim(),
      notes,
      createdAt,
      updatedAt,
      exampleOf,
      modelHash: value.modelHash,
      priorities: Object.fromEntries(dimensionKeys.map((key) => [key, priorities[key]])),
      scores: Object.fromEntries(
        model.dimensions.map((dimension) => [
          dimension.key,
          Object.fromEntries(dimension.criteria.map((criterion) => [criterion.key, scores[dimension.key][criterion.key]])),
        ]),
      ),
    },
  };
}

/**
 * Reads an export file's text. model is the tool's default model, which a file's models must match
 * in scale, priority levels and dimensions, and exampleKeys the example plants' keys.
 * Returns { ok: true, exportedAt, plants, models, currentModel } with plants checked and rebuilt
 * (without ids), models holding just the ones they use, and currentModel the model the file was
 * exported with; or { ok: false, message } for the first problem found.
 */
export function parseBackup(text, { model, exampleKeys }) {
  const fail = (message) => ({ ok: false, message });
  if (typeof text !== "string" || text.length > MAX_FILE_BYTES) return fail(IMPORT_MESSAGES.tooLarge);

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return fail(IMPORT_MESSAGES.notJson);
  }
  if (!isObject(data) || data.format !== FORMAT || !Number.isInteger(data.version) || data.version < 1) {
    return fail(IMPORT_MESSAGES.notOurs);
  }
  if (data.version > VERSION) return fail(IMPORT_MESSAGES.newer);
  if (!isTime(data.exportedAt) || !isObject(data.models) || !Array.isArray(data.plants)) {
    return fail("The file is missing parts every export has, so it may have been changed by hand.");
  }

  for (const [hash, candidate] of Object.entries(data.models)) {
    const problem = HASH.test(hash) ? modelProblem(candidate, model) : "has a version code of the wrong form.";
    if (problem) return fail(`A scoring model in the file ${problem}`);
    if (modelHash(candidate) !== hash) {
      return fail(`The scoring model ${hash} in the file doesn't match its version code, so it may have been changed by hand.`);
    }
  }
  if (typeof data.currentModel !== "string" || !HASH.test(data.currentModel) || !Object.hasOwn(data.models, data.currentModel)) {
    return fail("The file doesn't include the scoring model it was exported with.");
  }

  if (data.plants.length > MAX_PLANTS) return fail(`The file has more than ${MAX_PLANTS} plants, more than this tool can hold.`);
  const plants = [];
  const models = {};
  for (const [i, value] of data.plants.entries()) {
    const label = `Plant ${i + 1}${isObject(value) && typeof value.name === "string" && value.name.trim() ? ` (${shown(value.name.trim())})` : ""}`;
    if (!isObject(value)) return fail(`${label} isn't a saved plant.`);
    const hash = value.modelHash;
    if (typeof hash !== "string" || !HASH.test(hash) || !Object.hasOwn(data.models, hash)) {
      return fail(`${label} refers to a scoring model that isn't in the file.`);
    }
    const { plant, problem } = readPlant(value, data.models[hash], exampleKeys);
    if (problem) return fail(`${label} ${problem}`);
    plants.push(plant);
    models[hash] = data.models[hash];
  }
  return { ok: true, exportedAt: data.exportedAt, plants, models, currentModel: data.models[data.currentModel] };
}

/**
 * Whether two plants are the same saved assessment: the same scores, priorities, notes, example
 * label and model, and either the same name or the same creation time. A plant keeps its creation
 * time when it is renamed, saved again or imported under a new name; a duplicate gets a new one.
 */
export function samePlant(a, b) {
  return (
    (a.name === b.name || a.createdAt === b.createdAt) &&
    a.notes === b.notes &&
    a.exampleOf === b.exampleOf &&
    a.modelHash === b.modelHash &&
    canonicalJson(a.priorities) === canonicalJson(b.priorities) &&
    canonicalJson(a.scores) === canonicalJson(b.scores)
  );
}

/**
 * What importing incoming into existing does. Nothing existing is changed. A plant that is the same
 * as one already saved, or one earlier in the file (samePlant), is skipped; any other is added, under
 * its own name if that is free, else as "Name (imported)", "Name (imported 2)" and so on.
 * Returns { added: [{ plant, renamedFrom }], skipped: [{ plant, match }] }: renamedFrom is the name in
 * the file, or null if it is kept; match is the plant it is the same as.
 */
export function planImport(existing, incoming) {
  const added = [];
  const skipped = [];
  const seen = [...existing];
  for (const plant of incoming) {
    const match = seen.find((other) => samePlant(other, plant));
    if (match) {
      skipped.push({ plant, match });
      continue;
    }
    seen.push(plant);
    const taken = [...existing, ...added.map((entry) => entry.plant)];
    const free = !taken.some((other) => sameName(other.name, plant.name));
    const name = free ? plant.name : suffixedName(plant.name, taken, "imported");
    added.push({ plant: { ...plant, name }, renamedFrom: free ? null : plant.name });
  }
  return { added, skipped };
}

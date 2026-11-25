// Saved plants: the stored shape, and converting it to and from the form. Pure: no DOM access,
// no storage. The shape is described in store.js.

export const NAME_MAX = 80;
export const NOTES_MAX = 2000;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === "string";

/** JSON with object keys sorted, so the same model always gives the same text. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    const entries = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Fingerprint of a whole model, wording included: 8 hex characters (FNV-1a over canonical JSON).
 * It identifies a model exactly; it is not a security measure.
 */
export function modelHash(model) {
  const text = canonicalJson(model);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * The form's values, which follow dimension and criterion order, keyed instead by dimension and
 * criterion key, so they still attach to the right criterion after one is renamed, added or removed.
 */
export function keyedAssessment(model, { scores, priorities }) {
  return {
    priorities: Object.fromEntries(model.dimensions.map((dimension, d) => [dimension.key, priorities[d]])),
    scores: Object.fromEntries(
      model.dimensions.map((dimension, d) => [
        dimension.key,
        Object.fromEntries(dimension.criteria.map((criterion, c) => [criterion.key, scores[d][c]])),
      ]),
    ),
  };
}

/**
 * A saved plant's values in the form's order for model. Scores and priorities the plant doesn't
 * have (a criterion added since it was saved) take the scale's midpoint and the middle priority,
 * and are listed in missing so the form can say so. Scores for criteria the model no longer has
 * are ignored.
 */
export function formFromPlant(model, plant) {
  const { min, max } = model.scale;
  const midpoint = Math.round((min + max) / 2);
  const levels = Object.keys(model.weights);
  const middleLevel = levels[Math.floor((levels.length - 1) / 2)];
  const missing = [];

  const scores = model.dimensions.map((dimension) =>
    dimension.criteria.map((criterion) => {
      const value = plant.scores[dimension.key]?.[criterion.key];
      if (Number.isInteger(value) && value >= min && value <= max) return value;
      missing.push({ dimension: dimension.name, criterion: criterion.name });
      return midpoint;
    }),
  );
  const priorities = model.dimensions.map((dimension) => {
    const level = plant.priorities[dimension.key];
    if (Object.hasOwn(model.weights, level)) return level;
    missing.push({ dimension: dimension.name, criterion: null });
    return middleLevel;
  });
  return { scores, priorities, missing };
}

/** Whether value has the stored plant shape. Says nothing about which model it fits. */
export function isStoredPlant(value) {
  return (
    isObject(value) &&
    isText(value.id) &&
    value.id !== "" &&
    isText(value.name) &&
    value.name.trim() !== "" &&
    isText(value.notes) &&
    isText(value.createdAt) &&
    isText(value.updatedAt) &&
    (value.exampleOf === null || isText(value.exampleOf)) &&
    isText(value.modelHash) &&
    isObject(value.priorities) &&
    Object.values(value.priorities).every(isText) &&
    isObject(value.scores) &&
    Object.values(value.scores).every(
      (criteria) => isObject(criteria) && Object.values(criteria).every((v) => Number.isFinite(v)),
    )
  );
}

export const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Why name can't be used for a plant, or null. otherPlants excludes the plant being renamed. */
export function nameProblem(name, otherPlants) {
  const trimmed = name.trim();
  if (trimmed === "") return "Give the plant a name.";
  if (trimmed.length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters or fewer.`;
  if (otherPlants.some((plant) => sameName(plant.name, trimmed)))
    return `A saved plant is already called “${trimmed}”. Choose another name.`;
  return null;
}

/** Why notes can't be saved, or null. */
export function notesProblem(notes) {
  if (notes.length > NOTES_MAX) return `Keep the notes to ${NOTES_MAX} characters or fewer.`;
  return null;
}

/** "Name (copy)", then "Name (copy 2)" and so on: the first not already taken, within NAME_MAX. */
export function copyName(name, plants) {
  return suffixedName(name, plants, "copy");
}

/** "Name (word)", then "Name (word 2)" and so on: the first not already taken, within NAME_MAX. */
export function suffixedName(name, plants, word) {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ` (${word})` : ` (${word} ${n})`;
    const candidate = name.trim().slice(0, NAME_MAX - suffix.length).trimEnd() + suffix;
    if (!plants.some((plant) => sameName(plant.name, candidate))) return candidate;
  }
}

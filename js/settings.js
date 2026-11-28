// The editable scoring model: what the Settings panel can change, the rules an edited model must
// meet, how two models differ, and how a saved plant stands against the model in use. Pure: no DOM
// access, no storage. DEFAULT_MODEL is never changed; edits are made to a copy.
//
// The panel edits a draft, which holds the editable values as typed:
//   { weights: { Low: "1", Med: "2", High: "3" },
//     bands: ["80", "60", "40"],
//     thresholds: { notYetBelow: "40", buyOverall: "60", buildOverall: "60", buildReadiness: "70" },
//     criteria: { [dimensionKey]: [{ key, name, anchors: { 1: "…", 3: "…", 5: "…" } }, …] } }
// bands holds where each verdict band starts, highest first, for every band but the lowest, which
// always starts at 0. Everything else in a model (the scale, the dimensions, band labels and wording,
// build-vs-buy wording) comes unchanged from the model the draft was made from.

import { CRITERIA_MAX, CRITERION_KEY, LABEL_MAX, TEXT_MAX, modelProblem, parseBackup } from "./backup.js";
import { DEFAULT_MODEL, PRESETS } from "./config.js";
import { assess } from "./model.js";
import { canonicalJson, formFromPlant, modelHash } from "./plants.js";
import { callLabel, listWithAnd } from "./report.js";

export const DEFAULT_HASH = modelHash(DEFAULT_MODEL);
export const WEIGHT_MAX = 100;
export const SCORE_MAX = 100; // dimension and overall scores run from 0 to 100

/** The build-vs-buy thresholds, in the order the panel shows them. */
export const THRESHOLD_NAMES = ["notYetBelow", "buyOverall", "buildOverall", "buildReadiness"];

const PILOT_TONE = "pilot";
const PREPARE_TONE = "prep";

const asText = (value) => (typeof value === "string" ? value : "");
const differs = (a, b) => canonicalJson(a) !== canonicalJson(b);
const criteriaCount = (n) => (n === 1 ? "1 criterion" : `${n} criteria`);

/** The scores a criterion's rubric describes: the scale's two ends and its midpoint (1, 3 and 5). */
export function anchorScores(scale) {
  return [scale.min, Math.round((scale.min + scale.max) / 2), scale.max];
}

/** Index of the band with this tone ("pilot", "prep"). */
export const bandIndex = (model, tone) => model.bands.findIndex((band) => band.tone === tone);
export const pilotIndex = (model) => bandIndex(model, PILOT_TONE);
export const prepareIndex = (model) => bandIndex(model, PREPARE_TONE);

/** "958c90d6, the tool's default" or "a1b2c3d4, edited". */
export function versionLabel(hash) {
  return hash === DEFAULT_HASH ? `${hash}, the tool's default` : `${hash}, edited`;
}

/** The editable values of model, as text, for the panel's form. */
export function draftFromModel(model) {
  const scores = anchorScores(model.scale);
  return {
    weights: Object.fromEntries(Object.entries(model.weights).map(([level, weight]) => [level, String(weight)])),
    bands: model.bands.slice(0, -1).map((band) => String(band.min)),
    thresholds: Object.fromEntries(THRESHOLD_NAMES.map((name) => [name, String(model.buildVsBuy.thresholds[name])])),
    criteria: Object.fromEntries(
      model.dimensions.map((dimension) => [
        dimension.key,
        dimension.criteria.map((criterion) => ({
          key: criterion.key,
          name: criterion.name,
          anchors: Object.fromEntries(scores.map((score) => [score, asText(criterion.anchors?.[score])])),
        })),
      ]),
    ),
  };
}

/** A new, empty criterion for the draft, with a key not in taken. */
export function blankCriterion(model, taken, random = randomHex) {
  return {
    key: newCriterionKey(taken, random),
    name: "",
    anchors: Object.fromEntries(anchorScores(model.scale).map((score) => [score, ""])),
  };
}

/**
 * A key for a new criterion: "c-" and 8 random hex characters, not in taken. A criterion removed
 * and then added again gets a new key, so scores saved for the old one never attach to it.
 */
export function newCriterionKey(taken, random = randomHex) {
  for (;;) {
    const key = `c-${random()}`;
    if (CRITERION_KEY.test(key) && !taken.includes(key)) return key;
  }
}

function randomHex() {
  return [...crypto.getRandomValues(new Uint8Array(4))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A number typed into a field: null if blank, NaN if it isn't a plain decimal number. */
function parseNumber(text) {
  const trimmed = asText(text).trim();
  if (trimmed === "") return null;
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(trimmed) ? Number(trimmed) : NaN;
}

/**
 * The model the draft describes, built on base (the model it was made from), and every problem
 * with it: { model, problems }. model is null unless problems is empty. Each problem is
 * { field, message }: field is the id of the input it is about (weight-Low, band-1,
 * bvb-notYetBelow, crit-<dimension>-<criterion>-name, crit-<dimension>-<criterion>-anchor-3, or
 * dim-<dimension> for the dimension as a whole), or null for the model as a whole. Each message
 * makes sense on its own, as it is also listed at the top of the form.
 */
export function modelFromDraft(base, draft) {
  const problems = [];
  const problem = (field, message) => problems.push({ field, message });
  const model = structuredClone(base);

  /** A whole number from min to max typed into field, or null (with a problem) if it isn't one. */
  function wholeNumber(text, field, { blank, range }, min, max) {
    const value = parseNumber(text);
    if (value === null) {
      problem(field, blank);
      return null;
    }
    if (!Number.isInteger(value) || value < min || value > max) {
      problem(field, range);
      return null;
    }
    return value;
  }

  // Priority weights: any number above 0.
  for (const level of Object.keys(base.weights)) {
    const field = `weight-${level}`;
    const value = parseNumber(draft.weights?.[level]);
    const what = `The weight for ${level} priority`;
    if (value === null) problem(field, `Enter a weight for ${level} priority.`);
    else if (Number.isNaN(value)) problem(field, `${what} must be a number, such as 2 or 1.5.`);
    else if (value <= 0) problem(field, `${what} must be more than 0.`);
    else if (value > WEIGHT_MAX) problem(field, `${what} must be ${WEIGHT_MAX} or less.`);
    else model.weights[level] = value;
  }

  // Verdict bands: whole numbers from 1 to 100, each band starting below the one above it.
  const starts = base.bands.slice(0, -1).map((band, i) => {
    const value = wholeNumber(
      draft.bands?.[i],
      `band-${i}`,
      {
        blank: `Enter where ${band.label} starts, a whole number from 1 to ${SCORE_MAX}.`,
        range: `${band.label} must start at a whole number from 1 to ${SCORE_MAX}.`,
      },
      1,
      SCORE_MAX,
    );
    if (value !== null) model.bands[i].min = value;
    return value;
  });
  starts.forEach((value, i) => {
    const higher = starts[i - 1];
    if (i === 0 || value === null || higher === null || higher === undefined) return;
    if (value >= higher) {
      problem(`band-${i}`, `${base.bands[i].label} must start below ${base.bands[i - 1].label}, which starts at ${higher}.`);
    }
  });

  // Build vs. buy: whole numbers from 0 to 100, in step with the bands (Aaron, 2026-11-27), so the
  // call never contradicts the verdict.
  const { outcomes, readinessKey } = base.buildVsBuy;
  const call = (key) => `“${callLabel(outcomes[key])}”`;
  const readinessName = base.dimensions.find((dimension) => dimension.key === readinessKey)?.name ?? readinessKey;
  const nouns = {
    notYetBelow: `the overall score below which ${call("notYet")} applies`,
    buyOverall: `the overall score where ${call("buy")} starts`,
    buildOverall: `the overall score ${call("build")} needs`,
    buildReadiness: `the ${readinessName} score ${call("build")} needs`,
  };
  const thresholds = Object.fromEntries(
    THRESHOLD_NAMES.map((name) => {
      const noun = nouns[name];
      const value = wholeNumber(
        draft.thresholds?.[name],
        `bvb-${name}`,
        {
          blank: `Enter ${noun}, a whole number from 0 to ${SCORE_MAX}.`,
          range: `${noun.charAt(0).toUpperCase()}${noun.slice(1)} must be a whole number from 0 to ${SCORE_MAX}.`,
        },
        0,
        SCORE_MAX,
      );
      if (value !== null) model.buildVsBuy.thresholds[name] = value;
      return [name, value];
    }),
  );
  const pilot = pilotIndex(base);
  const prepare = prepareIndex(base);
  const pilotStart = starts[pilot] ?? null;
  const prepareStart = starts[prepare] ?? null;
  const pilotLabel = base.bands[pilot]?.label;
  const prepareLabel = base.bands[prepare]?.label;
  const inStep = "so the call never contradicts the verdict";
  if (prepareStart !== null && thresholds.notYetBelow !== null && thresholds.notYetBelow !== prepareStart) {
    problem("bvb-notYetBelow", `${call("notYet")} must apply below ${prepareStart}, where ${prepareLabel} starts, ${inStep}.`);
  }
  if (pilotStart !== null && thresholds.buyOverall !== null && thresholds.buyOverall !== pilotStart) {
    problem("bvb-buyOverall", `${call("buy")} must start at ${pilotStart}, where ${pilotLabel} starts, ${inStep}.`);
  }
  if (pilotStart !== null && thresholds.buildOverall !== null && thresholds.buildOverall < pilotStart) {
    problem(
      "bvb-buildOverall",
      `${call("build")} must need an overall score of at least ${pilotStart}, where ${pilotLabel} starts, ${inStep}.`,
    );
  }

  // Criteria: 1 to CRITERIA_MAX per dimension, each with a name and rubric text for 1, 3 and 5.
  const scores = anchorScores(base.scale);
  model.dimensions = base.dimensions.map((dimension) => {
    const list = Array.isArray(draft.criteria?.[dimension.key]) ? draft.criteria[dimension.key] : [];
    if (list.length === 0) problem(`dim-${dimension.key}`, `${dimension.name} needs at least one criterion.`);
    if (list.length > CRITERIA_MAX) {
      problem(`dim-${dimension.key}`, `${dimension.name} can have at most ${CRITERIA_MAX} criteria.`);
    }
    const keys = new Set();
    const names = new Set();
    const criteria = list.map((entry, c) => {
      const where = `${dimension.name}, criterion ${c + 1}`;
      const key = asText(entry?.key);
      const field = `crit-${dimension.key}-${key}`;
      if (!CRITERION_KEY.test(key) || keys.has(key)) {
        problem(`dim-${dimension.key}`, `${where} has no key of its own. Remove it and add it again.`);
      }
      keys.add(key);

      const name = asText(entry?.name).trim();
      if (name === "") problem(`${field}-name`, `${where}: enter a name.`);
      else if (name.length > LABEL_MAX) problem(`${field}-name`, `${where}: keep the name to ${LABEL_MAX} characters or fewer.`);
      else if (names.has(name.toLowerCase())) {
        problem(`${field}-name`, `${where}: another criterion in ${dimension.name} already has this name.`);
      }
      names.add(name.toLowerCase());

      // Anchors and any other fields the base model has for this criterion are kept as they were.
      const before = dimension.criteria.find((criterion) => criterion.key === key);
      const anchors = { ...(before?.anchors ?? {}) };
      for (const score of scores) {
        const text = asText(entry?.anchors?.[score]).trim();
        if (text === "") problem(`${field}-anchor-${score}`, `${where}: describe a plant that scores ${score}.`);
        else if (text.length > TEXT_MAX) {
          problem(`${field}-anchor-${score}`, `${where}: keep the text for a score of ${score} to ${TEXT_MAX.toLocaleString("en-US")} characters or fewer.`);
        }
        anchors[score] = text;
      }
      return { ...(before ?? {}), key, name, anchors };
    });
    return { ...dimension, criteria };
  });

  if (problems.length === 0) {
    const structural = modelProblem(model, DEFAULT_MODEL);
    if (structural) problem(null, `The model ${structural}`);
  }
  return { model: problems.length ? null : model, problems };
}

/**
 * Every rule the Settings panel holds a model to, checked on a whole model (one stored in this
 * browser or read from a file): [] if it meets them all, else problems as modelFromDraft() gives.
 */
export function settingsProblems(model) {
  const structural = modelProblem(model, DEFAULT_MODEL);
  if (structural) return [{ field: null, message: `The model ${structural}` }];
  const tones = DEFAULT_MODEL.bands.map((band) => band.tone);
  if (
    model.bands.length !== tones.length ||
    !model.bands.every((band, i) => band.tone === tones[i]) ||
    model.bands[model.bands.length - 1].min !== 0
  ) {
    return [{ field: null, message: "The model doesn't have this tool's four verdict bands, with the lowest starting at 0." }];
  }
  if (model.buildVsBuy.readinessKey !== DEFAULT_MODEL.buildVsBuy.readinessKey) {
    return [{ field: null, message: "The model doesn't base the build-vs-buy call on the dimension this tool uses." }];
  }
  return modelFromDraft(model, draftFromModel(model)).problems;
}

/**
 * The verdict bands as ranges, for example "Adopt & Scale (80+), Pilot (60–79), Prepare (40–59), and
 * Not Ready (<40)". bands is a model's bands, highest first.
 */
export function bandsSummary(bands) {
  const parts = bands.map((band, i) => {
    const higher = bands[i - 1];
    if (!higher) return `${band.label} (${band.min}+)`;
    if (i === bands.length - 1) return `${band.label} (<${higher.min})`;
    const top = higher.min - 1;
    return `${band.label} (${top === band.min ? band.min : `${band.min}–${top}`})`;
  });
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/**
 * What differs between two models, in plain words: { same, changes, affectsResults }. changes
 * lists them in a fixed order ("priority weights", "verdict bands", "build-vs-buy thresholds",
 * "1 criterion added to Risk & Governance", "criterion names or rubric text", …). affectsResults
 * is false when only wording differs, so the same scores give the same results.
 */
export function modelChanges(from, to) {
  const changes = [];
  let affectsResults = false;
  const add = (text, results) => {
    changes.push(text);
    if (results) affectsResults = true;
  };
  const withoutMin = (bands) => bands.map(({ min, ...rest }) => rest);

  if (differs(from.scale, to.scale)) add("the scoring scale", true);
  if (differs(from.weights, to.weights)) add("priority weights", true);
  if (differs(from.bands.map((band) => band.min), to.bands.map((band) => band.min))) add("verdict bands", true);
  if (
    differs(from.buildVsBuy.thresholds, to.buildVsBuy.thresholds) ||
    from.buildVsBuy.readinessKey !== to.buildVsBuy.readinessKey
  ) {
    add("build-vs-buy thresholds", true);
  }

  let criterionWording = false;
  let dimensionWording = false;
  let order = false;
  for (const dimension of to.dimensions) {
    const before = from.dimensions.find((candidate) => candidate.key === dimension.key);
    if (!before) {
      add(`the ${dimension.name} dimension`, true);
      continue;
    }
    if (before.name !== dimension.name || before.short !== dimension.short || before.sub !== dimension.sub) {
      dimensionWording = true;
    }
    const beforeKeys = before.criteria.map((criterion) => criterion.key);
    const afterKeys = dimension.criteria.map((criterion) => criterion.key);
    const added = afterKeys.filter((key) => !beforeKeys.includes(key)).length;
    const removed = beforeKeys.filter((key) => !afterKeys.includes(key)).length;
    if (added) add(`${criteriaCount(added)} added to ${dimension.name}`, true);
    if (removed) add(`${criteriaCount(removed)} removed from ${dimension.name}`, true);
    for (const criterion of dimension.criteria) {
      const old = before.criteria.find((candidate) => candidate.key === criterion.key);
      if (old && differs(old, criterion)) criterionWording = true;
    }
    const kept = (keys, others) => keys.filter((key) => others.includes(key));
    if (differs(kept(afterKeys, beforeKeys), kept(beforeKeys, afterKeys))) order = true;
  }
  if (criterionWording) add("criterion names or rubric text", false);
  if (dimensionWording) add("dimension wording", false);
  if (order) add("criterion order", false);
  if (differs(withoutMin(from.bands), withoutMin(to.bands))) add("verdict wording", false);
  if (differs(from.buildVsBuy.outcomes, to.buildVsBuy.outcomes)) add("build-vs-buy wording", false);

  const same = !differs(from, to);
  if (!same && changes.length === 0) add("other details", false);
  return { same, changes, affectsResults };
}

/** modelChanges() as a phrase: "verdict bands and priority weights", with a note if only wording. */
export function changesText({ changes, affectsResults }) {
  if (changes.length === 0) return "nothing";
  return `${listWithAnd(changes)}${affectsResults ? "" : " (wording only, so results are unaffected)"}`;
}

/**
 * How a saved plant (stored shape) stands against the current model. savedUnder is the stored copy
 * of the model it was saved under, or null if that copy is missing. Returns
 *   { form, now, onCurrent, savedHash, savedModelKnown, changes, then, resultsDiffer, gapDiffers,
 *     missing, ignored }
 * form and now are its values and result under the current model, as shown everywhere (Aaron,
 * 2026-11-27: saved plants are re-scored under the current model). then is its result under the
 * model it was saved under (with gapName, its biggest gap's name), and changes what differs since
 * (modelChanges()), both null on the current model or when the model isn't stored. resultsDiffer
 * says whether the overall score, verdict, build-vs-buy call or biggest gap differ between then and
 * now, and gapDiffers whether the biggest gap does. missing lists criteria (and
 * priorities) it has no saved value for, which take the middle setting; ignored lists saved scores
 * for criteria the current model doesn't have, which don't count.
 */
export function plantStanding(plant, current, savedUnder = null) {
  const form = formFromPlant(current, plant);
  const now = assess(current, form);
  const onCurrent = plant.modelHash === modelHash(current);

  const ignored = [];
  for (const dimension of current.dimensions) {
    const keys = new Set(dimension.criteria.map((criterion) => criterion.key));
    for (const key of Object.keys(plant.scores[dimension.key] ?? {})) {
      if (keys.has(key)) continue;
      const name =
        savedUnder?.dimensions
          .find((candidate) => candidate.key === dimension.key)
          ?.criteria.find((criterion) => criterion.key === key)?.name ?? key;
      ignored.push({ dimension: dimension.name, criterion: name });
    }
  }

  let then = null;
  let changes = null;
  let resultsDiffer = false;
  let gapDiffers = false;
  if (!onCurrent && savedUnder) {
    const thenResult = assess(savedUnder, formFromPlant(savedUnder, plant));
    then = { ...thenResult, gapName: savedUnder.dimensions[thenResult.gapIndex].name };
    changes = modelChanges(savedUnder, current);
    gapDiffers = savedUnder.dimensions[then.gapIndex].key !== current.dimensions[now.gapIndex].key;
    resultsDiffer =
      then.overall !== now.overall ||
      then.verdict.label !== now.verdict.label ||
      then.buildVsBuy.key !== now.buildVsBuy.key ||
      gapDiffers;
  }

  return {
    form,
    now,
    onCurrent,
    savedHash: plant.modelHash,
    savedModelKnown: savedUnder !== null,
    changes,
    then,
    resultsDiffer,
    gapDiffers,
    missing: form.missing,
    ignored,
  };
}

/** "“Data availability & quality”" or "the Strategic Fit priority", for missing and ignored lists. */
export function criterionNames(list) {
  return listWithAnd(list.map(({ dimension, criterion }) => (criterion ? `“${criterion}”` : `the ${dimension} priority`)));
}

/**
 * What a manager needs to know about a plant's standing (plantStanding()), as sentences: [] for a
 * plant saved under the current model with a value for everything. Shown beside it in the list and
 * the comparison.
 */
export function standingSentences(standing) {
  const sentences = [];
  if (!standing.onCurrent) {
    let text = `Saved under model version ${versionLabel(standing.savedHash)}.`;
    if (standing.changes) text += ` Changed since: ${changesText(standing.changes)}.`;
    else if (!standing.savedModelKnown) text += " That model isn't stored in this browser, so what changed is unknown.";
    sentences.push(text);
    if (standing.resultsDiffer) {
      const { then } = standing;
      const gap = standing.gapDiffers ? ` · biggest gap ${then.gapName}` : "";
      sentences.push(`When saved: ${then.overall} · ${then.verdict.label} · ${callLabel(then.buildVsBuy.text)}${gap}.`);
    }
  }
  const { missing, ignored } = standing;
  if (missing.length) {
    sentences.push(
      `No saved value for ${criterionNames(missing)}, so ${missing.length === 1 ? "it takes" : "they take"} the middle setting.`,
    );
  }
  if (ignored.length) {
    sentences.push(
      `${ignored.length === 1 ? "Its saved score" : "Its saved scores"} for ${criterionNames(ignored)} ${ignored.length === 1 ? "no longer counts" : "no longer count"}: the current model has no such criterion.`,
    );
  }
  return sentences;
}

/**
 * Reads a JSON export file to use its scoring model (the one it was exported with). The file is
 * checked as an import would check it, and its model must meet every Settings rule.
 * { ok: true, model, hash, exportedAt } or { ok: false, message }.
 */
export function readModelFile(text) {
  const parsed = parseBackup(text, { model: DEFAULT_MODEL, exampleKeys: Object.keys(PRESETS) });
  if (!parsed.ok) return parsed;
  const model = parsed.currentModel;
  const problems = settingsProblems(model);
  if (problems.length) {
    const more = problems.length > 1 ? ` It has ${problems.length - 1} other ${problems.length === 2 ? "problem" : "problems"} too.` : "";
    return { ok: false, message: `Its scoring model doesn't meet this tool's rules. ${problems[0].message}${more}` };
  }
  return { ok: true, model, hash: modelHash(model), exportedAt: parsed.exportedAt };
}

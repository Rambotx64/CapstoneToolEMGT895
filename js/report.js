// Wording for the printed report and the exports that is worked out from a result, not looked up.
// Pure: no DOM access. The scoring itself stays in model.js.

import { DEFAULT_MODEL } from "./config.js";
import { buildVsBuy } from "./model.js";

/**
 * The longest criterion name the printed report lists. The table's criterion column holds about 77
 * characters of capital letters on one line (88 in Title Case), so 60 leaves a margin; the longest
 * default name is 45.
 */
export const REPORT_NAME_MAX = 60;

/**
 * Whether the printed report leaves out the criterion rows, to stay within two pages (Aaron,
 * 2026-11-27): it does when any dimension has more criteria than the tool's default model gives it,
 * or any criterion name is longer than REPORT_NAME_MAX characters. A fixed rule on the model, not a
 * measurement of the page. Returns null when the rows are printed, else
 * { moreCriteria: [dimension names], longNames: count of names over the limit }.
 */
export function reportOmission(model) {
  const moreCriteria = model.dimensions
    .filter((dimension) => {
      const reference = DEFAULT_MODEL.dimensions.find((candidate) => candidate.key === dimension.key);
      return dimension.criteria.length > (reference?.criteria.length ?? 0);
    })
    .map((dimension) => dimension.name);
  const longNames = model.dimensions.flatMap((dimension) => dimension.criteria).filter((c) => c.name.length > REPORT_NAME_MAX).length;
  return moreCriteria.length || longNames ? { moreCriteria, longNames } : null;
}

/**
 * The report's sentence saying why the criterion rows are left out and where to find them. inCsv:
 * the scores shown are those of a saved plant, so its CSV export has them.
 */
export function omissionText({ moreCriteria, longNames }, { inCsv }) {
  const reasons = [];
  if (moreCriteria.length) reasons.push(`the scoring model has more criteria than the tool's default in ${listWithAnd(moreCriteria)}`);
  if (longNames) {
    reasons.push(`${longNames === 1 ? "a criterion name is" : `${longNames} criterion names are`} longer than ${REPORT_NAME_MAX} characters`);
  }
  const where = inCsv
    ? "They are in the plant's CSV export (Export and import, Download CSV)."
    : "Save the plant, then use Download CSV under Export and import to get them.";
  return `Criterion scores are left out of this report to keep it to two pages, because ${reasons.join(" and ")}. ${where}`;
}

/** What the printed report puts between the lines of a plant's notes. */
export const NOTES_SEPARATOR = " / ";

/**
 * A plant's notes as the printed report shows them (Aaron, 2026-11-27): one run of text, its lines
 * joined with NOTES_SEPARATOR, so notes written as many short lines can't push the report past two
 * pages. Blank lines are dropped and the spaces at the ends of each line trimmed; every other
 * character stays. Notes with no line break are returned exactly as they are. The stored notes,
 * the notes field, the CSV and the JSON keep their line breaks.
 */
export function joinedNotes(notes) {
  if (!/[\r\n]/.test(notes)) return notes;
  return notes
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(NOTES_SEPARATOR);
}

/** The call itself, without the explanation after the dash: "Lean buy", "Prepare, then buy". */
export const callLabel = (text) => text.split(" — ")[0];

/** The explanation after the dash, or "" if the text has none. */
export const callExplanation = (text) => text.split(" — ").slice(1).join(" — ");

/**
 * A score rounded for display, unless rounding would put it on the other side of threshold (69.6
 * against 70 shows as 69.9, not 70), so a sentence comparing the two never reads as false.
 */
export function shownAgainst(score, threshold) {
  const rounded = Math.round(score);
  if (score < threshold && rounded >= threshold) return (Math.floor(score * 10) / 10).toFixed(1);
  if (score >= threshold && rounded < threshold) return (Math.ceil(score * 10) / 10).toFixed(1);
  return String(rounded);
}

/** "a", "a and b", "a, b and c". */
export function listWithAnd(items) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Why buildVsBuy() made its call for this overall score and unrounded readiness score, in the
 * model's own thresholds. It calls buildVsBuy() itself, so the reason always matches the call.
 */
export function buildVsBuyReason(model, overall, readinessScore) {
  const { readinessKey, thresholds } = model.buildVsBuy;
  const { notYetBelow, buildReadiness, buildOverall, buyOverall } = thresholds;
  const readinessName = model.dimensions.find((dimension) => dimension.key === readinessKey).name;
  const readiness = shownAgainst(readinessScore, buildReadiness);
  const { key } = buildVsBuy(overall, readinessScore, model.buildVsBuy);

  // What leaning build needs that this plant doesn't have.
  const missing = [];
  if (readinessScore < buildReadiness) missing.push(`${readinessName} of ${buildReadiness} or more (it is ${readiness})`);
  if (overall < buildOverall) missing.push(`an overall score of ${buildOverall} or more`);
  const buildNeeds = missing.length ? ` Leaning build would need ${listWithAnd(missing)}.` : "";

  switch (key) {
    case "notYet":
      return `The overall score, ${overall}, is below ${notYetBelow}.`;
    case "build":
      return `The overall score, ${overall}, is ${buildOverall} or more, and ${readinessName} is ${readiness}, at least the ${buildReadiness} needed to lean build.`;
    case "buy":
      return `The overall score, ${overall}, is ${buyOverall} or more, where Lean buy starts.${buildNeeds}`;
    default:
      return `The overall score, ${overall}, is ${notYetBelow} or more but below ${buyOverall}, where Lean buy starts.${buildNeeds}`;
  }
}

/**
 * A plant name made safe for a file name: lowercase letters, digits and hyphens, at most 40
 * characters. Accents are dropped ("Planta Querétaro" → "planta-queretaro"); fallback if nothing is left.
 */
export function fileSlug(name, fallback = "plant") {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

/** "2026-11-25" for date in this computer's time zone, for file names. */
export function dateStamp(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Whole-number thresholds as ranges ("60–79"); anything else as "60 to under 79.5". */
function bandRange(band, higher) {
  if (!higher) return `${band.min} and above`;
  if (band.min <= 0) return `below ${higher.min}`;
  if (Number.isInteger(higher.min)) return `${band.min}–${higher.min - 1}`;
  return `${band.min} to under ${higher.min}`;
}

/**
 * How the model turns scores into results, in its own figures, for the report's method note:
 * an array of sentences.
 */
export function methodSentences(model) {
  const { min, max } = model.scale;
  const weights = Object.entries(model.weights).map(([level, weight]) => `${level} ${weight}`);
  const bands = model.bands.map((band, i) => `${band.label} ${bandRange(band, model.bands[i - 1])}`);
  const { readinessKey, thresholds, outcomes } = model.buildVsBuy;
  const readinessName = model.dimensions.find((dimension) => dimension.key === readinessKey).name;
  const label = (key) => `“${callLabel(outcomes[key])}”`;
  const count = ["no", "one", "two", "three", "four", "five", "six", "seven"][model.dimensions.length] ?? model.dimensions.length;
  return [
    `Each criterion is scored from ${min} (weak) to ${max} (strong). A dimension's score is the mean of its criteria, scaled to 0–100.`,
    `The overall score is the mean of the ${count} dimension scores weighted by priority (${listWithAnd(weights)}), rounded to a whole number.`,
    `Verdict bands: ${listWithAnd(bands)}.`,
    `Build vs. buy: ${label("notYet")} below ${thresholds.notYetBelow}; ${label("build")} at an overall score of ${thresholds.buildOverall} or more with ${readinessName} at ${thresholds.buildReadiness} or more; otherwise ${label("buy")} at ${thresholds.buyOverall} or more, and ${label("prepareThenBuy")} below that.`,
    "The biggest gap is the dimension with the most priority-weighted points missing, weight × (100 − score); a tie goes to the dimension listed first.",
  ];
}

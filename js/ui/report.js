// The printed report: a page of its own, hidden on screen and shown instead of the app when the
// browser prints (see the print styles in css/app.css). It reads in black and white and doesn't rely
// on background colors, which browsers leave out of prints by default.

import { modelHash } from "../plants.js";
import { buildVsBuyReason, callExplanation, callLabel, joinedNotes, methodSentences, omissionText, reportOmission } from "../report.js";
import { versionLabel } from "../settings.js";
import { el, svgEl } from "./dom.js";
import { createRadar } from "./radar.js";

const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const longDateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "short" });

const quoted = (text) => `“${text}”`;
const capitalized = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The report's title, status line and example-plant notice for what the scorecard shows (the
 * current() of saved.js). The notice is null for a plant that didn't start from an example.
 */
function describe({ plant, example, edited, typedName }, exampleName) {
  if (plant) {
    const from = plant.exampleOf ? exampleName(plant.exampleOf) : null;
    if (!edited) {
      return {
        title: plant.name,
        status: "Saved plant.",
        savedAt: plant.updatedAt,
        notice: from && `Example plant, not real data. Saved unchanged from the example plant ${quoted(from)}.`,
      };
    }
    return {
      title: plant.name,
      status: "Saved plant with unsaved changes: the scores below include changes made since it was saved.",
      savedAt: plant.updatedAt,
      notice: from && `The scores started from the example plant ${quoted(from)}, which is not real data, and were then changed.`,
    };
  }
  if (example && !edited) {
    return {
      title: exampleName(example),
      status: "One of the example plants that come with the tool.",
      savedAt: null,
      notice: "Example plant, not real data. Its figures show how the tool works; they don't describe a real plant.",
    };
  }
  return {
    title: typedName || "Unsaved assessment",
    status: "Not saved.",
    savedAt: null,
    notice: example
      ? `The scores started from the example plant ${quoted(exampleName(example))}, which is not real data, and were then changed.`
      : null,
  };
}

/**
 * Builds the report inside container. exampleName(key) gives an example plant's display name.
 * Returns update({ form, result, showing, printedAt }): the form's values, their assess() result,
 * what the scorecard shows (saved.js current()) and when the report is printed; and
 * setModel(model), which rebuilds it for another model.
 */
export function createReport(container, model, exampleName) {
  let update = build(model, container, exampleName);
  return {
    update: (state) => update(state),
    setModel(next) {
      update = build(next, container, exampleName);
    },
  };
}

/** Builds the report for model; returns its update function. */
function build(model, container, exampleName) {
  container.replaceChildren();
  const versionText = `version ${versionLabel(modelHash(model))}`;

  const title = el("h1", { class: "report-title" });
  const status = el("p", { class: "report-status" });
  const printed = el("dd");
  const saved = el("dd");
  const savedUnder = el("dd");
  const savedUnderRow = el("div", { hidden: "" }, el("dt", {}, "Saved under model"), savedUnder);
  const notice = el("p", { class: "report-notice", hidden: "" });

  const overall = el("span", { class: "report-overall-num" });
  const verdict = el("span", { class: "report-verdict" });
  const verdictText = el("p");
  const call = el("span");
  const callText = el("p");
  const callWhy = el("p");
  const gap = el("span");
  const gapText = el("p");

  const radarSvg = svgEl("svg", { class: "radar", viewBox: "0 0 348 300", role: "img" });
  const radar = createRadar(radarSvg, model.dimensions);
  const table = el("table", { class: "report-table" });
  const omission = reportOmission(model); // null, or why the criterion rows are left out
  const omitted = el("p", { class: "report-omitted", hidden: "" });
  const notesText = el("p");
  const notes = el("section", { class: "report-notes", hidden: "" }, el("h2", {}, "Notes"), notesText);

  container.append(
    el(
      "header",
      { class: "report-head" },
      el("p", { class: "report-eyebrow" }, "AI Adoption Readiness Scorecard · EMGT 895 Capstone"),
      title,
      status,
      el(
        "dl",
        { class: "report-meta" },
        el("div", {}, el("dt", {}, "Printed"), printed),
        el("div", {}, el("dt", {}, "Saved"), saved),
        el("div", {}, el("dt", {}, "Scoring model"), el("dd", {}, versionText)),
        savedUnderRow,
      ),
    ),
    notice,
    el(
      "div",
      { class: "report-summary" },
      el(
        "div",
        { class: "report-findings" },
        el(
          "div",
          { class: "report-result" },
          el("p", { class: "report-overall" }, el("span", { class: "report-label" }, "Overall readiness"), overall, " / 100"),
          el("p", { class: "report-verdict-line" }, el("span", { class: "report-label" }, "Verdict"), verdict),
        ),
        verdictText,
        el("h2", {}, "Build vs. buy: ", call),
        callText,
        callWhy,
        el("h2", {}, "Biggest gap to close: ", gap),
        gapText,
      ),
      el(
        "figure",
        { class: "report-radar" },
        radarSvg,
        el("figcaption", {}, "Readiness by dimension, 0 at the centre to 100 at the edge. The table gives each score."),
      ),
    ),
    table,
    omitted,
    notes,
    el(
      "section",
      { class: "report-method" },
      el("h2", {}, "How the scores are computed"),
      el("p", {}, methodSentences(model).join(" ")),
      el(
        "p",
        {},
        `Results are worked out from the scores under scoring model ${versionText}. A different version code means the weights, thresholds, criteria or their wording differed.`,
      ),
    ),
  );

  /** The table of scores. Criterion rows are left out when reportOmission() says so, and omitted says why. */
  function drawTable(form, result, showing) {
    const { min, max } = model.scale;
    omitted.hidden = !omission;
    omitted.textContent = omission ? omissionText(omission, { inCsv: Boolean(showing.plant) && !showing.edited }) : "";
    const groups = model.dimensions.map((dimension, d) => {
      const priority = form.priorities[d];
      const heading = [`${d + 1}. ${dimension.name}`];
      if (d === result.gapIndex) heading.push(" ", el("span", { class: "report-tag" }, "Biggest gap"));
      return el(
        "tbody",
        {},
        el(
          "tr",
          { class: "report-dimension" },
          el("th", { scope: "row" }, ...heading),
          el("td", {}, `${priority} (weight ${model.weights[priority]})`),
          el("td", { class: "report-num" }, `${Math.round(result.dimensionScores[d])} / 100`),
        ),
        ...(omission
          ? []
          : dimension.criteria.map((criterion, c) =>
              el(
                "tr",
                { class: "report-criterion" },
                el("th", { scope: "row" }, criterion.name),
                el("td", {}),
                el("td", { class: "report-num" }, `${form.scores[d][c]} / ${max}`),
              ),
            )),
      );
    });
    table.replaceChildren(
      el(
        "caption",
        {},
        omission
          ? "Scores by dimension, out of 100."
          : `Scores by dimension and criterion. Criteria are scored ${min} (weak) to ${max} (strong).`,
      ),
      el(
        "thead",
        {},
        el(
          "tr",
          {},
          el("th", { scope: "col" }, omission ? "Dimension" : "Dimension and criteria"),
          el("th", { scope: "col" }, "Priority"),
          el("th", { scope: "col", class: "report-num" }, "Score"),
        ),
      ),
      ...groups,
      el(
        "tbody",
        {},
        el(
          "tr",
          { class: "report-total" },
          el("th", { scope: "row" }, "Overall, weighted by priority"),
          el("td", {}),
          el("td", { class: "report-num" }, `${result.overall} / 100`),
        ),
      ),
    );
  }

  return function update({ form, result, showing, printedAt }) {
    const about = describe(showing, exampleName);
    title.textContent = about.title;
    status.textContent = about.status;
    printed.textContent = longDate.format(printedAt);
    saved.textContent = about.savedAt ? longDateTime.format(new Date(about.savedAt)) : "Not saved";
    notice.textContent = about.notice ?? "";
    notice.hidden = !about.notice;

    // A saved plant scored under another model is re-scored under the one above; one short line in
    // the header says which it was saved under. What changed between the models can be a long list,
    // so it is shown in the app's saved-plant list and comparison, not here, and the report keeps to
    // two pages.
    const standing = showing.plant?.standing;
    const otherModel = standing && !standing.onCurrent;
    savedUnderRow.hidden = !otherModel;
    if (otherModel) savedUnder.textContent = `version ${versionLabel(standing.savedHash)}`;

    overall.textContent = String(result.overall);
    verdict.textContent = result.verdict.label;
    verdictText.textContent = result.verdict.text;

    const readinessIndex = model.dimensions.findIndex((d) => d.key === model.buildVsBuy.readinessKey);
    call.textContent = callLabel(result.buildVsBuy.text);
    callText.textContent = capitalized(callExplanation(result.buildVsBuy.text));
    callWhy.replaceChildren(
      el("b", {}, "Why: "),
      buildVsBuyReason(model, result.overall, result.dimensionScores[readinessIndex]),
    );

    const gapDimension = model.dimensions[result.gapIndex];
    gap.textContent = gapDimension.name;
    gapText.textContent = `${Math.round(result.dimensionScores[result.gapIndex])} / 100 at ${result.gapPriority} priority. It has the most priority-weighted points missing of any dimension, so closing it would raise the overall score most.`;

    radarSvg.setAttribute(
      "aria-label",
      `Radar chart of readiness by dimension: ${model.dimensions
        .map((dimension, d) => `${dimension.name} ${Math.round(result.dimensionScores[d])}`)
        .join(", ")}.`,
    );
    radar.update(result.dimensionScores);
    drawTable(form, result, showing);

    // Line breaks are joined with " / " so notes of many short lines stay within two pages.
    notesText.textContent = showing.notes.trim() ? joinedNotes(showing.notes) : "";
    notes.hidden = !showing.notes.trim();
  };
}

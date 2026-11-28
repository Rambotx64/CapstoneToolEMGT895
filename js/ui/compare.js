// Side-by-side comparison of 2 to 4 saved plants: an overlaid radar and a table of results.

import { modelHash } from "../plants.js";
import { callLabel } from "../report.js";
import { standingSentences, versionLabel } from "../settings.js";
import { el, svgEl } from "./dom.js";
import { SERIES_STYLES, createComparisonRadar, seriesSwatch } from "./radar.js";

export const COMPARE_MIN = 2;
export const COMPARE_MAX = SERIES_STYLES.length;

const exampleTag = () => el("span", { class: "tag" }, "Example plant");
const quoted = (name) => `“${name}”`;

/** A plant's name with its line-and-marker sample, and its example label if it has one. */
function plantLabel(plant, n) {
  return el(
    "span",
    { class: "series-label" },
    seriesSwatch(SERIES_STYLES[n]),
    el(
      "span",
      { class: "series-text" },
      el("span", { class: "plant-name" }, plant.name),
      ...(plant.exampleOf ? [" ", exampleTag()] : []),
    ),
  );
}

function listNames(names) {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Builds the comparison inside container. Returns update(entries), where each entry is
 * { plant, form, result, standing }: the stored plant, its formFromPlant() values, their assess()
 * result and its plantStanding(), all under the current model; and setModel(model), after which
 * update() must be called with entries worked out under that model. The comparison shows when there
 * are 2 to 4.
 */
export function createComparison(container, model) {
  let current = model;
  const hint = el("p", { class: "hint" });
  const warning = el("div", { class: "model-warning", hidden: "" });
  const legend = el("ul", { class: "legend" });
  const radarSvg = svgEl("svg", { class: "radar", viewBox: "0 0 348 300", role: "img" });
  let radar = createComparisonRadar(radarSvg, current.dimensions);
  const table = el("table", { class: "compare-table" });
  const scroller = el("div", { class: "table-scroll", role: "region", "aria-labelledby": "compareCaption" }, table);
  const scrollHint = el("p", { class: "hint scroll-hint", hidden: "" }, "The table is wider than the screen: scroll it sideways to see every plant.");
  const body = el(
    "div",
    { class: "compare-body", hidden: "" },
    el("div", { class: "compare-chart" }, legend, radarSvg),
    el("div", { class: "compare-figures" }, scrollHint, scroller),
  );
  container.append(hint, warning, body);

  // The table scrolls sideways when it doesn't fit, and only then takes keyboard focus and shows
  // the hint. Checked when the space for it changes and when its contents do.
  function syncScrollFocus() {
    const scrolls = scroller.scrollWidth > scroller.clientWidth;
    if (scrolls) scroller.setAttribute("tabindex", "0");
    else scroller.removeAttribute("tabindex");
    scrollHint.hidden = !scrolls;
  }
  const resizes = new ResizeObserver(syncScrollFocus);
  resizes.observe(scroller);
  resizes.observe(table);

  function row(heading, cells, className) {
    return el("tr", className ? { class: className } : {}, el("th", { scope: "row" }, heading), ...cells);
  }

  function drawTable(entries) {
    const head = el(
      "tr",
      {},
      el("th", { scope: "col" }, "Dimension"),
      ...entries.map(({ plant }, n) => el("th", { scope: "col" }, plantLabel(plant, n))),
    );
    const dimensionRows = current.dimensions.map((dimension, d) =>
      row(
        dimension.name,
        entries.map(({ result, form }) =>
          el(
            "td",
            {},
            el("span", { class: "mono" }, String(Math.round(result.dimensionScores[d]))),
            el("span", { class: "priority" }, `${form.priorities[d]} priority`),
          ),
        ),
      ),
    );
    table.replaceChildren(
      el("caption", { id: "compareCaption" }, "Results for the selected plants, out of 100, under the current scoring model"),
      el("thead", {}, head),
      el(
        "tbody",
        {},
        ...dimensionRows,
        row(
          "Overall",
          entries.map(({ result }) => el("td", {}, el("b", { class: "mono" }, String(result.overall)))),
          "overall",
        ),
        row(
          "Verdict",
          entries.map(({ result }) =>
            el("td", {}, el("span", { class: "pill small", "data-tone": result.verdict.tone }, result.verdict.label)),
          ),
        ),
        row(
          "Build vs. buy",
          entries.map(({ result }) => el("td", {}, callLabel(result.buildVsBuy.text))),
        ),
        row(
          "Biggest gap",
          entries.map(({ result }) => el("td", {}, current.dimensions[result.gapIndex].name)),
        ),
        row(
          "Saved under model",
          entries.map(({ standing }) =>
            el(
              "td",
              {},
              el("span", { class: "mono" }, standing.savedHash),
              el(
                "span",
                { class: standing.onCurrent ? "priority" : "priority model-different" },
                standing.onCurrent ? "The current model" : "Different model",
              ),
            ),
          ),
        ),
      ),
    );
  }

  /** The warning above the figures when any plant was saved under another model or lacks a value. */
  function drawWarning(entries) {
    const flagged = entries.filter(({ standing }) => standingSentences(standing).length);
    warning.hidden = flagged.length === 0;
    if (!flagged.length) {
      warning.replaceChildren();
      return;
    }
    const other = flagged.filter(({ standing }) => !standing.onCurrent).length;
    const lead = other
      ? `${other === 1 ? "One plant was" : `${other} plants were`} saved under a different scoring model. Every result here is worked out under the current model, version ${versionLabel(modelHash(current))}, but ${other === 1 ? "its scores were" : "their scores were"} entered under other rules. Load a plant and save its changes to record it under the current model.`
      : "Some plants don't have a saved value for every criterion.";
    warning.replaceChildren(
      el("p", {}, el("b", {}, other ? "Scoring models differ. " : "Missing values. "), lead),
      el(
        "ul",
        {},
        ...flagged.map(({ plant, standing }) =>
          el("li", {}, el("span", { class: "plant-name" }, quoted(plant.name)), ": ", standingSentences(standing).join(" ")),
        ),
      ),
    );
  }

  function update(entries) {
    const count = entries.length;
    if (count < COMPARE_MIN) {
      hint.textContent =
        count === 0
          ? `Tick ${COMPARE_MIN} to ${COMPARE_MAX} saved plants above to compare them side by side.`
          : `Tick at least one more saved plant to compare (up to ${COMPARE_MAX}).`;
      body.hidden = true;
      warning.hidden = true;
      return;
    }
    hint.textContent = `Comparing ${count} plants. Each has its own line pattern and marker shape on the chart.`;
    body.hidden = false;

    legend.replaceChildren(...entries.map(({ plant }, n) => el("li", {}, plantLabel(plant, n))));
    const names = entries.map(({ plant }) => plant.name);
    radarSvg.setAttribute(
      "aria-label",
      `Radar chart comparing ${listNames(names)} across the five dimensions. The table gives the same scores.`,
    );
    radar.update(entries.map(({ result }) => result.dimensionScores));
    drawWarning(entries);
    drawTable(entries);
    syncScrollFocus();
  }

  return {
    update,
    setModel(next) {
      current = next;
      radarSvg.replaceChildren();
      radar = createComparisonRadar(radarSvg, current.dimensions);
    },
  };
}

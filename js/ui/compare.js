// Side-by-side comparison of 2 to 4 saved plants: an overlaid radar and a table of results.

import { el, svgEl } from "./dom.js";
import { SERIES_STYLES, createComparisonRadar, seriesSwatch } from "./radar.js";

export const COMPARE_MIN = 2;
export const COMPARE_MAX = SERIES_STYLES.length;

/** The call itself, without the explanation after the dash: "Lean buy", "Prepare, then buy". */
const shortCall = (text) => text.split(" — ")[0];

const exampleTag = () => el("span", { class: "tag" }, "Example plant");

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
 * { plant, form, result }: the stored plant, its formFromPlant() values and their assess() result.
 * The comparison shows when there are 2 to 4.
 */
export function createComparison(container, model) {
  const hint = el("p", { class: "hint" });
  const legend = el("ul", { class: "legend" });
  const radarSvg = svgEl("svg", { class: "radar", viewBox: "0 0 348 300", role: "img" });
  const radar = createComparisonRadar(radarSvg, model.dimensions);
  const table = el("table", { class: "compare-table" });
  const scroller = el("div", { class: "table-scroll", role: "region", "aria-labelledby": "compareCaption" }, table);
  const scrollHint = el("p", { class: "hint scroll-hint", hidden: "" }, "The table is wider than the screen: scroll it sideways to see every plant.");
  const body = el(
    "div",
    { class: "compare-body", hidden: "" },
    el("div", { class: "compare-chart" }, legend, radarSvg),
    el("div", { class: "compare-figures" }, scrollHint, scroller),
  );
  container.append(hint, body);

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
    const dimensionRows = model.dimensions.map((dimension, d) =>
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
      el("caption", { id: "compareCaption" }, "Results for the selected plants, out of 100"),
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
          entries.map(({ result }) => el("td", {}, shortCall(result.buildVsBuy.text))),
        ),
        row(
          "Biggest gap",
          entries.map(({ result }) => el("td", {}, model.dimensions[result.gapIndex].name)),
        ),
      ),
    );
  }

  return {
    update(entries) {
      const count = entries.length;
      if (count < COMPARE_MIN) {
        hint.textContent =
          count === 0
            ? `Tick ${COMPARE_MIN} to ${COMPARE_MAX} saved plants above to compare them side by side.`
            : `Tick at least one more saved plant to compare (up to ${COMPARE_MAX}).`;
        body.hidden = true;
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
      drawTable(entries);
      syncScrollFocus();
    },
  };
}

// The results column: verdict gauge, build-vs-buy call, biggest gap, radar and bars.

import { el } from "./dom.js";
import { createRadar } from "./radar.js";

const GAUGE_LENGTH = 2 * Math.PI * 52; // circumference of the r=52 gauge circle in index.html

/**
 * Wires up the static result markup. Returns update(result) for assess() output, and
 * setModel(model), which redraws the radar and bars for another model.
 */
export function createResults(model) {
  const byId = (id) => document.getElementById(id);
  const gaugeArc = byId("gaugeArc");
  const overallNum = byId("overallNum");
  const pill = byId("verdictPill");
  const verdictText = byId("verdictText");
  const bvbText = byId("bvbText");
  const gapText = byId("gapText");
  const radarSvg = byId("radar");
  const barList = byId("bars");

  let current = model;
  let radar = null;
  let bars = [];

  function build() {
    radarSvg.replaceChildren();
    radar = createRadar(radarSvg, current.dimensions);
    barList.replaceChildren();
    bars = current.dimensions.map((dimension) => {
      const fill = el("div", { class: "fill", style: "width:0%" });
      const value = el("span", { class: "bv mono" }, "0");
      barList.append(
        el(
          "div",
          { class: "bar" },
          el("span", { class: "bl" }, dimension.short),
          el("div", { class: "track" }, fill),
          value,
        ),
      );
      return { fill, value };
    });
  }

  build();

  return {
    update({ dimensionScores, overall, verdict, buildVsBuy, gapIndex, gapPriority }) {
      const color = `var(--${verdict.tone})`;

      gaugeArc.style.strokeDashoffset = (GAUGE_LENGTH * (1 - overall / 100)).toFixed(1);
      gaugeArc.setAttribute("stroke", color);
      overallNum.textContent = overall;
      pill.textContent = verdict.label;
      pill.dataset.tone = verdict.tone;
      pill.style.background = color;
      verdictText.textContent = verdict.text;
      bvbText.textContent = buildVsBuy.text;

      // The priority is shown because the biggest gap is not always the lowest score.
      const gap = current.dimensions[gapIndex];
      gapText.textContent = `${gap.name} (${Math.round(dimensionScores[gapIndex])}/100, ${gapPriority} priority) — the dimension holding the decision back.`;

      radar.update(dimensionScores);
      dimensionScores.forEach((score, i) => {
        bars[i].fill.style.width = `${score}%`;
        bars[i].value.textContent = Math.round(score);
      });
    },
    setModel(next) {
      current = next;
      build();
    },
  };
}

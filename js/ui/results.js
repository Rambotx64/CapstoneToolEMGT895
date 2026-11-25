// The results column: verdict gauge, build-vs-buy call, biggest gap, radar and bars.

import { el } from "./dom.js";
import { createRadar } from "./radar.js";

const GAUGE_LENGTH = 2 * Math.PI * 52; // circumference of the r=52 gauge circle in index.html

/** Wires up the static result markup and returns update(result) for assess() output. */
export function createResults(model) {
  const byId = (id) => document.getElementById(id);
  const gaugeArc = byId("gaugeArc");
  const overallNum = byId("overallNum");
  const pill = byId("verdictPill");
  const verdictText = byId("verdictText");
  const bvbText = byId("bvbText");
  const gapText = byId("gapText");
  const radar = createRadar(byId("radar"), model.dimensions);

  const bars = model.dimensions.map((dimension) => {
    const fill = el("div", { class: "fill", style: "width:0%" });
    const value = el("span", { class: "bv mono" }, "0");
    byId("bars").append(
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
      const gap = model.dimensions[gapIndex];
      gapText.textContent = `${gap.name} (${Math.round(dimensionScores[gapIndex])}/100, ${gapPriority} priority) — the dimension holding the decision back.`;

      radar.update(dimensionScores);
      dimensionScores.forEach((score, i) => {
        bars[i].fill.style.width = `${score}%`;
        bars[i].value.textContent = Math.round(score);
      });
    },
  };
}

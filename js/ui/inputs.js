// The scoring form: one card per dimension, with a priority menu and a slider per criterion.

import { el } from "./dom.js";
import { addGuide, howToScorePanel } from "./guidance.js";

const STARTING_SCORE = 3;

/**
 * Builds the form inside container. onEdit runs whenever the manager changes a value.
 * Returns read() and write(plant), where plant is { scores: number[][], priorities: string[] }.
 */
export function createInputs(container, model, onEdit) {
  const prioritySelects = [];
  const criteria = []; // criteria[dimension][criterion] = { slider, readout }

  model.dimensions.forEach((dimension, d) => {
    const selectId = `wt-${dimension.key}`;
    const select = el(
      "select",
      { id: selectId },
      ...Object.keys(model.weights).map((level) => el("option", { value: level }, level)),
    );
    select.addEventListener("change", onEdit);
    prioritySelects.push(select);

    const card = el(
      "div",
      { class: "dim" },
      el(
        "div",
        { class: "dim-head" },
        el("div", { class: "dim-num" }, String(d + 1)),
        el("h3", {}, dimension.name),
        el("div", { class: "wt" }, el("label", { for: selectId }, "Priority"), select),
      ),
      el("p", { class: "dim-sub" }, dimension.sub),
      howToScorePanel(dimension),
    );

    criteria.push(
      dimension.criteria.map(({ name, anchors }, c) => {
        const slider = el("input", {
          type: "range",
          min: model.scale.min,
          max: model.scale.max,
          step: 1,
          value: STARTING_SCORE,
          "aria-label": name,
        });
        const readout = el("span", { class: "val" }, String(STARTING_SCORE));
        slider.addEventListener("input", () => {
          readout.textContent = slider.value;
          onEdit();
        });
        const label = el("span", { class: "cname" }, name);
        const row = el("div", { class: "crit" }, label, slider, readout);
        addGuide({ row, name: label, slider, anchors, id: `guide-${dimension.key}-${c}` });
        card.append(row);
        return { slider, readout };
      }),
    );

    container.append(card);
  });

  return {
    read() {
      return {
        scores: criteria.map((rows) => rows.map(({ slider }) => Number(slider.value))),
        priorities: prioritySelects.map((select) => select.value),
      };
    },
    write(plant) {
      criteria.forEach((rows, d) =>
        rows.forEach(({ slider, readout }, c) => {
          slider.value = plant.scores[d][c];
          readout.textContent = plant.scores[d][c];
        }),
      );
      prioritySelects.forEach((select, d) => {
        select.value = plant.priorities[d];
      });
    },
  };
}

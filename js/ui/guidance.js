// Scoring guidance: each criterion's anchors, shown beside its slider on hover or keyboard
// focus, and together in the dimension's "How to score" panel.

import { el } from "./dom.js";

// Long enough that moving the pointer across the form doesn't flash every box.
const HOVER_DELAY_MS = 250;

// Matches .guide in app.css: in a narrow window the box spans the whole row, so it covers the
// sliders above.
const boxSpansRow = window.matchMedia("(max-width:640px)");

const screenReaderText = (text) => el("span", { class: "sr-only" }, text);

/**
 * One criterion's anchors, lowest score first. The screen-reader text spells out the spaces and
 * colon because a slider's description is read from its box while that is hidden, as one run of text.
 */
function anchorList(anchors) {
  return el(
    "dl",
    { class: "anchors" },
    ...Object.entries(anchors).map(([score, text]) =>
      el(
        "div",
        {},
        el("dt", {}, screenReaderText(" Score "), score, screenReaderText(": ")),
        el("dd", {}, text),
      ),
    ),
  );
}

/** The expandable "How to score" panel for one dimension. */
export function howToScorePanel(dimension) {
  return el(
    "details",
    { class: "howto" },
    el("summary", {}, "How to score", screenReaderText(` ${dimension.name}`)),
    el(
      "div",
      { class: "howto-body" },
      el(
        "p",
        {},
        "Choose the description closest to the plant today. Use 2 or 4 when it falls between two descriptions.",
      ),
      ...dimension.criteria.flatMap(({ name, anchors }) => [
        el("h4", {}, name),
        anchorList(anchors),
      ]),
    ),
  );
}

/**
 * Adds a box with the criterion's anchors to its row. It opens when the pointer rests on the row and
 * stays until the pointer leaves the row and the box. Keyboard focus on the slider also opens it,
 * until focus leaves. Escape dismisses it. Where the box covers other sliders, only resting on the
 * criterion's name opens it, so the pointer can go from slider to slider. Touch never opens it; the
 * panel serves touch users.
 */
export function addGuide({ row, name, slider, anchors, id }) {
  const box = el("div", { class: "guide", id, role: "tooltip", hidden: "" }, anchorList(anchors));
  row.append(box);
  slider.setAttribute("aria-describedby", id);

  let hovered = false;
  let focused = false;
  let dismissed = false; // by Escape, until the pointer or focus comes back
  let hoverTimer;

  function update() {
    const open = (hovered || focused) && !dismissed;
    if (open === !box.hidden) return;
    box.hidden = !open;
    if (open) {
      placeBox(row, box);
      document.addEventListener("keydown", onKeydown);
    } else {
      document.removeEventListener("keydown", onKeydown);
    }
  }

  function onKeydown(event) {
    if (event.key !== "Escape") return;
    dismissed = true;
    update();
  }

  for (const target of [row, name]) {
    const opensBox = () => target === (boxSpansRow.matches ? name : row);
    target.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch" || !opensBox()) return;
      hoverTimer = setTimeout(() => {
        hovered = true;
        dismissed = false;
        update();
      }, HOVER_DELAY_MS);
    });
    target.addEventListener("pointerleave", () => {
      if (opensBox()) clearTimeout(hoverTimer);
    });
  }
  row.addEventListener("pointerleave", () => {
    hovered = false;
    update();
  });
  slider.addEventListener("focus", () => {
    focused = slider.matches(":focus-visible");
    dismissed = false;
    update();
  });
  slider.addEventListener("blur", () => {
    focused = false;
    update();
  });
}

/** Above the row, clear of the criteria still to be scored, unless only below has room. */
function placeBox(row, box) {
  const { top, bottom } = row.getBoundingClientRect();
  const roomAbove = top;
  const roomBelow = window.innerHeight - bottom;
  const above = box.offsetHeight <= roomAbove || roomAbove >= roomBelow;
  box.dataset.side = above ? "above" : "below";
}

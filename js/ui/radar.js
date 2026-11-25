// Radar chart of the dimension scores.

import { svgEl } from "./dom.js";

const CENTER_X = 160;
const CENTER_Y = 148;
const RADIUS = 96;
const LABEL_OFFSET = 20;
const RINGS = [25, 50, 75, 100];

const px = (n) => n.toFixed(1);

/** Draws the grid and labels, and returns update(scores) with one 0–100 score per dimension. */
export function createRadar(svg, dimensions) {
  const count = dimensions.length;

  function point(i, radius) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    return [CENTER_X + Math.cos(angle) * radius, CENTER_Y + Math.sin(angle) * radius];
  }
  const polygonPoints = (radii) =>
    radii.map((radius, i) => point(i, radius).map(px).join(",")).join(" ");

  for (const ring of RINGS) {
    const outline = svgEl("polygon", {
      points: polygonPoints(dimensions.map(() => (RADIUS * ring) / 100)),
      fill: "none",
      stroke: "var(--line2)",
      "stroke-width": 1,
    });
    if (ring !== 100) outline.setAttribute("opacity", "0.55");
    svg.append(outline);
  }

  dimensions.forEach((_, i) => {
    const [x, y] = point(i, RADIUS);
    svg.append(
      svgEl("line", {
        x1: CENTER_X,
        y1: CENTER_Y,
        x2: px(x),
        y2: px(y),
        stroke: "var(--line2)",
        "stroke-width": 1,
        opacity: "0.55",
      }),
    );
  });

  dimensions.forEach((dimension, i) => {
    const [x, y] = point(i, RADIUS + LABEL_OFFSET);
    let anchor = "middle";
    if (x > CENTER_X + 6) anchor = "start";
    else if (x < CENTER_X - 6) anchor = "end";
    let dy = "0.35em";
    if (y < CENTER_Y - 6) dy = "0";
    else if (y > CENTER_Y + 6) dy = "0.7em";
    svg.append(svgEl("text", { x: px(x), y: px(y), "text-anchor": anchor, dy }, dimension.short));
  });

  const shape = svgEl("polygon", {
    points: "",
    fill: "var(--brand)",
    "fill-opacity": "0.22",
    stroke: "var(--brand)",
    "stroke-width": 2,
    "stroke-linejoin": "round",
  });
  const dots = svgEl("g");
  svg.append(shape, dots);

  return {
    update(scores) {
      const radii = scores.map((score) => (RADIUS * score) / 100);
      shape.setAttribute("points", polygonPoints(radii));
      dots.replaceChildren(
        ...radii.map((radius, i) => {
          const [x, y] = point(i, radius);
          return svgEl("circle", {
            cx: px(x),
            cy: px(y),
            r: "3.3",
            fill: "var(--brand)",
            stroke: "var(--surface)",
            "stroke-width": "1.5",
          });
        }),
      );
    },
  };
}

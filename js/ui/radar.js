// Radar charts of the dimension scores: one plant in the results, or several overlaid in a comparison.

import { svgEl } from "./dom.js";

const CENTER_X = 160;
const CENTER_Y = 148;
const RADIUS = 96;
const LABEL_OFFSET = 20;
const RINGS = [25, 50, 75, 100];

const px = (n) => n.toFixed(1);

/**
 * How each plant in a comparison is drawn. Line pattern and marker shape differ as well as color,
 * so plants can be told apart without color. The colors are tokens in css/app.css.
 */
export const SERIES_STYLES = [
  { color: "var(--series1)", dash: null, marker: "circle" },
  { color: "var(--series2)", dash: "7 4", marker: "square" },
  { color: "var(--series3)", dash: "2 3", marker: "triangle" },
  { color: "var(--series4)", dash: "10 3 2 3", marker: "diamond" },
];

/** A marker of the given shape centred on (x, y); size is about its radius. */
function marker(shape, x, y, size, attributes) {
  const points = (corners) => corners.map(([dx, dy]) => `${px(x + dx)},${px(y + dy)}`).join(" ");
  switch (shape) {
    case "square":
      return svgEl("rect", { x: px(x - size), y: px(y - size), width: px(2 * size), height: px(2 * size), ...attributes });
    case "triangle": {
      const s = size * 1.3;
      return svgEl("polygon", { points: points([[0, -s], [s, s * 0.8], [-s, s * 0.8]]), ...attributes });
    }
    case "diamond": {
      const s = size * 1.35;
      return svgEl("polygon", { points: points([[0, -s], [s, 0], [0, s], [-s, 0]]), ...attributes });
    }
    default:
      return svgEl("circle", { cx: px(x), cy: px(y), r: px(size), ...attributes });
  }
}

/** A small line-and-marker sample of a series style, for legends and table headings. */
export function seriesSwatch(style) {
  return svgEl(
    "svg",
    { class: "swatch", viewBox: "0 0 34 14", width: 34, height: 14, "aria-hidden": "true", focusable: "false" },
    svgEl("line", {
      x1: 1,
      y1: 7,
      x2: 33,
      y2: 7,
      stroke: style.color,
      "stroke-width": 2.25,
      ...(style.dash ? { "stroke-dasharray": style.dash } : {}),
    }),
    marker(style.marker, 17, 7, 3.6, { fill: style.color, stroke: "var(--surface)", "stroke-width": 1.2 }),
  );
}

/** Draws the rings, spokes and dimension labels; returns point(i, radius) for dimension i. */
function drawFrame(svg, dimensions) {
  const count = dimensions.length;

  function point(i, radius) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    return [CENTER_X + Math.cos(angle) * radius, CENTER_Y + Math.sin(angle) * radius];
  }

  for (const ring of RINGS) {
    const outline = svgEl("polygon", {
      points: polygonPoints(point, dimensions.map(() => (RADIUS * ring) / 100)),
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

  return point;
}

function polygonPoints(point, radii) {
  return radii.map((radius, i) => point(i, radius).map(px).join(",")).join(" ");
}

const radiiOf = (scores) => scores.map((score) => (RADIUS * score) / 100);

/** One plant's radar. Returns update(scores) with one 0–100 score per dimension. */
export function createRadar(svg, dimensions) {
  const point = drawFrame(svg, dimensions);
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
      const radii = radiiOf(scores);
      shape.setAttribute("points", polygonPoints(point, radii));
      dots.replaceChildren(
        ...radii.map((radius, i) => {
          const [x, y] = point(i, radius);
          return marker("circle", x, y, 3.3, { fill: "var(--brand)", stroke: "var(--surface)", "stroke-width": "1.5" });
        }),
      );
    },
  };
}

/**
 * Several plants overlaid, each in its SERIES_STYLES style. Returns update(list), where list holds
 * each plant's dimension scores, in the order of SERIES_STYLES.
 */
export function createComparisonRadar(svg, dimensions) {
  const point = drawFrame(svg, dimensions);
  const shapes = svgEl("g");
  const markers = svgEl("g");
  svg.append(shapes, markers);

  return {
    update(list) {
      shapes.replaceChildren(
        ...list.map((scores, n) => {
          const style = SERIES_STYLES[n];
          return svgEl("polygon", {
            points: polygonPoints(point, radiiOf(scores)),
            fill: style.color,
            "fill-opacity": "0.06",
            stroke: style.color,
            "stroke-width": 2.25,
            "stroke-linejoin": "round",
            ...(style.dash ? { "stroke-dasharray": style.dash } : {}),
          });
        }),
      );
      markers.replaceChildren(
        ...list.flatMap((scores, n) => {
          const style = SERIES_STYLES[n];
          return radiiOf(scores).map((radius, i) => {
            const [x, y] = point(i, radius);
            return marker(style.marker, x, y, 3.6, { fill: style.color, stroke: "var(--surface)", "stroke-width": 1.2 });
          });
        }),
      );
    },
  };
}

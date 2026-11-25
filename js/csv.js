// CSV export of saved plants, one row per plant, for Excel and other spreadsheets. Pure: no DOM
// access. Plant names and notes are the manager's own text, so every text cell is quoted and any
// that a spreadsheet could run as a formula is neutralized.

import { assess } from "./model.js";
import { formFromPlant, modelHash } from "./plants.js";
import { callLabel } from "./report.js";

// A cell starting with one of these can be run as a formula when the file is opened (OWASP's list,
// plus the full-width forms some spreadsheets also accept).
const FORMULA_START = /^[=+\-@\t\r＝＋－＠]/;

/**
 * One cell. Numbers are written as they are. Text is always quoted, with quotes doubled (RFC 4180),
 * and a leading apostrophe added where it would otherwise start a formula, so the spreadsheet shows
 * it as text.
 */
export function csvCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/**
 * Rows of cells as a CSV file: CRLF line ends, and a byte-order mark so Excel reads the text as
 * UTF-8 (names, dashes and curly quotes would otherwise come out garbled).
 */
export function csvText(rows) {
  return `﻿${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

const pad = (n) => String(n).padStart(2, "0");

/** "2026-11-25 16:32" in this computer's time zone, a form spreadsheets read as a date and time. */
export function localTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const oneDecimal = (n) => Math.round(n * 10) / 10;

/**
 * The CSV for saved plants (stored shape, see store.js), with results worked out under model as the
 * app shows them. The scores are those the results use: a criterion a plant has no saved value for
 * takes the scale's midpoint, as when it is loaded. formatTime turns a stored ISO time into a cell.
 */
export function plantsCsv(model, plants, { formatTime = localTime } = {}) {
  const { min, max } = model.scale;
  const version = modelHash(model);
  const header = [
    "Plant",
    "Example plant (not real data)",
    "Notes",
    "Created",
    "Saved",
    "Overall score (0–100)",
    "Verdict",
    "Build vs. buy",
    "Biggest gap",
    ...model.dimensions.flatMap((dimension) => [
      `${dimension.name}: priority`,
      `${dimension.name}: weight`,
      `${dimension.name}: score (0–100)`,
    ]),
    ...model.dimensions.flatMap((dimension) =>
      dimension.criteria.map((criterion) => `${dimension.name}: ${criterion.name} (${min}–${max})`),
    ),
    "Model version",
    "Saved under model version",
  ];

  const rows = plants.map((plant) => {
    const form = formFromPlant(model, plant);
    const result = assess(model, form);
    return [
      plant.name,
      plant.exampleOf ? "Yes" : "No",
      plant.notes,
      formatTime(plant.createdAt),
      formatTime(plant.updatedAt),
      result.overall,
      result.verdict.label,
      callLabel(result.buildVsBuy.text),
      model.dimensions[result.gapIndex].name,
      ...model.dimensions.flatMap((_, d) => [
        form.priorities[d],
        model.weights[form.priorities[d]],
        oneDecimal(result.dimensionScores[d]),
      ]),
      ...form.scores.flat(),
      version,
      plant.modelHash,
    ];
  });

  return csvText([header, ...rows]);
}

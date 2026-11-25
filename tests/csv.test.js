import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_MODEL, PRESETS } from "../js/config.js";
import { csvCell, csvText, localTime, plantsCsv } from "../js/csv.js";
import { assess } from "../js/model.js";
import { keyedAssessment, modelHash } from "../js/plants.js";

/** A strict RFC 4180 reader, to check the export the way a spreadsheet reads it. */
function parseCsv(text) {
  assert.ok(text.startsWith("﻿"), "starts with a byte-order mark");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let i = 1;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 2;
        continue;
      }
      if (ch === '"') {
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      assert.equal(cell, "", "a quote only opens a cell");
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      assert.equal(text[i + 1], "\n", "rows end in CRLF");
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else {
      cell += ch;
    }
    i++;
  }
  assert.equal(quoted, false, "no cell is left open");
  assert.deepEqual(row, [], "the last row ends in CRLF");
  assert.equal(cell, "");
  return rows;
}

const utc = (iso) => iso.slice(0, 16).replace("T", " "); // a formatTime that doesn't depend on the time zone

function storedPlant(name, preset, extra = {}) {
  return {
    id: `id-${name}`,
    name,
    notes: "",
    createdAt: "2026-11-25T12:00:00.000Z",
    updatedAt: "2026-11-25T13:30:00.000Z",
    exampleOf: null,
    modelHash: modelHash(DEFAULT_MODEL),
    ...keyedAssessment(DEFAULT_MODEL, PRESETS[preset]),
    ...extra,
  };
}

describe("csvCell", () => {
  test("writes numbers as they are and quotes all text", () => {
    assert.equal(csvCell(55), "55");
    assert.equal(csvCell(41.7), "41.7");
    assert.equal(csvCell("Line 3"), '"Line 3"');
    assert.equal(csvCell(""), '""');
    assert.equal(csvCell(null), "");
    assert.equal(csvCell(Number.NaN), "");
  });

  test("doubles quotes and keeps commas and line breaks inside the quotes", () => {
    assert.equal(csvCell('Plant "A", line 2'), '"Plant ""A"", line 2"');
    assert.equal(csvCell("first\r\nsecond"), '"first\r\nsecond"');
  });

  for (const start of ["=", "+", "-", "@", "\t", "\r", "＝", "＋", "－", "＠"]) {
    test(`neutralizes text starting with ${JSON.stringify(start)}`, () => {
      const text = `${start}HYPERLINK("http://example.test","x")`;
      assert.equal(csvCell(text), `"'${text.replaceAll('"', '""')}"`);
    });
  }

  test("leaves those characters alone anywhere but the start", () => {
    assert.equal(csvCell("a=b+c-d@e"), '"a=b+c-d@e"');
    assert.equal(csvCell("Line 3 - north"), '"Line 3 - north"');
  });
});

describe("csvText", () => {
  test("has a byte-order mark and CRLF after every row", () => {
    assert.equal(csvText([["a", 1], ["b", 2]]), '﻿"a",1\r\n"b",2\r\n');
  });
});

describe("localTime", () => {
  test("gives a local date and time that spreadsheets read", () => {
    const local = new Date(2026, 10, 25, 9, 5);
    assert.equal(localTime(local.toISOString()), "2026-11-25 09:05");
    assert.equal(localTime("not a date"), "");
  });
});

describe("plantsCsv", () => {
  const plants = [
    storedPlant("Balanced", "balanced", { exampleOf: "balanced" }),
    storedPlant("Data-poor", "datapoor"),
    storedPlant("Ready", "ready", { notes: 'Rated by "QA", then reviewed\nby ops' }),
  ];
  const [header, ...rows] = parseCsv(plantsCsv(DEFAULT_MODEL, plants, { formatTime: utc }));
  const column = (name) => {
    const index = header.indexOf(name);
    assert.notEqual(index, -1, `has a ${name} column`);
    return rows.map((row) => row[index]);
  };

  test("has one row per plant, each as wide as the header", () => {
    const criteria = DEFAULT_MODEL.dimensions.reduce((n, dimension) => n + dimension.criteria.length, 0);
    assert.equal(header.length, 9 + 3 * DEFAULT_MODEL.dimensions.length + criteria + 2);
    assert.equal(rows.length, 3);
    for (const row of rows) assert.equal(row.length, header.length);
  });

  test("matches the example plants' overall scores and verdicts", () => {
    assert.deepEqual(column("Overall score (0–100)"), ["55", "35", "81"]);
    assert.deepEqual(column("Verdict"), ["Prepare", "Not Ready", "Adopt & Scale"]);
    assert.deepEqual(column("Build vs. buy"), ["Prepare, then buy", "Not yet", "Lean build / custom"]);
  });

  test("gives every figure the app shows, from the same model", () => {
    plants.forEach((plant, p) => {
      const preset = PRESETS[["balanced", "datapoor", "ready"][p]];
      const result = assess(DEFAULT_MODEL, preset);
      assert.equal(column("Biggest gap")[p], DEFAULT_MODEL.dimensions[result.gapIndex].name);
      DEFAULT_MODEL.dimensions.forEach((dimension, d) => {
        assert.equal(column(`${dimension.name}: priority`)[p], preset.priorities[d]);
        assert.equal(Number(column(`${dimension.name}: weight`)[p]), DEFAULT_MODEL.weights[preset.priorities[d]]);
        assert.equal(Number(column(`${dimension.name}: score (0–100)`)[p]), Math.round(result.dimensionScores[d] * 10) / 10);
        dimension.criteria.forEach((criterion, c) => {
          assert.equal(Number(column(`${dimension.name}: ${criterion.name} (1–5)`)[p]), preset.scores[d][c]);
        });
      });
    });
  });

  test("rebuilds the overall score from the weights and dimension scores", () => {
    rows.forEach((_, p) => {
      let weighted = 0;
      let total = 0;
      for (const dimension of DEFAULT_MODEL.dimensions) {
        const weight = Number(column(`${dimension.name}: weight`)[p]);
        weighted += weight * Number(column(`${dimension.name}: score (0–100)`)[p]);
        total += weight;
      }
      assert.equal(Math.round(weighted / total), Number(column("Overall score (0–100)")[p]));
    });
  });

  test("labels example plants, dates and model versions", () => {
    assert.deepEqual(column("Example plant (not real data)"), ["Yes", "No", "No"]);
    assert.deepEqual(column("Created"), Array(3).fill("2026-11-25 12:00"));
    assert.deepEqual(column("Saved"), Array(3).fill("2026-11-25 13:30"));
    assert.deepEqual(column("Model version"), Array(3).fill(modelHash(DEFAULT_MODEL)));
    assert.deepEqual(column("Saved under model version"), Array(3).fill(modelHash(DEFAULT_MODEL)));
  });

  test("keeps notes with quotes and line breaks intact", () => {
    assert.equal(column("Notes")[2], 'Rated by "QA", then reviewed\nby ops');
  });

  test("neutralizes formulas in names and notes", () => {
    const hostile = [
      storedPlant('=HYPERLINK("http://example.test","Open")', "balanced", { notes: "@SUM(1+1)" }),
      storedPlant("-2+3", "balanced", { notes: "+cmd|' /C calc'!A0" }),
    ];
    const [head, ...hostileRows] = parseCsv(plantsCsv(DEFAULT_MODEL, hostile, { formatTime: utc }));
    const cells = hostileRows.flatMap((row) => [row[head.indexOf("Plant")], row[head.indexOf("Notes")]]);
    assert.deepEqual(cells, [
      `'=HYPERLINK("http://example.test","Open")`,
      "'@SUM(1+1)",
      "'-2+3",
      "'+cmd|' /C calc'!A0",
    ]);
  });

  test("with no plants is just the header", () => {
    assert.equal(parseCsv(plantsCsv(DEFAULT_MODEL, [])).length, 1);
  });
});

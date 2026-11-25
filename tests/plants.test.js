import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_MODEL, PRESETS } from "../js/config.js";
import { assess } from "../js/model.js";
import {
  NAME_MAX,
  NOTES_MAX,
  copyName,
  formFromPlant,
  isStoredPlant,
  keyedAssessment,
  modelHash,
  nameProblem,
  notesProblem,
} from "../js/plants.js";

const clone = (value) => structuredClone(value);
const named = (...names) => names.map((name) => ({ name }));

function storedPlant(overrides = {}) {
  return {
    id: "a",
    name: "Line 3",
    notes: "",
    createdAt: "2026-11-25T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z",
    exampleOf: null,
    modelHash: modelHash(DEFAULT_MODEL),
    ...keyedAssessment(DEFAULT_MODEL, PRESETS.balanced),
    ...overrides,
  };
}

describe("criterion keys", () => {
  test("every criterion has a key, unique within its dimension", () => {
    for (const dimension of DEFAULT_MODEL.dimensions) {
      const keys = dimension.criteria.map((criterion) => criterion.key);
      assert.ok(keys.every((key) => typeof key === "string" && key !== ""), dimension.key);
      assert.equal(new Set(keys).size, keys.length, dimension.key);
    }
  });
});

describe("modelHash", () => {
  test("is 8 hex characters and the same for the same model", () => {
    assert.match(modelHash(DEFAULT_MODEL), /^[0-9a-f]{8}$/);
    assert.equal(modelHash(DEFAULT_MODEL), modelHash(clone(DEFAULT_MODEL)));
  });

  test("ignores the order of object keys", () => {
    const { scale, weights, ...rest } = DEFAULT_MODEL;
    assert.equal(modelHash({ ...rest, weights, scale }), modelHash(DEFAULT_MODEL));
  });

  test("changes when a threshold, a weight or any wording changes", () => {
    const base = modelHash(DEFAULT_MODEL);
    const threshold = clone(DEFAULT_MODEL);
    threshold.bands[1].min = 61;
    const weight = clone(DEFAULT_MODEL);
    weight.weights.High = 4;
    const wording = clone(DEFAULT_MODEL);
    wording.dimensions[0].criteria[0].name += ".";
    for (const changed of [threshold, weight, wording]) assert.notEqual(modelHash(changed), base);
  });
});

describe("keyedAssessment and formFromPlant", () => {
  test("round-trip every example plant unchanged", () => {
    for (const [name, preset] of Object.entries(PRESETS)) {
      const { scores, priorities, missing } = formFromPlant(DEFAULT_MODEL, keyedAssessment(DEFAULT_MODEL, preset));
      assert.deepEqual({ scores, priorities }, preset, name);
      assert.deepEqual(missing, [], name);
    }
  });

  test("keys scores by dimension and criterion key", () => {
    const keyed = keyedAssessment(DEFAULT_MODEL, PRESETS.balanced);
    assert.deepEqual(keyed.scores.strategy, { goals: 4, priority: 4, problem: 5 });
    assert.equal(keyed.priorities.strategy, "High");
  });

  test("a renamed criterion keeps its score", () => {
    const renamed = clone(DEFAULT_MODEL);
    renamed.dimensions[1].criteria[0].name = "Payback case";
    const form = formFromPlant(renamed, storedPlant());
    assert.deepEqual(form.scores, PRESETS.balanced.scores);
    assert.deepEqual(form.missing, []);
  });

  test("a removed criterion's score is ignored, and the rest stay in place", () => {
    const removed = clone(DEFAULT_MODEL);
    removed.dimensions[0].criteria.splice(1, 1); // drops "priority" (scored 4)
    const form = formFromPlant(removed, storedPlant());
    assert.deepEqual(form.scores[0], [4, 5]);
    assert.deepEqual(form.missing, []);
  });

  test("an added criterion takes the midpoint and is reported as missing", () => {
    const added = clone(DEFAULT_MODEL);
    added.dimensions[4].criteria.push({ key: "audit", name: "Audit trail", anchors: {} });
    const form = formFromPlant(added, storedPlant());
    assert.deepEqual(form.scores[4], [3, 2, 3, 3]);
    assert.deepEqual(form.missing, [{ dimension: "Risk & Governance", criterion: "Audit trail" }]);
  });

  test("an out-of-range score or unknown priority level is replaced and reported", () => {
    const plant = storedPlant();
    plant.scores.economic.roi = 9;
    plant.priorities.risk = "Urgent";
    const form = formFromPlant(DEFAULT_MODEL, plant);
    assert.equal(form.scores[1][0], 3);
    assert.equal(form.priorities[4], "Med");
    assert.equal(form.missing.length, 2);
  });

  test("a stored example plant scores as the example does", () => {
    const form = formFromPlant(DEFAULT_MODEL, storedPlant());
    assert.equal(assess(DEFAULT_MODEL, form).overall, 55);
  });
});

describe("isStoredPlant", () => {
  test("accepts a well-formed plant", () => {
    assert.equal(isStoredPlant(storedPlant()), true);
  });

  test("rejects missing or wrongly typed fields", () => {
    const broken = [
      null,
      [],
      "plant",
      storedPlant({ id: "" }),
      storedPlant({ name: "   " }),
      storedPlant({ notes: undefined }),
      storedPlant({ exampleOf: 3 }),
      storedPlant({ modelHash: null }),
      storedPlant({ priorities: ["High"] }),
      storedPlant({ scores: { strategy: { goals: "4" } } }),
      storedPlant({ scores: { strategy: [4, 4, 5] } }),
    ];
    for (const value of broken) assert.equal(isStoredPlant(value), false, JSON.stringify(value));
  });
});

describe("names and notes", () => {
  test("a name is required, trimmed, and at most NAME_MAX characters", () => {
    assert.match(nameProblem("   ", []), /Give the plant a name/);
    assert.equal(nameProblem(` ${"x".repeat(NAME_MAX)} `, []), null);
    assert.match(nameProblem("x".repeat(NAME_MAX + 1), []), /80 characters/);
  });

  test("names are unique, ignoring case and surrounding spaces", () => {
    assert.match(nameProblem(" line 3 ", named("Line 3")), /already called “line 3”/);
    assert.equal(nameProblem("Line 4", named("Line 3")), null);
  });

  test("notes are optional, up to NOTES_MAX characters", () => {
    assert.equal(notesProblem(""), null);
    assert.equal(notesProblem("x".repeat(NOTES_MAX)), null);
    assert.match(notesProblem("x".repeat(NOTES_MAX + 1)), /2000 characters/);
  });

  test("copyName picks the first free copy name", () => {
    assert.equal(copyName("Line 3", named("Line 3")), "Line 3 (copy)");
    assert.equal(copyName("Line 3", named("Line 3", "line 3 (COPY)")), "Line 3 (copy 2)");
    assert.equal(copyName("Line 3", named("Line 3", "Line 3 (copy)", "Line 3 (copy 2)")), "Line 3 (copy 3)");
  });

  test("copyName stays within NAME_MAX", () => {
    const long = "x".repeat(NAME_MAX);
    const name = copyName(long, named(long));
    assert.equal(name.length, NAME_MAX);
    assert.ok(name.endsWith(" (copy)"));
    assert.equal(nameProblem(name, named(long)), null);
  });
});

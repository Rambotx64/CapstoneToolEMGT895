import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_MODEL, PRESETS } from "../js/config.js";
import {
  assess,
  biggestGapIndex,
  buildVsBuy,
  dimensionScore,
  overallScore,
  verdictFor,
} from "../js/model.js";

const scale = DEFAULT_MODEL.scale;
const weights = DEFAULT_MODEL.weights;
const verdictLabel = (overall) => verdictFor(overall, DEFAULT_MODEL.bands).label;
const bvbKey = (overall, readiness) => buildVsBuy(overall, readiness, DEFAULT_MODEL.buildVsBuy).key;
const everyDimensionAt = (score, priority = "Med") => ({
  scores: DEFAULT_MODEL.dimensions.map((d) => d.criteria.map(() => score)),
  priorities: DEFAULT_MODEL.dimensions.map(() => priority),
});

// Scores, verdicts and dimensions are pinned from legacy/scorecard-v1.html. The build-vs-buy
// call and the gap follow the current rules in CLAUDE.md; only balanced's call differs from
// the legacy file, which said "Lean buy".
describe("example plant baselines", () => {
  const baselines = [
    {
      preset: "balanced",
      overall: 55,
      verdict: "Prepare",
      dimensions: [83, 42, 33, 58, 42],
      buildVsBuy: "prepareThenBuy",
      gap: "Organizational Readiness",
    },
    {
      preset: "datapoor",
      overall: 35,
      verdict: "Not Ready",
      dimensions: [67, 33, 8, 42, 25],
      buildVsBuy: "notYet",
      gap: "Organizational Readiness",
    },
    {
      preset: "ready",
      overall: 81,
      verdict: "Adopt & Scale",
      dimensions: [92, 75, 83, 83, 75],
      buildVsBuy: "build",
      gap: "Economic Case",
    },
  ];

  for (const expected of baselines) {
    test(`${expected.preset} → ${expected.overall}, ${expected.verdict}`, () => {
      const result = assess(DEFAULT_MODEL, PRESETS[expected.preset]);
      assert.equal(result.overall, expected.overall);
      assert.equal(result.verdict.label, expected.verdict);
      assert.deepEqual(result.dimensionScores.map(Math.round), expected.dimensions);
      assert.equal(result.buildVsBuy.key, expected.buildVsBuy);
      assert.equal(DEFAULT_MODEL.dimensions[result.gapIndex].name, expected.gap);
    });
  }

  test("every preset covers every criterion and priority", () => {
    for (const [name, preset] of Object.entries(PRESETS)) {
      assert.deepEqual(
        preset.scores.map((s) => s.length),
        DEFAULT_MODEL.dimensions.map((d) => d.criteria.length),
        name,
      );
      assert.equal(preset.priorities.length, DEFAULT_MODEL.dimensions.length, name);
      assert.ok(preset.priorities.every((p) => p in weights), name);
    }
  });
});

describe("criterion guidance", () => {
  for (const dimension of DEFAULT_MODEL.dimensions) {
    for (const { name, anchors } of dimension.criteria) {
      test(`${dimension.name}: ${name} has anchors for 1, 3 and 5`, () => {
        assert.ok(name.trim().length > 0);
        assert.deepEqual(Object.keys(anchors), ["1", "3", "5"]);
        for (const [score, text] of Object.entries(anchors)) {
          assert.equal(typeof text, "string", `score ${score}`);
          assert.ok(text.trim().length > 0, `score ${score} is empty`);
        }
      });
    }
  }

  test("no anchor is repeated", () => {
    const all = DEFAULT_MODEL.dimensions.flatMap((d) =>
      d.criteria.flatMap(({ anchors }) => Object.values(anchors)),
    );
    assert.equal(all.length, 45);
    assert.equal(new Set(all).size, all.length);
  });
});

describe("dimensionScore", () => {
  test("scales a 1–5 mean onto 0–100", () => {
    assert.equal(dimensionScore([1, 1, 1], scale), 0);
    assert.equal(dimensionScore([3, 3, 3], scale), 50);
    assert.equal(dimensionScore([5, 5, 5], scale), 100);
  });

  test("uses the mean, so criterion order and count do not matter", () => {
    assert.equal(dimensionScore([2, 4], scale), dimensionScore([4, 2], scale));
    assert.equal(dimensionScore([2, 4], scale), dimensionScore([3], scale));
  });
});

describe("overallScore", () => {
  test("weights dimensions Low = 1, Med = 2, High = 3", () => {
    assert.deepEqual(weights, { Low: 1, Med: 2, High: 3 });
    assert.equal(overallScore([100, 0], ["High", "Low"], weights), 75);
    assert.equal(overallScore([100, 0], ["Low", "High"], weights), 25);
    assert.equal(overallScore([100, 0], ["Med", "Med"], weights), 50);
  });

  test("equal priorities give the same result at any level", () => {
    const scores = [83, 42, 33, 58, 42];
    const at = (p) => overallScore(scores, scores.map(() => p), weights);
    assert.equal(at("Low"), at("Med"));
    assert.equal(at("Med"), at("High"));
  });

  test("rounds to a whole number before any band is applied", () => {
    assert.equal(overallScore([79.5], ["Med"], weights), 80);
    assert.equal(overallScore([79.4], ["Med"], weights), 79);
    assert.equal(verdictLabel(overallScore([79.5], ["Med"], weights)), "Adopt & Scale");
  });
});

describe("verdict bands", () => {
  const edges = [
    [0, "Not Ready"],
    [39, "Not Ready"],
    [40, "Prepare"],
    [59, "Prepare"],
    [60, "Pilot"],
    [79, "Pilot"],
    [80, "Adopt & Scale"],
    [100, "Adopt & Scale"],
  ];
  for (const [overall, label] of edges) {
    test(`${overall} → ${label}`, () => assert.equal(verdictLabel(overall), label));
  }
});

describe("build vs. buy", () => {
  const cases = [
    // Not yet: overall below 40, whatever the readiness score
    [39, 0, "notYet"],
    [39, 100, "notYet"],
    // Prepare, then buy: 40–59
    [40, 0, "prepareThenBuy"],
    [40, 100, "prepareThenBuy"],
    [44, 100, "prepareThenBuy"],
    [55, 100, "prepareThenBuy"],
    [59, 0, "prepareThenBuy"],
    [59, 100, "prepareThenBuy"],
    // Lean buy: 60 and up without enough readiness to build
    [60, 0, "buy"],
    [60, 69.9, "buy"],
    [100, 69.9, "buy"],
    // Lean build: overall 60+ and Organizational Readiness 70+
    [60, 70, "build"],
    [100, 100, "build"],
  ];
  for (const [overall, readiness, key] of cases) {
    test(`overall ${overall}, readiness ${readiness} → ${key}`, () =>
      assert.equal(bvbKey(overall, readiness), key));
  }

  test("never contradicts the verdict", () => {
    const allowed = {
      "Not Ready": ["notYet"],
      Prepare: ["prepareThenBuy"],
      Pilot: ["buy", "build"],
      "Adopt & Scale": ["buy", "build"],
    };
    for (let overall = 0; overall <= 100; overall++) {
      for (const readiness of [0, 50, 69.9, 70, 100]) {
        const key = bvbKey(overall, readiness);
        assert.ok(
          allowed[verdictLabel(overall)].includes(key),
          `overall ${overall}, readiness ${readiness}: ${verdictLabel(overall)} with ${key}`,
        );
      }
    }
  });

  test("every outcome has text", () => {
    for (const [overall, readiness] of cases) {
      const outcome = buildVsBuy(overall, readiness, DEFAULT_MODEL.buildVsBuy);
      assert.ok(outcome.text.length > 0);
    }
  });

  test("reads the Organizational Readiness dimension, not another one", () => {
    const strong = everyDimensionAt(4);
    assert.equal(assess(DEFAULT_MODEL, strong).buildVsBuy.key, "build");

    const weakReadiness = structuredClone(strong);
    weakReadiness.scores[2] = [3, 3, 3];
    assert.equal(assess(DEFAULT_MODEL, weakReadiness).buildVsBuy.key, "buy");

    const weakEconomics = structuredClone(strong);
    weakEconomics.scores[1] = [3, 3, 3];
    assert.equal(assess(DEFAULT_MODEL, weakEconomics).buildVsBuy.key, "build");
  });
});

describe("biggest gap (priority weight × points missing)", () => {
  const gap = (scores, priorities) => biggestGapIndex(scores, priorities, weights);
  const allMed = (scores) => gap(scores, scores.map(() => "Med"));

  test("is the lowest dimension score when priorities are equal", () => {
    assert.equal(allMed([83, 42, 33, 58, 42]), 2);
  });

  test("lets a High-priority gap outrank a lower score at Low priority", () => {
    assert.equal(gap([40, 45], ["Low", "High"]), 1); // 60 vs. 165 points
  });

  test("still flags a Low-priority dimension when its gap is large enough", () => {
    assert.equal(gap([10, 80], ["Low", "High"]), 0); // 90 vs. 60 points
  });

  test("compares unrounded scores", () => {
    assert.equal(allMed([33.4, 33.3]), 1);
  });

  test("goes to the first dimension listed on a tie", () => {
    assert.equal(allMed([92, 75, 83, 83, 75]), 1);
    assert.equal(allMed([100, 100, 100]), 0);
  });

  test("is not decided by floating-point error on a tie", () => {
    // 3 × (100 − 66.67) and 2 × (100 − 50) are both 100 points.
    const twoThirds = dimensionScore([4, 4, 3], scale);
    const half = dimensionScore([3, 3, 3], scale);
    assert.equal(gap([twoThirds, half], ["High", "Med"]), 0);
    assert.equal(gap([half, twoThirds], ["Med", "High"]), 0);
  });

  test("is the dimension whose closing raises the overall score most", () => {
    for (const [name, plant] of Object.entries(PRESETS)) {
      const { dimensionScores, gapIndex } = assess(DEFAULT_MODEL, plant);
      const overallIfClosed = dimensionScores.map((_, i) =>
        overallScore(dimensionScores.with(i, 100), plant.priorities, weights),
      );
      assert.equal(overallIfClosed[gapIndex], Math.max(...overallIfClosed), name);
    }
  });

  test("is reported with its priority", () => {
    const plant = everyDimensionAt(4, "Low");
    plant.scores[3] = [2, 2, 2];
    plant.priorities[3] = "High";
    const result = assess(DEFAULT_MODEL, plant);
    assert.equal(result.gapIndex, 3);
    assert.equal(result.gapPriority, "High");
  });

  test("takes its weights from the model it is given", () => {
    const plant = everyDimensionAt(4, "High");
    plant.scores[4] = [3, 3, 3];
    plant.priorities[4] = "Low";
    assert.equal(assess(DEFAULT_MODEL, plant).gapIndex, 0); // 75 vs. 50 points

    const flat = structuredClone(DEFAULT_MODEL);
    flat.weights = { Low: 1, Med: 1, High: 1 };
    assert.equal(assess(flat, plant).gapIndex, 4); // 25 vs. 50 points
  });
});

describe("assess", () => {
  test("reaches both ends of the scale", () => {
    assert.equal(assess(DEFAULT_MODEL, everyDimensionAt(1)).overall, 0);
    assert.equal(assess(DEFAULT_MODEL, everyDimensionAt(5)).overall, 100);
  });

  test("does not modify its inputs", () => {
    const model = structuredClone(DEFAULT_MODEL);
    const plant = structuredClone(PRESETS.balanced);
    assess(model, plant);
    assert.deepEqual(model, DEFAULT_MODEL);
    assert.deepEqual(plant, PRESETS.balanced);
  });

  test("takes its thresholds from the model it is given", () => {
    const model = structuredClone(DEFAULT_MODEL);
    model.bands.find((b) => b.label === "Pilot").min = 50;
    model.buildVsBuy.thresholds.notYetBelow = 60;
    const result = assess(model, PRESETS.balanced);
    assert.equal(result.overall, 55);
    assert.equal(result.verdict.label, "Pilot");
    assert.equal(result.buildVsBuy.key, "notYet");
  });
});

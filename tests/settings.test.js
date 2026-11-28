import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { CRITERIA_MAX, IMPORT_MESSAGES, backupFile } from "../js/backup.js";
import { DEFAULT_MODEL, PRESETS } from "../js/config.js";
import { buildVsBuy, verdictFor } from "../js/model.js";
import { keyedAssessment, modelHash } from "../js/plants.js";
import {
  DEFAULT_HASH,
  anchorScores,
  bandsSummary,
  blankCriterion,
  changesText,
  criterionNames,
  draftFromModel,
  modelChanges,
  modelFromDraft,
  newCriterionKey,
  plantStanding,
  readModelFile,
  settingsProblems,
  standingSentences,
  versionLabel,
} from "../js/settings.js";

const clone = (value) => structuredClone(value);
const DEFAULT_COPY = clone(DEFAULT_MODEL);

/** The default model's draft, changed by edit(draft). */
function draftWith(edit = () => {}) {
  const draft = draftFromModel(DEFAULT_MODEL);
  edit(draft);
  return draft;
}
const problemsOf = (draft, base = DEFAULT_MODEL) => modelFromDraft(base, draft).problems;
const fieldsOf = (draft, base) => problemsOf(draft, base).map((problem) => problem.field);
const modelOf = (draft, base = DEFAULT_MODEL) => {
  const { model, problems } = modelFromDraft(base, draft);
  assert.deepEqual(problems, []);
  return model;
};

/** Every band start moved, with build vs. buy kept in step: bands are [adopt, pilot, prepare]. */
function inStep(draft, [adopt, pilot, prepare], { buildOverall = pilot, buildReadiness = 70 } = {}) {
  draft.bands = [String(adopt), String(pilot), String(prepare)];
  Object.assign(draft.thresholds, {
    notYetBelow: String(prepare),
    buyOverall: String(pilot),
    buildOverall: String(buildOverall),
    buildReadiness: String(buildReadiness),
  });
  return draft;
}

/** A plant in the stored shape, keyed for the default model. */
function storedPlant(scores, priorities = ["Med", "Med", "Med", "Med", "Med"], overrides = {}) {
  return {
    id: "a",
    name: "Line 3",
    notes: "",
    createdAt: "2026-11-25T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z",
    exampleOf: null,
    modelHash: DEFAULT_HASH,
    ...keyedAssessment(DEFAULT_MODEL, { scores, priorities }),
    ...overrides,
  };
}
// Dimensions at 58, 67, 58, 67, 58 at Med priority: overall 62, Pilot, Lean buy under the default.
const PLANT_62 = [[3, 3, 4], [3, 4, 4], [3, 3, 4], [3, 4, 4], [3, 3, 4]];

/** Deterministic random numbers in [0, 1), so the property tests are repeatable. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe("the default model", () => {
  test("is unchanged: its version code is pinned", () => {
    assert.equal(modelHash(DEFAULT_MODEL), "958c90d6");
    assert.equal(DEFAULT_HASH, "958c90d6");
  });

  test("meets every Settings rule", () => {
    assert.deepEqual(settingsProblems(DEFAULT_MODEL), []);
  });

  test("comes back exactly from its own draft", () => {
    const model = modelOf(draftFromModel(DEFAULT_MODEL));
    assert.deepEqual(model, DEFAULT_MODEL);
    assert.equal(JSON.stringify(model), JSON.stringify(DEFAULT_MODEL));
  });

  test("the draft holds the editable values as text", () => {
    const draft = draftFromModel(DEFAULT_MODEL);
    assert.deepEqual(draft.weights, { Low: "1", Med: "2", High: "3" });
    assert.deepEqual(draft.bands, ["80", "60", "40"]);
    assert.deepEqual(draft.thresholds, { notYetBelow: "40", buyOverall: "60", buildOverall: "60", buildReadiness: "70" });
    assert.equal(draft.criteria.strategy.length, 3);
    assert.deepEqual(Object.keys(draft.criteria.strategy[0].anchors), ["1", "3", "5"]);
  });

  test("anchors are written for 1, 3 and 5", () => {
    assert.deepEqual(anchorScores(DEFAULT_MODEL.scale), [1, 3, 5]);
  });
});

describe("editing does not change its inputs", () => {
  test("modelFromDraft leaves the base model and the draft as they were", () => {
    const draft = inStep(draftWith(), [85, 65, 45]);
    draft.criteria.risk.push(blankCriterion(DEFAULT_MODEL, [], () => "0000beef"));
    const draftCopy = clone(draft);
    modelFromDraft(DEFAULT_MODEL, draft);
    assert.deepEqual(draft, draftCopy);
    assert.deepEqual(DEFAULT_MODEL, DEFAULT_COPY);
  });

  test("the other functions leave the default model as it was", () => {
    const edited = modelOf(inStep(draftWith(), [85, 65, 45]));
    settingsProblems(edited);
    modelChanges(DEFAULT_MODEL, edited);
    plantStanding(storedPlant(PLANT_62), edited, DEFAULT_MODEL);
    draftFromModel(DEFAULT_MODEL);
    assert.deepEqual(DEFAULT_MODEL, DEFAULT_COPY);
    assert.equal(modelHash(DEFAULT_MODEL), "958c90d6");
  });
});

describe("priority weights", () => {
  test("accept any number above 0, up to 100", () => {
    const model = modelOf(draftWith((draft) => Object.assign(draft.weights, { Low: "0.5", Med: " 1.5 ", High: "100" })));
    assert.deepEqual(model.weights, { Low: 0.5, Med: 1.5, High: 100 });
  });

  const refused = [
    ["blank", "", /Enter a weight for Low priority/],
    ["spaces only", "   ", /Enter a weight/],
    ["text", "two", /must be a number/],
    ["a number with text after it", "2kg", /must be a number/],
    ["exponent notation", "1e3", /must be a number/],
    ["Infinity", "Infinity", /must be a number/],
    ["zero", "0", /must be more than 0/],
    ["zero with decimals", "0.000", /must be more than 0/],
    ["a negative number", "-1", /must be more than 0/],
    ["more than 100", "101", /must be 100 or less/],
  ];
  for (const [label, value, message] of refused) {
    test(`refuse ${label}`, () => {
      const problems = problemsOf(draftWith((draft) => (draft.weights.Low = value)));
      assert.equal(problems.length, 1);
      assert.equal(problems[0].field, "weight-Low");
      assert.match(problems[0].message, message);
    });
  }
});

describe("verdict bands", () => {
  test("accept new starts in ascending order, with build vs. buy in step", () => {
    const model = modelOf(inStep(draftWith(), [90, 70, 30]));
    assert.deepEqual(model.bands.map((band) => band.min), [90, 70, 30, 0]);
    assert.deepEqual(model.bands.map((band) => band.label), DEFAULT_MODEL.bands.map((band) => band.label));
  });

  test("refuse starts that are equal", () => {
    const problems = problemsOf(inStep(draftWith(), [80, 60, 60]));
    assert.deepEqual(problems.map((p) => p.field), ["band-2"]);
    assert.equal(problems[0].message, "Prepare must start below Pilot, which starts at 60.");
  });

  test("refuse starts out of order", () => {
    const problems = problemsOf(inStep(draftWith(), [50, 60, 40]));
    assert.deepEqual(problems.map((p) => p.field), ["band-1"]);
    assert.equal(problems[0].message, "Pilot must start below Adopt & Scale, which starts at 50.");
  });

  const refused = [
    ["blank", "", /Enter where Pilot starts/],
    ["a fraction", "59.5", /whole number from 1 to 100/],
    ["text", "sixty", /whole number from 1 to 100/],
    ["above 100", "101", /whole number from 1 to 100/],
  ];
  for (const [label, value, message] of refused) {
    test(`refuse a start that is ${label}`, () => {
      const problems = problemsOf(draftWith((draft) => (draft.bands[1] = value)));
      assert.deepEqual(problems.map((p) => p.field), ["band-1"]);
      assert.match(problems[0].message, message);
    });
  }

  test("refuse a Prepare start of 0, which would leave nothing Not Ready", () => {
    const problems = problemsOf(inStep(draftWith(), [80, 60, 0]));
    assert.ok(problems.some((p) => p.field === "band-2" && /from 1 to 100/.test(p.message)));
  });

  test("show as ranges", () => {
    assert.equal(bandsSummary(DEFAULT_MODEL.bands), "Adopt & Scale (80+), Pilot (60–79), Prepare (40–59), and Not Ready (<40)");
    const model = modelOf(inStep(draftWith(), [80, 65, 64]));
    assert.equal(bandsSummary(model.bands), "Adopt & Scale (80+), Pilot (65–79), Prepare (64), and Not Ready (<64)");
  });
});

describe("build vs. buy stays in step with the bands (Aaron, 2026-11-27)", () => {
  test("“Not yet” must apply below where Prepare starts", () => {
    const problems = problemsOf(draftWith((draft) => (draft.thresholds.notYetBelow = "45")));
    assert.deepEqual(problems, [
      {
        field: "bvb-notYetBelow",
        message: "“Not yet” must apply below 40, where Prepare starts, so the call never contradicts the verdict.",
      },
    ]);
  });

  test("“Lean buy” must start where Pilot starts", () => {
    const problems = problemsOf(draftWith((draft) => (draft.bands[1] = "65")));
    assert.deepEqual(problems.map((p) => p.field), ["bvb-buyOverall", "bvb-buildOverall"]);
    assert.match(problems[0].message, /“Lean buy” must start at 65, where Pilot starts/);
  });

  test("“Lean build” must need at least the Pilot start, and may need more", () => {
    assert.deepEqual(fieldsOf(draftWith((draft) => (draft.thresholds.buildOverall = "55"))), ["bvb-buildOverall"]);
    const model = modelOf(draftWith((draft) => (draft.thresholds.buildOverall = "80")));
    assert.equal(model.buildVsBuy.thresholds.buildOverall, 80);
  });

  test("the readiness threshold can be any whole number from 0 to 100", () => {
    for (const value of ["0", "55", "100"]) {
      assert.equal(modelOf(draftWith((draft) => (draft.thresholds.buildReadiness = value))).buildVsBuy.thresholds.buildReadiness, Number(value));
    }
    for (const value of ["", "-1", "101", "70.5"]) {
      assert.deepEqual(fieldsOf(draftWith((draft) => (draft.thresholds.buildReadiness = value))), ["bvb-buildReadiness"], value);
    }
  });

  test("a band left blank isn't also blamed on build vs. buy", () => {
    assert.deepEqual(fieldsOf(draftWith((draft) => (draft.bands[2] = ""))), ["band-2"]);
  });

  /** Whether the call fits the verdict for every overall score and these readiness scores. */
  function neverContradicts(model) {
    const allowed = {
      stop: ["notYet"],
      prep: ["prepareThenBuy"],
      pilot: ["buy", "build"],
      go: ["buy", "build"],
    };
    const { buildReadiness } = model.buildVsBuy.thresholds;
    const readinessScores = [0, 25, 50, 69.9, 70, 100, buildReadiness - 0.1, buildReadiness, buildReadiness + 0.1];
    for (let overall = 0; overall <= 100; overall++) {
      const tone = verdictFor(overall, model.bands).tone;
      for (const readiness of readinessScores) {
        const { key } = buildVsBuy(overall, readiness, model.buildVsBuy);
        if (!allowed[tone].includes(key)) return `overall ${overall}, readiness ${readiness}: ${tone} with ${key}`;
      }
    }
    return null;
  }

  test("the default model never contradicts the verdict", () => {
    assert.equal(neverContradicts(DEFAULT_MODEL), null);
  });

  test("no model that passes validation contradicts the verdict (500 random edits)", () => {
    const random = seeded(895);
    const whole = (min, max) => min + Math.floor(random() * (max - min + 1));
    let accepted = 0;
    for (let i = 0; i < 500; i++) {
      const prepare = whole(1, 98);
      const pilot = whole(prepare + 1, 99);
      const adopt = whole(pilot + 1, 100);
      const draft = inStep(draftWith(), [adopt, pilot, prepare], {
        buildOverall: whole(pilot, 100),
        buildReadiness: whole(0, 100),
      });
      const model = modelOf(draft);
      accepted++;
      assert.equal(neverContradicts(model), null);
    }
    assert.equal(accepted, 500);
  });

  test("random thresholds out of step are refused, and any accepted never contradicts (2,000 tries)", () => {
    const random = seeded(2026);
    const whole = (min, max) => String(min + Math.floor(random() * (max - min + 1)));
    let accepted = 0;
    for (let i = 0; i < 2000; i++) {
      const draft = draftWith((d) => {
        d.bands = [whole(60, 100), whole(30, 80), whole(1, 50)];
        d.thresholds = { notYetBelow: whole(0, 100), buyOverall: whole(0, 100), buildOverall: whole(0, 100), buildReadiness: whole(0, 100) };
        // Half the time, put the two tied thresholds in step so some drafts pass.
        if (random() < 0.5) {
          d.thresholds.notYetBelow = d.bands[2];
          d.thresholds.buyOverall = d.bands[1];
        }
      });
      const { model, problems } = modelFromDraft(DEFAULT_MODEL, draft);
      if (!model) {
        assert.ok(problems.length > 0);
        continue;
      }
      accepted++;
      assert.equal(neverContradicts(model), null);
    }
    assert.ok(accepted > 50, `only ${accepted} accepted`);
  });
});

describe("criteria", () => {
  test("can be renamed, reworded, added and removed", () => {
    const draft = draftWith((d) => {
      d.criteria.strategy[0].name = "Fit with plant goals";
      d.criteria.economic[1].anchors[3] = "A budget line exists but isn't approved.";
      d.criteria.risk.push({ key: "c-0000beef", name: "Supplier readiness", anchors: { 1: "None.", 3: "Some.", 5: "All." } });
      d.criteria.workforce.splice(1, 1);
    });
    const model = modelOf(draft);
    assert.equal(model.dimensions[0].criteria[0].key, "goals");
    assert.equal(model.dimensions[0].criteria[0].name, "Fit with plant goals");
    assert.equal(model.dimensions[1].criteria[1].anchors[3], "A budget line exists but isn't approved.");
    assert.deepEqual(model.dimensions[4].criteria.at(-1), { key: "c-0000beef", name: "Supplier readiness", anchors: { 1: "None.", 3: "Some.", 5: "All." } });
    assert.deepEqual(model.dimensions[3].criteria.map((c) => c.key), ["acceptance", "sponsorship"]);
    assert.equal(model.dimensions.length, 5);
  });

  test("names and rubric text are trimmed", () => {
    const model = modelOf(draftWith((d) => {
      d.criteria.strategy[0].name = "  Fit with plant goals  ";
      d.criteria.strategy[0].anchors[5] = "\nOwned.\n";
    }));
    assert.equal(model.dimensions[0].criteria[0].name, "Fit with plant goals");
    assert.equal(model.dimensions[0].criteria[0].anchors[5], "Owned.");
  });

  test("a dimension's last criterion can't be removed", () => {
    const problems = problemsOf(draftWith((d) => (d.criteria.economic = [])));
    assert.deepEqual(problems, [{ field: "dim-economic", message: "Economic Case needs at least one criterion." }]);
    assert.deepEqual(problemsOf(draftWith((d) => d.criteria.economic.splice(1, 2))), []);
  });

  test(`a dimension can have up to ${CRITERIA_MAX} criteria`, () => {
    const fill = (count) =>
      draftWith((d) => {
        while (d.criteria.risk.length < count) {
          const n = d.criteria.risk.length;
          d.criteria.risk.push({ key: `c-${String(n).padStart(8, "0")}`, name: `Extra ${n}`, anchors: { 1: "a", 3: "b", 5: "c" } });
        }
      });
    assert.deepEqual(problemsOf(fill(CRITERIA_MAX)), []);
    assert.deepEqual(fieldsOf(fill(CRITERIA_MAX + 1)), ["dim-risk"]);
  });

  test("a criterion needs a name of at most 200 characters, not used twice in its dimension", () => {
    const at = (edit) => problemsOf(draftWith((d) => edit(d.criteria.strategy[1])));
    assert.deepEqual(at((c) => (c.name = "  ")), [{ field: "crit-strategy-priority-name", message: "Strategic Fit, criterion 2: enter a name." }]);
    assert.match(at((c) => (c.name = "x".repeat(201)))[0].message, /200 characters or fewer/);
    assert.deepEqual(at((c) => (c.name = "x".repeat(200))), []);
    const twice = at((c) => (c.name = "ALIGNMENT WITH OPERATIONAL & BUSINESS GOALS"));
    assert.deepEqual(twice.map((p) => p.field), ["crit-strategy-priority-name"]);
    assert.match(twice[0].message, /another criterion in Strategic Fit already has this name/);
  });

  test("a criterion needs rubric text for 1, 3 and 5, each at most 2,000 characters", () => {
    const at = (edit) => problemsOf(draftWith((d) => edit(d.criteria.risk[2].anchors)));
    assert.deepEqual(at((a) => (a[3] = "")), [{ field: "crit-risk-ethics-anchor-3", message: "Risk & Governance, criterion 3: describe a plant that scores 3." }]);
    assert.deepEqual(at((a) => (a[1] = "x".repeat(2001))).map((p) => p.field), ["crit-risk-ethics-anchor-1"]);
    assert.match(at((a) => (a[1] = "x".repeat(2001)))[0].message, /2,000 characters or fewer/);
    assert.deepEqual(at((a) => (a[5] = "x".repeat(2000))), []);
  });

  test("a criterion without a key of its own is refused", () => {
    assert.deepEqual(fieldsOf(draftWith((d) => (d.criteria.strategy[1].key = "goals"))), ["dim-strategy"]);
    assert.deepEqual(fieldsOf(draftWith((d) => (d.criteria.strategy[1].key = "__proto__"))), ["dim-strategy"]);
  });

  test("every problem is listed, each with its field", () => {
    const problems = problemsOf(draftWith((d) => {
      d.weights.Med = "0";
      d.bands[0] = "";
      d.criteria.workforce[0].name = "";
      d.criteria.workforce[0].anchors[1] = "";
    }));
    assert.deepEqual(problems.map((p) => p.field), ["weight-Med", "band-0", "crit-workforce-acceptance-name", "crit-workforce-acceptance-anchor-1"]);
    assert.equal(modelFromDraft(DEFAULT_MODEL, draftWith((d) => (d.weights.Med = "0"))).model, null);
  });

  test("new criteria get keys of the form c-xxxxxxxx not already taken", () => {
    const sequence = ["deadbeef", "deadbeef", "0badf00d"];
    const random = () => sequence.shift();
    assert.equal(newCriterionKey(["c-deadbeef"], random), "c-0badf00d");
    const key = newCriterionKey([]);
    assert.match(key, /^c-[0-9a-f]{8}$/);
    const blank = blankCriterion(DEFAULT_MODEL, [], () => "12345678");
    assert.deepEqual(blank, { key: "c-12345678", name: "", anchors: { 1: "", 3: "", 5: "" } });
  });

  test("a removed and re-added criterion is a new criterion, with a new key", () => {
    const removed = draftWith((d) => d.criteria.strategy.splice(0, 1));
    const readded = blankCriterion(DEFAULT_MODEL, removed.criteria.strategy.map((c) => c.key));
    assert.notEqual(readded.key, "goals");
  });

  test("anchor text for other scores, kept by a model from a file, isn't lost", () => {
    const base = clone(DEFAULT_MODEL);
    base.dimensions[0].criteria[0].anchors[2] = "Between 1 and 3.";
    const model = modelOf(draftFromModel(base), base);
    assert.equal(model.dimensions[0].criteria[0].anchors[2], "Between 1 and 3.");
    assert.deepEqual(model, base);
  });
});

describe("settingsProblems on a whole model (stored or from a file)", () => {
  const broken = (edit) => {
    const model = clone(DEFAULT_MODEL);
    edit(model);
    return settingsProblems(model);
  };

  test("accepts an edited model that meets the rules", () => {
    assert.deepEqual(settingsProblems(modelOf(inStep(draftWith(), [85, 65, 45]))), []);
  });

  test("refuses a model the import would refuse", () => {
    assert.match(broken((m) => m.dimensions.pop())[0].message, /^The model doesn't have this tool's 5 dimensions/);
    assert.match(broken((m) => (m.weights.Low = 0))[0].message, /weight that isn't a number above 0/);
  });

  test("refuses bands other than this tool's four, with the lowest at 0", () => {
    assert.match(broken((m) => m.bands.splice(1, 1))[0].message, /four verdict bands/);
    assert.match(broken((m) => (m.bands[3].min = 5))[0].message, /four verdict bands/);
    assert.match(broken((m) => ([m.bands[1].tone, m.bands[2].tone] = [m.bands[2].tone, m.bands[1].tone]))[0].message, /four verdict bands/);
  });

  test("refuses thresholds that aren't whole numbers, or are out of step", () => {
    assert.deepEqual(broken((m) => (m.bands[1].min = 59.5)).map((p) => p.field), ["band-1"]);
    assert.deepEqual(broken((m) => (m.buildVsBuy.thresholds.notYetBelow = 45)).map((p) => p.field), ["bvb-notYetBelow"]);
  });

  test("refuses a criterion without rubric text, which an import alone allows", () => {
    const problems = broken((m) => m.dimensions[1].criteria.push({ key: "payback-period", name: "Payback period", anchors: {} }));
    assert.deepEqual(problems.map((p) => p.field), [1, 3, 5].map((score) => `crit-economic-payback-period-anchor-${score}`));
  });

  test("refuses a build-vs-buy call based on another dimension", () => {
    assert.match(broken((m) => (m.buildVsBuy.readinessKey = "economic"))[0].message, /build-vs-buy call/);
  });
});

describe("modelChanges", () => {
  const edited = (edit) => modelOf(draftWith(edit));

  test("finds nothing between a model and itself", () => {
    assert.deepEqual(modelChanges(DEFAULT_MODEL, clone(DEFAULT_MODEL)), { same: true, changes: [], affectsResults: false });
  });

  test("names each kind of change that affects results", () => {
    const model = edited((d) => {
      d.weights.High = "4";
      inStep(d, [85, 65, 45]);
      d.criteria.risk.push({ key: "c-0000beef", name: "Supplier readiness", anchors: { 1: "a", 3: "b", 5: "c" } });
      d.criteria.economic.splice(0, 2);
    });
    const result = modelChanges(DEFAULT_MODEL, model);
    assert.deepEqual(result.changes, [
      "priority weights",
      "verdict bands",
      "build-vs-buy thresholds",
      "2 criteria removed from Economic Case",
      "1 criterion added to Risk & Governance",
    ]);
    assert.equal(result.affectsResults, true);
    assert.equal(result.same, false);
  });

  test("says when only the wording changed", () => {
    const result = modelChanges(DEFAULT_MODEL, edited((d) => (d.criteria.strategy[0].anchors[1] = "Reworded.")));
    assert.deepEqual(result, { same: false, changes: ["criterion names or rubric text"], affectsResults: false });
    assert.equal(changesText(result), "criterion names or rubric text (wording only, so results are unaffected)");
  });

  test("notices wording the panel can't edit, from a file", () => {
    const model = clone(DEFAULT_MODEL);
    model.bands[0].text = "Go.";
    model.buildVsBuy.outcomes.buy = "Lean buy — reworded.";
    model.dimensions[0].sub = "Reworded.";
    assert.deepEqual(modelChanges(DEFAULT_MODEL, model).changes, ["dimension wording", "verdict wording", "build-vs-buy wording"]);
  });

  test("notices criteria in another order", () => {
    const model = clone(DEFAULT_MODEL);
    model.dimensions[0].criteria.reverse();
    assert.deepEqual(modelChanges(DEFAULT_MODEL, model), { same: false, changes: ["criterion order"], affectsResults: false });
  });

  test("is described as a phrase", () => {
    assert.equal(changesText({ changes: ["verdict bands", "priority weights"], affectsResults: true }), "verdict bands and priority weights");
    assert.equal(changesText({ changes: [], affectsResults: false }), "nothing");
  });
});

describe("version labels", () => {
  test("name the tool's default, and call any other model edited", () => {
    assert.equal(versionLabel("958c90d6"), "958c90d6, the tool's default");
    assert.equal(versionLabel("2a85e60f"), "2a85e60f, edited");
  });
});

describe("a saved plant after the model changes (Aaron, 2026-11-27: re-scored)", () => {
  const pilotAt65 = () => modelOf(inStep(draftWith(), [80, 65, 40]));

  test("on the current model, it needs no note", () => {
    const standing = plantStanding(storedPlant(PLANT_62), DEFAULT_MODEL, DEFAULT_MODEL);
    assert.equal(standing.onCurrent, true);
    assert.equal(standing.now.overall, 62);
    assert.equal(standing.then, null);
    assert.deepEqual(standingSentences(standing), []);
  });

  test("raising the Pilot start to 65 flags it, and shows what it was when saved", () => {
    const current = pilotAt65();
    const standing = plantStanding(storedPlant(PLANT_62), current, DEFAULT_MODEL);
    assert.equal(standing.onCurrent, false);
    assert.equal(standing.savedHash, "958c90d6");
    assert.equal(standing.now.overall, 62);
    assert.equal(standing.now.verdict.label, "Prepare");
    assert.equal(standing.now.buildVsBuy.key, "prepareThenBuy");
    assert.equal(standing.then.verdict.label, "Pilot");
    assert.equal(standing.then.buildVsBuy.key, "buy");
    assert.equal(standing.resultsDiffer, true);
    assert.deepEqual(standingSentences(standing), [
      "Saved under model version 958c90d6, the tool's default. Changed since: verdict bands and build-vs-buy thresholds.",
      "When saved: 62 · Pilot · Lean buy.",
    ]);
  });

  test("the “when saved” line names the biggest gap when that changed too", () => {
    const flat = modelOf(draftWith((d) => Object.assign(d.weights, { Low: "1", Med: "1", High: "1" })));
    const scores = DEFAULT_MODEL.dimensions.map((d) => d.criteria.map(() => 4));
    scores[4] = [3, 3, 3];
    const plant = storedPlant(scores, ["High", "High", "High", "High", "Low"]);
    const standing = plantStanding(plant, flat, DEFAULT_MODEL);
    assert.equal(standing.gapDiffers, true);
    assert.equal(standing.then.gapName, "Strategic Fit");
    assert.equal(flat.dimensions[standing.now.gapIndex].name, "Risk & Governance");
    assert.equal(standingSentences(standing)[1], "When saved: 73 · Pilot · Lean build / custom · biggest gap Strategic Fit.");
    const noGapChange = plantStanding(storedPlant(PLANT_62), pilotAt65(), DEFAULT_MODEL);
    assert.equal(noGapChange.gapDiffers, false);
  });

  test("a change that leaves its results alone flags it without a “when saved” line", () => {
    const standing = plantStanding(storedPlant(PRESETS.ready.scores, PRESETS.ready.priorities), pilotAt65(), DEFAULT_MODEL);
    assert.equal(standing.onCurrent, false);
    assert.equal(standing.resultsDiffer, false);
    assert.equal(standingSentences(standing).length, 1);
  });

  test("a criterion added since takes the middle setting, and is named", () => {
    const current = modelOf(draftWith((d) => d.criteria.risk.push({ key: "c-0000beef", name: "Supplier readiness", anchors: { 1: "a", 3: "b", 5: "c" } })));
    const standing = plantStanding(storedPlant(PLANT_62), current, DEFAULT_MODEL);
    assert.deepEqual(standing.form.scores[4], [3, 3, 4, 3]);
    assert.deepEqual(standing.missing, [{ dimension: "Risk & Governance", criterion: "Supplier readiness" }]);
    assert.ok(standingSentences(standing).includes("No saved value for “Supplier readiness”, so it takes the middle setting."));
  });

  test("a removed criterion's saved score is ignored, kept, and named from the model it was saved under", () => {
    const current = modelOf(draftWith((d) => d.criteria.readiness.splice(0, 1)));
    const plant = storedPlant(PLANT_62);
    const standing = plantStanding(plant, current, DEFAULT_MODEL);
    assert.deepEqual(standing.form.scores[2], [3, 4]);
    assert.deepEqual(standing.ignored, [{ dimension: "Organizational Readiness", criterion: "Data availability & quality" }]);
    assert.ok(
      standingSentences(standing).includes(
        "Its saved score for “Data availability & quality” no longer counts: the current model has no such criterion.",
      ),
    );
    assert.equal(plant.scores.readiness.data, 3); // still stored, for Restore defaults
    const back = plantStanding(plant, DEFAULT_MODEL, current);
    assert.deepEqual(back.form.scores[2], [3, 3, 4]);
    assert.deepEqual(back.ignored, []);
  });

  test("a model missing from storage is reported as unknown", () => {
    const standing = plantStanding(storedPlant(PLANT_62, undefined, { modelHash: "00000000" }), DEFAULT_MODEL, null);
    assert.equal(standing.savedModelKnown, false);
    assert.equal(standing.then, null);
    assert.deepEqual(standingSentences(standing), [
      "Saved under model version 00000000, edited. That model isn't stored in this browser, so what changed is unknown.",
    ]);
  });

  test("criterion lists read naturally", () => {
    assert.equal(criterionNames([{ dimension: "Risk & Governance", criterion: "A" }]), "“A”");
    assert.equal(
      criterionNames([{ dimension: "Risk & Governance", criterion: "A" }, { dimension: "Strategic Fit", criterion: null }, { dimension: "X", criterion: "B" }]),
      "“A”, the Strategic Fit priority and “B”",
    );
  });
});

describe("readModelFile", () => {
  const edited = () => modelOf(inStep(draftWith((d) => (d.weights.High = "4")), [85, 65, 45]));
  const fileText = (model, plants = [], models = {}) =>
    JSON.stringify(backupFile({ plants, models, model, exportedAt: "2026-11-27T18:00:00.000Z" }));

  test("reads the model from a model download", () => {
    const model = edited();
    const read = readModelFile(fileText(model));
    assert.equal(read.ok, true);
    assert.deepEqual(read.model, model);
    assert.equal(read.hash, modelHash(model));
    assert.equal(read.exportedAt, "2026-11-27T18:00:00.000Z");
  });

  test("reads the current model from a plants download, not a plant's model", () => {
    const model = edited();
    const plant = { ...storedPlant(PLANT_62), id: undefined };
    delete plant.id;
    const read = readModelFile(fileText(model, [plant], { [DEFAULT_HASH]: DEFAULT_MODEL }));
    assert.equal(read.ok, true);
    assert.equal(read.hash, modelHash(model));
  });

  test("refuses a file that isn't an export", () => {
    assert.deepEqual(readModelFile("{ nope"), { ok: false, message: IMPORT_MESSAGES.notJson });
    assert.deepEqual(readModelFile(JSON.stringify({ schema: 1 })), { ok: false, message: IMPORT_MESSAGES.notOurs });
  });

  test("refuses a model that breaks the Settings rules", () => {
    const model = clone(DEFAULT_MODEL);
    model.buildVsBuy.thresholds.notYetBelow = 45; // the prototype's threshold, out of step with Prepare
    const read = readModelFile(fileText(model));
    assert.equal(read.ok, false);
    assert.match(read.message, /^Its scoring model doesn't meet this tool's rules\. “Not yet” must apply below 40/);
  });
});

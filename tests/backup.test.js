import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  FORMAT,
  IMPORT_MESSAGES,
  MAX_FILE_BYTES,
  MAX_PLANTS,
  VERSION,
  backupFile,
  modelProblem,
  parseBackup,
  planImport,
} from "../js/backup.js";
import { DEFAULT_MODEL, PRESETS } from "../js/config.js";
import { formFromPlant, isStoredPlant, keyedAssessment, modelHash } from "../js/plants.js";
import { MESSAGES, STORAGE_KEY, createStore } from "../js/store.js";

const EXAMPLE_KEYS = Object.keys(PRESETS);
const HASH = modelHash(DEFAULT_MODEL);
const options = { model: DEFAULT_MODEL, exampleKeys: EXAMPLE_KEYS };
const clone = (value) => structuredClone(value);

function fakeStorage() {
  const data = new Map();
  return {
    data,
    failSet: null,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem(key, value) {
      if (this.failSet) throw this.failSet;
      data.set(key, String(value));
    },
    removeItem: (key) => data.delete(key),
  };
}

function storeOver(storage, prefix = "id") {
  let ids = 0;
  let minutes = 0;
  return createStore(storage, {
    newId: () => `${prefix}-${++ids}`,
    now: () => new Date(Date.UTC(2026, 10, 25, 12, minutes++)).toISOString(),
  });
}

const newPlant = (name, preset = "balanced", extra = {}) => ({
  name,
  assessment: keyedAssessment(DEFAULT_MODEL, PRESETS[preset]),
  model: DEFAULT_MODEL,
  ...extra,
});

/** A store with three plants, and the text of a file exported from it. */
function exported() {
  const storage = fakeStorage();
  const store = storeOver(storage);
  store.create(newPlant("Balanced", "balanced", { exampleOf: "balanced" }));
  store.create(newPlant("Line 3", "datapoor", { notes: 'QA lead: "recheck"\nnext quarter' }));
  store.create(newPlant("=Ready", "ready"));
  const data = store.exportData();
  const file = backupFile({ ...data, model: DEFAULT_MODEL, exportedAt: "2026-11-25T18:00:00.000Z" });
  return { storage, store, file, text: JSON.stringify(file, null, 2) };
}

/** The exported file, changed by edit(file), as text. */
function edited(edit) {
  const { file } = exported();
  const copy = clone(file);
  edit(copy);
  return JSON.stringify(copy);
}

/** Recomputes a model's hash after it has been edited, so the file passes the hash check. */
function rehash(file, edit) {
  const model = clone(file.models[HASH]);
  edit(model);
  const hash = modelHash(model);
  file.models = { [hash]: model };
  file.currentModel = hash;
  for (const plant of file.plants) plant.modelHash = hash;
}

const withoutIds = (plants) => plants.map(({ id, ...rest }) => rest);

describe("JSON export", () => {
  test("holds every plant in the stored shape, the models they use and the tool's model", () => {
    const { store, file } = exported();
    assert.equal(file.format, FORMAT);
    assert.equal(file.version, VERSION);
    assert.equal(file.currentModel, HASH);
    assert.deepEqual(file.models, { [HASH]: DEFAULT_MODEL });
    assert.deepEqual(file.plants, store.read().plants);
  });

  test("can hold a single plant", () => {
    const { store } = exported();
    const [, second] = store.read().plants;
    const data = store.exportData([second.id]);
    assert.equal(data.ok, true);
    assert.deepEqual(data.plants.map((plant) => plant.name), ["Line 3"]);
  });

  test("of a plant that no longer exists says so", () => {
    const { store } = exported();
    assert.deepEqual(store.exportData(["gone"]), { ok: false, message: MESSAGES.notFound });
  });

  test("with nothing saved still holds the tool's model", () => {
    const data = storeOver(fakeStorage()).exportData();
    const file = backupFile({ ...data, model: DEFAULT_MODEL, exportedAt: "2026-11-25T18:00:00.000Z" });
    assert.deepEqual(file.plants, []);
    assert.deepEqual(file.models, { [HASH]: DEFAULT_MODEL });
  });
});

describe("JSON round trip", () => {
  test("into an empty browser gives back the same plants, under new ids", () => {
    const { store, text } = exported();
    const parsed = parseBackup(text, options);
    assert.equal(parsed.ok, true);
    const target = storeOver(fakeStorage(), "new");
    const result = target.importPlants(parsed.plants, parsed.models);
    assert.equal(result.ok, true);
    assert.equal(result.added.length, 3);
    assert.deepEqual(withoutIds(target.read().plants), withoutIds(store.read().plants));
    assert.deepEqual(
      target.read().plants.map((plant) => plant.id),
      ["new-1", "new-2", "new-3"],
    );
    for (const plant of target.read().plants) {
      assert.equal(isStoredPlant(plant), true);
      assert.deepEqual(formFromPlant(DEFAULT_MODEL, plant).missing, []);
    }
  });

  test("records the model the plants were scored under", () => {
    const { text } = exported();
    const parsed = parseBackup(text, options);
    const storage = fakeStorage();
    storeOver(storage).importPlants(parsed.plants, parsed.models);
    assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)).models, { [HASH]: DEFAULT_MODEL });
  });

  test("into the browser it came from skips every plant and writes nothing", () => {
    const { storage, store, text } = exported();
    const before = storage.data.get(STORAGE_KEY);
    const parsed = parseBackup(text, options);
    const result = store.importPlants(parsed.plants, parsed.models);
    assert.equal(result.ok, true);
    assert.equal(result.added.length, 0);
    assert.equal(result.skipped.length, 3);
    assert.equal(storage.data.get(STORAGE_KEY), before);
  });

  test("never changes a saved plant: a taken name gets “(imported)”", () => {
    const { text } = exported();
    const storage = fakeStorage();
    const target = storeOver(storage, "own");
    const own = target.create(newPlant("LINE 3", "ready", { notes: "mine" })).plant;
    const parsed = parseBackup(text, options);
    const result = target.importPlants(parsed.plants, parsed.models);
    assert.deepEqual(
      result.added.map(({ plant, renamedFrom }) => [plant.name, renamedFrom]),
      [
        ["Balanced", null],
        ["Line 3 (imported)", "Line 3"],
        ["=Ready", null],
      ],
    );
    const plants = target.read().plants;
    assert.deepEqual(plants[0], own);
    assert.deepEqual(
      plants.map((plant) => plant.name),
      ["LINE 3", "Balanced", "Line 3 (imported)", "=Ready"],
    );
  });

  test("keeps nothing from a plant but its known fields", () => {
    const text = edited((file) => {
      file.plants[0].id = "<img src=x onerror=alert(1)>";
      file.plants[0].evil = "x";
    });
    const parsed = parseBackup(text, options);
    assert.equal(parsed.ok, true);
    assert.equal("evil" in parsed.plants[0], false);
    assert.equal("id" in parsed.plants[0], false);
    const target = storeOver(fakeStorage(), "new");
    target.importPlants(parsed.plants, parsed.models);
    assert.equal(target.read().plants[0].id, "new-1");
  });

  test("trims names, as saving does", () => {
    const parsed = parseBackup(edited((file) => (file.plants[1].name = "  Line 3  ")), options);
    assert.equal(parsed.plants[1].name, "Line 3");
  });
});

describe("planImport", () => {
  const plant = (name, preset = "balanced") => ({
    name,
    notes: "",
    createdAt: "2026-11-25T12:00:00.000Z",
    updatedAt: "2026-11-25T12:00:00.000Z",
    exampleOf: null,
    modelHash: HASH,
    ...keyedAssessment(DEFAULT_MODEL, PRESETS[preset]),
  });

  test("skips a plant listed twice in the file", () => {
    const plan = planImport([], [plant("A"), plant("A")]);
    assert.equal(plan.added.length, 1);
    assert.equal(plan.skipped.length, 1);
  });

  test("numbers repeated renames", () => {
    const plan = planImport([plant("A")], [plant("A", "ready"), plant("A", "datapoor")]);
    assert.deepEqual(
      plan.added.map((entry) => entry.plant.name),
      ["A (imported)", "A (imported 2)"],
    );
  });

  test("treats a plant with the same name but other scores or notes as a different plant", () => {
    const notes = { ...plant("A"), notes: "changed" };
    const plan = planImport([plant("A")], [plant("A", "ready"), notes]);
    assert.equal(plan.skipped.length, 0);
    assert.equal(plan.added.length, 2);
  });

  test("recognizes a saved plant renamed since, by its creation time", () => {
    const renamed = { ...plant("Line 3 (imported)"), updatedAt: "2026-11-26T09:00:00.000Z" };
    const plan = planImport([renamed], [plant("Line 3")]);
    assert.equal(plan.added.length, 0);
    assert.deepEqual(plan.skipped, [{ plant: plant("Line 3"), match: renamed }]);
  });

  test("adds a plant with the same scores but another name and creation time", () => {
    const duplicate = { ...plant("A (copy)"), createdAt: "2026-11-26T09:00:00.000Z" };
    const plan = planImport([duplicate], [plant("A")]);
    assert.equal(plan.added.length, 1);
  });
});

describe("JSON re-import", () => {
  test("after an import renamed a plant, importing the same file again adds nothing", () => {
    const { text } = exported();
    const storage = fakeStorage();
    const target = storeOver(storage, "own");
    target.create(newPlant("LINE 3", "ready"));
    const parsed = parseBackup(text, options);
    assert.equal(target.importPlants(parsed.plants, parsed.models).added.length, 3);
    const before = storage.data.get(STORAGE_KEY);
    const again = target.importPlants(parsed.plants, parsed.models);
    assert.equal(again.added.length, 0);
    assert.deepEqual(
      again.skipped.map(({ plant, match }) => [plant.name, match.name]),
      [
        ["Balanced", "Balanced"],
        ["Line 3", "Line 3 (imported)"],
        ["=Ready", "=Ready"],
      ],
    );
    assert.equal(storage.data.get(STORAGE_KEY), before);
  });
});

describe("JSON import rejects a bad file with a clear message", () => {
  const cases = [
    ["text that isn't JSON", () => "{ plants: oops", IMPORT_MESSAGES.notJson],
    ["JSON of another kind", () => JSON.stringify({ schema: 1, plants: [] }), IMPORT_MESSAGES.notOurs],
    ["an array", () => "[]", IMPORT_MESSAGES.notOurs],
    ["a version given as text", () => edited((file) => (file.version = "1")), IMPORT_MESSAGES.notOurs],
    ["a newer version", () => edited((file) => (file.version = VERSION + 1)), IMPORT_MESSAGES.newer],
    ["a file larger than any export", () => " ".repeat(MAX_FILE_BYTES + 1), IMPORT_MESSAGES.tooLarge],
    ["no plants list", () => edited((file) => delete file.plants), /missing parts/],
    ["a bad export date", () => edited((file) => (file.exportedAt = "yesterday")), /missing parts/],
    ["too many plants", () => edited((file) => (file.plants = Array(MAX_PLANTS + 1).fill(file.plants[0]))), /more than 500/],
    ["a score above the scale", () => edited((file) => (file.plants[1].scores.readiness.data = 7)), /Plant 2 \(“Line 3”\) has the score “7” for “Data availability & quality”; scores are whole numbers from 1 to 5\./],
    ["a score below the scale", () => edited((file) => (file.plants[0].scores.strategy.goals = 0)), /score “0”/],
    ["a fractional score", () => edited((file) => (file.plants[0].scores.risk.ethics = 3.5)), /score “3.5”/],
    ["a score given as text", () => edited((file) => (file.plants[0].scores.risk.ethics = "4")), /score “4”/],
    ["a missing score", () => edited((file) => delete file.plants[2].scores.economic.tco), /Plant 3 \(“=Ready”\) doesn't have one score for each criterion of Economic Case/],
    ["an unknown criterion", () => edited((file) => (file.plants[0].scores.economic.vibes = 5)), /each criterion of Economic Case/],
    ["an unknown priority", () => edited((file) => (file.plants[0].priorities.risk = "Urgent")), /priority “Urgent” for Risk & Governance; it must be Low, Med, High/],
    ["a missing priority", () => edited((file) => delete file.plants[0].priorities.strategy), /one priority for each of the five dimensions/],
    ["a sixth dimension", () => edited((file) => (file.plants[0].scores.extra = {})), /scores for exactly the five dimensions/],
    ["a plant with no name", () => edited((file) => (file.plants[0].name = "   ")), /Plant 1 has no name/],
    ["a name that is too long", () => edited((file) => (file.plants[0].name = "x".repeat(81))), /longer than 80/],
    ["notes that are too long", () => edited((file) => (file.plants[0].notes = "x".repeat(2001))), /notes/],
    ["notes that aren't text", () => edited((file) => (file.plants[0].notes = null)), /notes/],
    ["a bad date", () => edited((file) => (file.plants[0].createdAt = "2026-13-45T99:00:00Z")), /proper dates/],
    ["an unknown example plant", () => edited((file) => (file.plants[0].exampleOf = "made-up")), /example plant this tool doesn't have/],
    ["a plant that isn't an object", () => edited((file) => (file.plants[0] = "Line 3")), /Plant 1 isn't a saved plant/],
    ["a model that isn't in the file", () => edited((file) => (file.plants[0].modelHash = "00000000")), /isn't in the file/],
    ["a model with four dimensions", () => edited((file) => rehash(file, (model) => model.dimensions.pop())), /doesn't have this tool's 5 dimensions/],
    ["a model with a renamed dimension key", () => edited((file) => rehash(file, (model) => (model.dimensions[0].key = "vision"))), /5 dimensions/],
    ["a model on another scale", () => edited((file) => rehash(file, (model) => (model.scale.max = 10))), /from 1 to 5/],
    ["a model with a zero weight", () => edited((file) => rehash(file, (model) => (model.weights.Low = 0))), /weight that isn't a number above 0/],
    ["a model with another priority level", () => edited((file) => rehash(file, (model) => (model.weights.Urgent = 4))), /priority levels Low, Med, High/],
    ["a model with bands out of order", () => edited((file) => rehash(file, (model) => model.bands.reverse())), /highest first/],
    ["a model with an unknown band tone", () => edited((file) => rehash(file, (model) => (model.bands[0].tone = "red"))), /verdict band/],
    ["a model missing a build-vs-buy threshold", () => edited((file) => rehash(file, (model) => delete model.buildVsBuy.thresholds.buyOverall)), /build-vs-buy/],
    ["a model with no criteria in a dimension", () => edited((file) => rehash(file, (model) => (model.dimensions[2].criteria = []))), /no criteria/],
    ["a model with a criterion key of a special kind", () => edited((file) => rehash(file, (model) => (model.dimensions[0].criteria[0].key = "__proto__"))), /its own key/],
    ["a model changed by hand", () => edited((file) => (file.models[HASH].bands[0].min = 75)), /doesn't match its version code/],
    ["a model under a key of the wrong form", () => edited((file) => (file.models.__proto__x = file.models[HASH])), /wrong form/],
    ["no current model", () => edited((file) => (file.currentModel = "12345678")), /exported with/],
  ];

  for (const [label, text, expected] of cases) {
    test(label, () => {
      const parsed = parseBackup(text(), options);
      assert.equal(parsed.ok, false);
      if (expected instanceof RegExp) assert.match(parsed.message, expected);
      else assert.equal(parsed.message, expected);
    });
  }

  test("a model keyed “__proto__” is rejected and nothing is polluted", () => {
    const { file } = exported();
    const text = JSON.stringify(file).replace(`"models":{`, `"models":{"__proto__":{"polluted":true},`);
    const parsed = parseBackup(text, options);
    assert.equal(parsed.ok, false);
    assert.match(parsed.message, /wrong form/);
    assert.equal({}.polluted, undefined);
  });

  test("one bad plant rejects the whole file, so nothing is imported", () => {
    const parsed = parseBackup(edited((file) => (file.plants[2].scores.risk.ethics = 6)), options);
    assert.equal(parsed.ok, false);
    assert.equal("plants" in parsed, false);
  });
});

describe("JSON import writes all or nothing", () => {
  test("when storage is full, no plant is added and earlier plants are intact", () => {
    const { text } = exported();
    const storage = fakeStorage();
    const target = storeOver(storage);
    target.create(newPlant("Mine"));
    const before = storage.data.get(STORAGE_KEY);
    storage.failSet = Object.assign(new Error("full"), { name: "QuotaExceededError" });
    const parsed = parseBackup(text, options);
    assert.deepEqual(target.importPlants(parsed.plants, parsed.models), { ok: false, message: MESSAGES.full });
    storage.failSet = null;
    assert.equal(storage.data.get(STORAGE_KEY), before);
  });

  test("when storage is unavailable, it says so", () => {
    const { text } = exported();
    const parsed = parseBackup(text, options);
    assert.deepEqual(storeOver(null).importPlants(parsed.plants, parsed.models), {
      ok: false,
      message: MESSAGES.unavailable,
    });
  });

  test("a model that clashes with a different saved model under the same version code is refused", () => {
    const { text } = exported();
    const storage = fakeStorage();
    const lookalike = clone(DEFAULT_MODEL);
    lookalike.bands[0].text = "Different wording, same version code.";
    storage.data.set(
      STORAGE_KEY,
      JSON.stringify({ schema: 1, plants: [{ ...exported().store.read().plants[0], name: "Mine" }], models: { [HASH]: lookalike } }),
    );
    const before = storage.data.get(STORAGE_KEY);
    const parsed = parseBackup(text, options);
    assert.deepEqual(storeOver(storage).importPlants(parsed.plants, parsed.models), {
      ok: false,
      message: MESSAGES.modelClash,
    });
    assert.equal(storage.data.get(STORAGE_KEY), before);
  });
});

describe("the model a file was exported with", () => {
  test("is read back as currentModel, an edited model included", () => {
    const edited = clone(DEFAULT_MODEL);
    edited.weights.High = 4;
    const { file } = exported();
    const text = JSON.stringify(backupFile({ plants: file.plants, models: file.models, model: edited, exportedAt: file.exportedAt }));
    const parsed = parseBackup(text, options);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.currentModel, edited);
    assert.deepEqual(Object.keys(parsed.models), [HASH]); // only the models the plants use
  });

  test("a file with no plants still carries it", () => {
    const text = JSON.stringify(backupFile({ plants: [], models: {}, model: DEFAULT_MODEL, exportedAt: "2026-11-27T18:00:00.000Z" }));
    const parsed = parseBackup(text, options);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.plants, []);
    assert.deepEqual(parsed.currentModel, DEFAULT_MODEL);
  });
});

describe("modelProblem", () => {
  test("accepts the default model", () => {
    assert.equal(modelProblem(DEFAULT_MODEL, DEFAULT_MODEL), null);
  });

  test("accepts an edited model: other weights, thresholds, wording and criteria", () => {
    const model = clone(DEFAULT_MODEL);
    model.weights.High = 4;
    model.bands[1].min = 65;
    model.buildVsBuy.thresholds.buildReadiness = 75;
    model.dimensions[0].criteria[0].name = "Fit with plant goals";
    model.dimensions[1].criteria.push({ key: "payback-period", name: "Payback period", anchors: {} });
    model.dimensions[4].criteria.pop();
    assert.equal(modelProblem(model, DEFAULT_MODEL), null);
  });
});

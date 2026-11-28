import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_MODEL, PRESETS } from "../js/config.js";
import { keyedAssessment, modelHash } from "../js/plants.js";
import { draftFromModel, modelFromDraft } from "../js/settings.js";
import {
  MESSAGES,
  MODEL_KEY,
  MODEL_MESSAGES,
  MODEL_SCHEMA,
  SCHEMA,
  STORAGE_KEY,
  createModelStore,
  createStore,
} from "../js/store.js";

/** A localStorage stand-in. Set failGet or failSet to an error to make that call throw it. */
function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    failGet: null,
    failSet: null,
    getItem(key) {
      if (this.failGet) throw this.failGet;
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      if (this.failSet) throw this.failSet;
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

const quotaError = () => Object.assign(new Error("full"), { name: "QuotaExceededError" });

/** A store with predictable ids and times: id-1, id-2, … and one minute apart. */
function storeOver(storage) {
  let ids = 0;
  let minutes = 0;
  return createStore(storage, {
    newId: () => `id-${++ids}`,
    now: () => new Date(Date.UTC(2026, 10, 25, 12, minutes++)).toISOString(),
  });
}

const assessment = (preset = "balanced") => keyedAssessment(DEFAULT_MODEL, PRESETS[preset]);
const newPlant = (name, extra = {}) => ({ name, assessment: assessment(), model: DEFAULT_MODEL, ...extra });
const stored = (storage) => JSON.parse(storage.data.get(STORAGE_KEY));
const names = (store) => store.read().plants.map((plant) => plant.name);

describe("saving and reading plants", () => {
  test("an empty storage has no plants", () => {
    const read = storeOver(fakeStorage()).read();
    assert.equal(read.status, "ok");
    assert.deepEqual(read.plants, []);
    assert.equal(read.hidden, 0);
  });

  test("create stores the agreed shape", () => {
    const storage = fakeStorage();
    const result = storeOver(storage).create(newPlant("  Line 3  ", { notes: "QA lead", exampleOf: "balanced" }));
    assert.equal(result.ok, true);
    const record = stored(storage);
    assert.equal(record.schema, SCHEMA);
    assert.deepEqual(record.plants[0], {
      id: "id-1",
      name: "Line 3",
      notes: "QA lead",
      createdAt: "2026-11-25T12:00:00.000Z",
      updatedAt: "2026-11-25T12:00:00.000Z",
      exampleOf: "balanced",
      modelHash: modelHash(DEFAULT_MODEL),
      ...assessment(),
    });
    assert.deepEqual(record.models, { [modelHash(DEFAULT_MODEL)]: DEFAULT_MODEL });
  });

  test("plants survive a reload (a new store over the same storage)", () => {
    const storage = fakeStorage();
    const store = storeOver(storage);
    store.create(newPlant("A"));
    store.create(newPlant("B"));
    store.create(newPlant("C"));
    const reloaded = storeOver(storage);
    assert.deepEqual(names(reloaded), ["A", "B", "C"]);
    assert.deepEqual(reloaded.read().plants[1].scores, assessment().scores);
  });

  test("a duplicate name is refused and nothing is written", () => {
    const storage = fakeStorage();
    const store = storeOver(storage);
    store.create(newPlant("Line 3"));
    const before = storage.data.get(STORAGE_KEY);
    const result = store.create(newPlant("LINE 3"));
    assert.equal(result.ok, false);
    assert.match(result.message, /already called/);
    assert.equal(storage.data.get(STORAGE_KEY), before);
  });

  test("returned plants are copies, so editing them changes nothing stored", () => {
    const store = storeOver(fakeStorage());
    store.create(newPlant("A"));
    store.read().plants[0].name = "Changed";
    assert.deepEqual(names(store), ["A"]);
  });
});

describe("changing plants", () => {
  test("rename keeps everything else and refreshes updatedAt", () => {
    const store = storeOver(fakeStorage());
    const { plant } = store.create(newPlant("A"));
    const renamed = store.rename(plant.id, "B").plant;
    assert.equal(renamed.name, "B");
    assert.equal(renamed.createdAt, plant.createdAt);
    assert.notEqual(renamed.updatedAt, plant.updatedAt);
    assert.deepEqual(renamed.scores, plant.scores);
  });

  test("rename to its own name in another case is allowed; to another plant's is not", () => {
    const store = storeOver(fakeStorage());
    const a = store.create(newPlant("Line A")).plant;
    store.create(newPlant("Line B"));
    assert.equal(store.rename(a.id, "LINE A").ok, true);
    assert.match(store.rename(a.id, "line b").message, /already called/);
  });

  test("update replaces scores, notes and the example label", () => {
    const store = storeOver(fakeStorage());
    const { plant } = store.create(newPlant("A", { exampleOf: "balanced" }));
    const result = store.update(plant.id, {
      notes: "Rescored",
      assessment: assessment("ready"),
      model: DEFAULT_MODEL,
      exampleOf: null,
    });
    assert.equal(result.ok, true);
    const [saved] = store.read().plants;
    assert.equal(saved.notes, "Rescored");
    assert.equal(saved.exampleOf, null);
    assert.deepEqual(saved.scores, assessment("ready").scores);
  });

  test("duplicate copies everything under a new id and name, after the original", () => {
    const store = storeOver(fakeStorage());
    const a = store.create(newPlant("A", { notes: "n", exampleOf: "ready" })).plant;
    store.create(newPlant("B"));
    const copy = store.duplicate(a.id).plant;
    assert.notEqual(copy.id, a.id);
    assert.equal(copy.name, "A (copy)");
    assert.equal(copy.notes, "n");
    assert.equal(copy.exampleOf, "ready");
    assert.deepEqual(copy.scores, a.scores);
    assert.deepEqual(names(store), ["A", "A (copy)", "B"]);
  });

  test("remove deletes only that plant", () => {
    const store = storeOver(fakeStorage());
    store.create(newPlant("A"));
    const b = store.create(newPlant("B")).plant;
    store.create(newPlant("C"));
    assert.equal(store.remove(b.id).ok, true);
    assert.deepEqual(names(store), ["A", "C"]);
  });

  test("changing a plant that no longer exists says so", () => {
    const store = storeOver(fakeStorage());
    for (const result of [store.rename("gone", "X"), store.duplicate("gone"), store.remove("gone")]) {
      assert.deepEqual(result, { ok: false, message: MESSAGES.notFound });
    }
  });

  test("a change made in another tab is kept, not overwritten", () => {
    const storage = fakeStorage();
    const tabOne = storeOver(storage);
    const tabTwo = createStore(storage, { newId: () => "other-tab" });
    tabOne.create(newPlant("A"));
    tabTwo.create(newPlant("B"));
    tabOne.create(newPlant("C"));
    assert.deepEqual(names(tabOne), ["A", "B", "C"]);
  });
});

describe("model copies", () => {
  test("each model is stored once, and dropped when no plant uses it", () => {
    const storage = fakeStorage();
    const store = storeOver(storage);
    const edited = structuredClone(DEFAULT_MODEL);
    edited.weights.High = 4;
    const a = store.create(newPlant("A")).plant;
    store.create(newPlant("B"));
    const c = store.create(newPlant("C", { model: edited })).plant;
    assert.deepEqual(Object.keys(stored(storage).models).sort(), [modelHash(DEFAULT_MODEL), modelHash(edited)].sort());
    assert.equal(c.modelHash, modelHash(edited));
    store.remove(c.id);
    assert.deepEqual(Object.keys(stored(storage).models), [modelHash(DEFAULT_MODEL)]);
    store.update(a.id, { assessment: assessment(), model: edited });
    assert.equal(Object.keys(stored(storage).models).length, 2);
  });
});

describe("when storage fails", () => {
  test("no storage at all: reads report it and changes are refused", () => {
    const store = storeOver(null);
    assert.equal(store.read().status, "unavailable");
    assert.deepEqual(store.create(newPlant("A")), { ok: false, message: MESSAGES.unavailable });
  });

  test("storage that throws on access is treated as unavailable", () => {
    const storage = fakeStorage();
    storage.failGet = new Error("SecurityError");
    const store = storeOver(storage);
    assert.equal(store.read().status, "unavailable");
    assert.equal(store.create(newPlant("A")).message, MESSAGES.unavailable);
  });

  test("full storage: the save fails with a clear message and earlier plants are intact", () => {
    const storage = fakeStorage();
    const store = storeOver(storage);
    store.create(newPlant("A"));
    storage.failSet = quotaError();
    assert.deepEqual(store.create(newPlant("B")), { ok: false, message: MESSAGES.full });
    storage.failSet = null;
    assert.deepEqual(names(store), ["A"]);
  });

  test("Firefox's quota error is recognised too", () => {
    const storage = fakeStorage();
    storage.failSet = Object.assign(new Error("full"), { name: "NS_ERROR_DOM_QUOTA_REACHED" });
    assert.equal(storeOver(storage).create(newPlant("A")).message, MESSAGES.full);
  });

  test("any other write failure is reported, not thrown", () => {
    const storage = fakeStorage();
    storage.failSet = new Error("odd");
    assert.deepEqual(storeOver(storage).create(newPlant("A")), { ok: false, message: MESSAGES.writeFailed });
  });

  for (const [label, raw] of [
    ["not JSON", "{plants: oops"],
    ["JSON of another shape", JSON.stringify({ hello: "world" })],
    ["an older or unknown schema", JSON.stringify({ schema: 0, plants: [] })],
  ]) {
    test(`unreadable data (${label}) is set aside untouched, reported once, and saving starts fresh`, () => {
      const storage = fakeStorage({ [STORAGE_KEY]: raw });
      const store = storeOver(storage);
      const first = store.read();
      assert.equal(first.status, "ok");
      assert.equal(first.notice, MESSAGES.setAside);
      assert.equal(storage.data.has(STORAGE_KEY), false);
      const backup = [...storage.data.keys()].find((key) => key.startsWith(`${STORAGE_KEY}:unreadable-`));
      assert.equal(storage.data.get(backup), raw);
      assert.equal(store.read().notice, null);
      assert.equal(store.create(newPlant("A")).ok, true);
      assert.equal(storage.data.get(backup), raw);
    });
  }

  test("unreadable data that can't be set aside locks saving, so it is never overwritten", () => {
    const storage = fakeStorage({ [STORAGE_KEY]: "garbage" });
    storage.failSet = quotaError();
    const store = storeOver(storage);
    assert.equal(store.read().status, "locked");
    assert.deepEqual(store.create(newPlant("A")), { ok: false, message: MESSAGES.locked });
    assert.equal(storage.data.get(STORAGE_KEY), "garbage");
    // Once storage accepts writes again, the next read sets the data aside as usual.
    storage.failSet = null;
    assert.equal(store.read().notice, MESSAGES.setAside);
  });

  test("data from a newer version is neither read nor overwritten", () => {
    const raw = JSON.stringify({ schema: SCHEMA + 1, plants: [{ anything: true }], models: {} });
    const storage = fakeStorage({ [STORAGE_KEY]: raw });
    const store = storeOver(storage);
    const read = store.read();
    assert.equal(read.status, "newer");
    assert.deepEqual(read.plants, []);
    assert.deepEqual(store.create(newPlant("A")), { ok: false, message: MESSAGES.newer });
    assert.equal(storage.data.get(STORAGE_KEY), raw);
    assert.equal(storage.data.size, 1);
  });

  test("a malformed plant is hidden, counted, and kept through later saves", () => {
    const good = storeOver(fakeStorage());
    good.create(newPlant("A"));
    const malformed = { id: "bad", name: 42 };
    const storage = fakeStorage({
      [STORAGE_KEY]: JSON.stringify({
        schema: SCHEMA,
        plants: [malformed, ...good.read().plants],
        models: { [modelHash(DEFAULT_MODEL)]: DEFAULT_MODEL },
      }),
    });
    const store = storeOver(storage);
    const read = store.read();
    assert.deepEqual(read.plants.map((plant) => plant.name), ["A"]);
    assert.equal(read.hidden, 1);
    store.create(newPlant("B"));
    assert.deepEqual(stored(storage).plants[0], malformed);
    assert.equal(store.read().hidden, 1);
  });
});

describe("model copies for the list and comparison", () => {
  test("read() gives the model each plant was saved under", () => {
    const storage = fakeStorage();
    const store = storeOver(storage);
    const edited = structuredClone(DEFAULT_MODEL);
    edited.weights.High = 4;
    store.create(newPlant("A"));
    store.create(newPlant("B", { model: edited }));
    const { models } = store.read();
    assert.deepEqual(models, { [modelHash(DEFAULT_MODEL)]: DEFAULT_MODEL, [modelHash(edited)]: edited });
    models[modelHash(edited)].weights.High = 9;
    assert.equal(store.read().models[modelHash(edited)].weights.High, 4);
  });

  test("a plant whose model copy is missing gets none", () => {
    const plant = storeOver(fakeStorage()).create(newPlant("A")).plant;
    const storage = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ schema: SCHEMA, plants: [plant], models: {} }) });
    assert.deepEqual(storeOver(storage).read().models, {});
  });
});

describe("the scoring model store", () => {
  /** A model store with times one minute apart. */
  function modelStoreOver(storage) {
    let minutes = 0;
    return createModelStore(storage, { now: () => new Date(Date.UTC(2026, 10, 27, 12, minutes++)).toISOString() });
  }
  /** The default model with Pilot starting at 65 and build vs. buy in step. */
  function editedModel() {
    const draft = draftFromModel(DEFAULT_MODEL);
    draft.bands[1] = "65";
    draft.thresholds.buyOverall = "65";
    draft.thresholds.buildOverall = "65";
    return modelFromDraft(DEFAULT_MODEL, draft).model;
  }
  const DEFAULT_HASH = modelHash(DEFAULT_MODEL);

  test("with nothing stored, the default model is in use", () => {
    const read = modelStoreOver(fakeStorage()).read();
    assert.equal(read.status, "ok");
    assert.equal(read.edited, false);
    assert.equal(read.hash, DEFAULT_HASH);
    assert.deepEqual(read.model, DEFAULT_MODEL);
    assert.equal(read.savedAt, null);
  });

  test("an edited model is stored whole, under its own key, and survives a reload", () => {
    const storage = fakeStorage();
    const model = editedModel();
    assert.deepEqual(modelStoreOver(storage).save(model), { ok: true, kept: true });
    assert.deepEqual(JSON.parse(storage.data.get(MODEL_KEY)), { schema: MODEL_SCHEMA, savedAt: "2026-11-27T12:00:00.000Z", model });
    const read = modelStoreOver(storage).read();
    assert.equal(read.edited, true);
    assert.equal(read.hash, modelHash(model));
    assert.deepEqual(read.model, model);
    assert.equal(read.savedAt, "2026-11-27T12:00:00.000Z");
  });

  test("it is kept apart from the saved plants, which keep their own models", () => {
    const storage = fakeStorage();
    const plants = storeOver(storage);
    modelStoreOver(storage).save(editedModel());
    plants.create(newPlant("A"));
    plants.remove(plants.read().plants[0].id);
    assert.ok(storage.data.has(MODEL_KEY));
    assert.equal(modelStoreOver(storage).read().edited, true);
  });

  test("Restore defaults removes the stored model", () => {
    const storage = fakeStorage();
    const store = modelStoreOver(storage);
    store.save(editedModel());
    assert.deepEqual(store.restoreDefaults(), { ok: true, kept: true });
    assert.equal(storage.data.has(MODEL_KEY), false);
    assert.equal(store.read().edited, false);
  });

  test("saving a model identical to the default removes the stored model too", () => {
    const storage = fakeStorage();
    const store = modelStoreOver(storage);
    store.save(editedModel());
    store.save(structuredClone(DEFAULT_MODEL));
    assert.equal(storage.data.size, 0);
  });

  test("a model that breaks the Settings rules is refused and nothing is written", () => {
    const storage = fakeStorage();
    const bad = structuredClone(DEFAULT_MODEL);
    bad.bands[1].min = 65; // "Lean buy" left at 60: out of step
    assert.deepEqual(modelStoreOver(storage).save(bad), { ok: false, message: MODEL_MESSAGES.invalid });
    assert.equal(storage.data.size, 0);
  });

  test("returned models are copies", () => {
    const storage = fakeStorage();
    const store = modelStoreOver(storage);
    store.save(editedModel());
    store.read().model.weights.High = 9;
    assert.equal(store.read().model.weights.High, 3);
    store.read().model.bands.pop();
    assert.equal(store.read().model.bands.length, 4);
  });

  test("blocked storage: the default is used, and a saved model lasts for this page only", () => {
    const store = modelStoreOver(null);
    const read = store.read();
    assert.equal(read.status, "unavailable");
    assert.equal(read.message, MODEL_MESSAGES.unavailable);
    assert.equal(read.edited, false);
    const model = editedModel();
    assert.deepEqual(store.save(model), { ok: true, kept: false, message: MODEL_MESSAGES.unavailable });
    assert.deepEqual(store.read().model, model);
    store.restoreDefaults();
    assert.equal(store.read().edited, false);
    assert.equal(modelStoreOver(null).read().edited, false);
  });

  test("storage that throws on reading is treated as blocked", () => {
    const storage = fakeStorage();
    storage.failGet = new Error("SecurityError");
    assert.equal(modelStoreOver(storage).read().status, "unavailable");
  });

  test("full storage: the save fails with a clear message and the stored model is intact", () => {
    const storage = fakeStorage();
    const store = modelStoreOver(storage);
    store.save(editedModel());
    const before = storage.data.get(MODEL_KEY);
    const other = editedModel();
    other.weights.High = 4;
    storage.failSet = quotaError();
    assert.deepEqual(store.save(other), { ok: false, message: MODEL_MESSAGES.full });
    storage.failSet = new Error("odd");
    assert.deepEqual(store.save(other), { ok: false, message: MODEL_MESSAGES.writeFailed });
    storage.failSet = null;
    assert.equal(storage.data.get(MODEL_KEY), before);
  });

  test("an unreadable stored model is set aside unchanged, reported once, and the default used", () => {
    const storage = fakeStorage({ [MODEL_KEY]: "{ not json" });
    const store = modelStoreOver(storage);
    const read = store.read();
    assert.equal(read.status, "ok");
    assert.equal(read.edited, false);
    assert.equal(read.notice, MODEL_MESSAGES.setAside);
    assert.equal(storage.data.get(`${MODEL_KEY}:unreadable-2026-11-27T12:00:00.000Z`), "{ not json");
    assert.equal(storage.data.has(MODEL_KEY), false);
    assert.equal(store.read().notice, null);
  });

  test("a stored model that breaks the rules (edited by hand) is set aside too", () => {
    const bad = structuredClone(DEFAULT_MODEL);
    bad.buildVsBuy.thresholds.notYetBelow = 45;
    const raw = JSON.stringify({ schema: MODEL_SCHEMA, savedAt: "2026-11-27T12:00:00.000Z", model: bad });
    const storage = fakeStorage({ [MODEL_KEY]: raw });
    const read = modelStoreOver(storage).read();
    assert.equal(read.hash, DEFAULT_HASH);
    assert.equal(read.notice, MODEL_MESSAGES.setAside);
    assert.deepEqual([...storage.data.values()], [raw]);
    assert.equal(storage.data.has(MODEL_KEY), false);
  });

  test("a model saved by a newer version is neither read nor overwritten", () => {
    const raw = JSON.stringify({ schema: MODEL_SCHEMA + 1, model: "future" });
    const storage = fakeStorage({ [MODEL_KEY]: raw });
    const store = modelStoreOver(storage);
    const read = store.read();
    assert.equal(read.status, "newer");
    assert.equal(read.message, MODEL_MESSAGES.newer);
    assert.equal(read.hash, DEFAULT_HASH);
    assert.deepEqual(store.save(editedModel()), { ok: false, message: MODEL_MESSAGES.newer });
    assert.deepEqual(store.restoreDefaults(), { ok: false, message: MODEL_MESSAGES.newer });
    assert.equal(storage.data.get(MODEL_KEY), raw);
    assert.equal(storage.data.size, 1);
  });

  test("an unreadable model that can't be set aside locks saving, so it is never overwritten", () => {
    const storage = fakeStorage({ [MODEL_KEY]: "{ not json" });
    storage.failSet = quotaError();
    const store = modelStoreOver(storage);
    assert.equal(store.read().status, "locked");
    assert.deepEqual(store.save(editedModel()), { ok: false, message: MODEL_MESSAGES.locked });
    assert.equal(storage.data.get(MODEL_KEY), "{ not json");
    assert.equal(storage.data.size, 1);
  });
});

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_MODEL } from "../js/config.js";
import { buildVsBuy } from "../js/model.js";
import {
  buildVsBuyReason,
  callExplanation,
  callLabel,
  dateStamp,
  fileSlug,
  methodSentences,
  shownAgainst,
} from "../js/report.js";
import { draftFromModel, modelFromDraft } from "../js/settings.js";

const clone = (value) => structuredClone(value);

describe("build-vs-buy call text", () => {
  test("splits into the call and its explanation", () => {
    const text = DEFAULT_MODEL.buildVsBuy.outcomes.prepareThenBuy;
    assert.equal(callLabel(text), "Prepare, then buy");
    assert.equal(callExplanation(text), "pilot a vendor system on one line before any larger commitment.");
    assert.equal(callExplanation("No dash here"), "");
  });
});

describe("shownAgainst", () => {
  test("rounds as usual when that doesn't cross the threshold", () => {
    assert.equal(shownAgainst(41.67, 70), "42");
    assert.equal(shownAgainst(83.33, 70), "83");
    assert.equal(shownAgainst(70, 70), "70");
  });

  test("keeps a score just below the threshold below it", () => {
    assert.equal(shownAgainst(69.64, 70), "69.6");
    assert.equal(shownAgainst(69.99, 70), "69.9");
  });

  test("keeps a score just above a fractional threshold above it", () => {
    assert.equal(shownAgainst(70.3, 70.5), "70");
    assert.equal(shownAgainst(70.52, 70.5), "71");
    assert.equal(shownAgainst(70.3, 70.2), "70.3");
  });
});

describe("buildVsBuyReason", () => {
  const reason = (overall, readiness, model = DEFAULT_MODEL) => buildVsBuyReason(model, overall, readiness);

  test("explains each call in the default thresholds", () => {
    assert.equal(reason(35, 20), "The overall score, 35, is below 40.");
    assert.equal(
      reason(55, 41.67),
      "The overall score, 55, is 40 or more but below 60, where Lean buy starts. Leaning build would need Organizational Readiness of 70 or more (it is 42) and an overall score of 60 or more.",
    );
    assert.equal(
      reason(62, 58.33),
      "The overall score, 62, is 60 or more, where Lean buy starts. Leaning build would need Organizational Readiness of 70 or more (it is 58).",
    );
    assert.equal(
      reason(81, 83.33),
      "The overall score, 81, is 60 or more, and Organizational Readiness is 83, at least the 70 needed to lean build.",
    );
  });

  test("matches the call for every overall score and readiness", () => {
    const opening = {
      notYet: /is below 40\.$/,
      build: /at least the 70 needed to lean build\.$/,
      buy: /is 60 or more, where Lean buy starts\./,
      prepareThenBuy: /is 40 or more but below 60, where Lean buy starts\./,
    };
    for (let overall = 0; overall <= 100; overall++) {
      for (let k = 0; k <= 48; k++) {
        const readiness = (k / 48) * 100; // up to 12 criteria: every score a dimension can have
        const { key } = buildVsBuy(overall, readiness, DEFAULT_MODEL.buildVsBuy);
        assert.match(reason(overall, readiness), opening[key], `overall ${overall}, readiness ${readiness}`);
      }
    }
  });

  test("never states a readiness figure on the wrong side of the threshold", () => {
    for (let k = 0; k <= 1000; k++) {
      const readiness = k / 10 + 0.04;
      const text = reason(65, readiness);
      const figure = text.match(/\(it is ([\d.]+)\)/);
      if (figure) assert.ok(Number(figure[1]) < 70, text);
    }
  });

  test("follows thresholds from the model it is given", () => {
    const model = clone(DEFAULT_MODEL);
    Object.assign(model.buildVsBuy.thresholds, { notYetBelow: 30, buildReadiness: 80, buildOverall: 70, buyOverall: 50 });
    assert.equal(reason(25, 10, model), "The overall score, 25, is below 30.");
    assert.match(reason(65, 85, model), /is 50 or more, where Lean buy starts\. Leaning build would need an overall score of 70 or more\.$/);
    assert.match(reason(45, 10, model), /is 30 or more but below 50/);
  });
});

describe("methodSentences", () => {
  test("describe the default model", () => {
    const text = methodSentences(DEFAULT_MODEL).join(" ");
    assert.match(text, /scored from 1 \(weak\) to 5 \(strong\)/);
    assert.match(text, /weighted by priority \(Low 1, Med 2 and High 3\)/);
    assert.match(text, /Adopt & Scale 80 and above, Pilot 60–79, Prepare 40–59 and Not Ready below 40/);
    assert.match(text, /“Not yet” below 40/);
    assert.match(text, /“Lean buy” at 60 or more/);
    assert.match(text, /weight × \(100 − score\)/);
  });

  test("follow a model edited in Settings, build vs. buy included", () => {
    const draft = draftFromModel(DEFAULT_MODEL);
    draft.bands = ["85", "65", "45"];
    Object.assign(draft.thresholds, { notYetBelow: "45", buyOverall: "65", buildOverall: "70", buildReadiness: "75" });
    draft.weights.Low = "0.5";
    const { model } = modelFromDraft(DEFAULT_MODEL, draft);
    const text = methodSentences(model).join(" ");
    assert.match(text, /Low 0\.5, Med 2 and High 3/);
    assert.match(text, /Adopt & Scale 85 and above, Pilot 65–84, Prepare 45–64 and Not Ready below 45/);
    assert.match(text, /“Not yet” below 45; “Lean build \/ custom” at an overall score of 70 or more with Organizational Readiness at 75 or more; otherwise “Lean buy” at 65 or more/);
    assert.equal(buildVsBuyReason(model, 66, 80), "The overall score, 66, is 65 or more, where Lean buy starts. Leaning build would need an overall score of 70 or more.");
  });

  test("follow an edited model", () => {
    const model = clone(DEFAULT_MODEL);
    model.weights.High = 4;
    model.bands[1].min = 65;
    const text = methodSentences(model).join(" ");
    assert.match(text, /High 4/);
    assert.match(text, /Pilot 65–79, Prepare 40–64/);
  });
});

describe("file names", () => {
  test("make a plant name safe for a file", () => {
    assert.equal(fileSlug("Planta Querétaro — Línea 3!"), "planta-queretaro-linea-3");
    assert.equal(fileSlug("../../etc/passwd"), "etc-passwd");
    assert.equal(fileSlug("***"), "plant");
    assert.equal(fileSlug("x".repeat(60)).length, 40);
  });

  test("date stamps are year-month-day", () => {
    assert.equal(dateStamp(new Date(2026, 0, 5)), "2026-01-05");
  });
});

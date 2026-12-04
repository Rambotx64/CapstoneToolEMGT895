# AI Adoption Readiness Scorecard

A decision-support tool for engineering managers deciding whether, when and how to adopt AI in manufacturing quality control. You score a plant on fifteen criteria grouped into five management dimensions, and set how much each dimension matters to the decision. The tool returns:

- a **readiness verdict**: Adopt & Scale, Pilot, Prepare or Not Ready
- a **build-vs-buy call**: whether to build a custom solution, buy a proven vendor system, prepare first, or wait
- the **biggest gap to close**: the dimension whose improvement would raise the overall score most

It was built for the EMGT 895 capstone, "An Engineering Manager's Framework for Adopting AI in Manufacturing Quality Control" (KU Edwards).

**Use it online:** <https://rambotx64.github.io/CapstoneToolEMGT895/>

> **Example data only.** Every figure that ships with this tool is an **example plant**, not real data. That includes the scores shown when the page opens, the three example plants (Balanced mid-size, Data-poor plant and High-readiness plant) and the worked example in this README. They were made up to show how the tool works and describe no real plant.

## The five dimensions

| Dimension | The question it asks | Criteria (each scored 1–5) |
|---|---|---|
| Strategic Fit | Does adopting AI inspection align with the plant's goals and priorities? | Alignment with operational & business goals · Priority vs. competing initiatives · Clarity of the problem AI would solve |
| Economic Case | Is the investment justified, funded, and understood? | Strength of the ROI / payback case · Budget & capital-approval path · Total-cost-of-ownership clarity |
| Organizational Readiness | Can the organization actually support and sustain it? | Data availability & quality · Technical skills / talent to support it · Process & infrastructure maturity |
| Workforce & Change | Are the people ready, and is the change led? | Workforce acceptance (low resistance) · Change-management & training plan · Leadership sponsorship |
| Risk & Governance | Are reliability, accountability, and ethics handled? | Reliability & accountability for AI decisions · Data security & compliance · Ethics & quality-liability handling |

Each criterion has scoring guidance ("How to score") that describes a plant scoring 1, 3 and 5; a 2 or 4 falls between those descriptions.

## How scores are computed

These are the tool's default rules. They are defined in [`js/config.js`](js/config.js) and applied by [`js/model.js`](js/model.js), and the unit tests in [`tests/`](tests/) hold them in place.

1. **Criteria.** Each criterion is scored from 1 (weak) to 5 (strong).
2. **Dimension score.** The mean of the dimension's criterion scores, scaled to 0–100: `(mean − 1) ÷ 4 × 100`. A mean of 1 gives 0, a mean of 3 gives 50, and a mean of 5 gives 100.
3. **Overall score.** The mean of the five dimension scores, weighted by the priority you give each dimension (**Low = 1, Med = 2, High = 3**), rounded to a whole number. A High-priority dimension counts three times as much as a Low one.
4. **Readiness verdict.** Set by the overall score:

   | Overall score | Verdict | What it means |
   |---|---|---|
   | 80 and above | Adopt & Scale | Strong readiness across the board — proceed toward a phased scale-up. |
   | 60–79 | Pilot | Ready enough to pilot on one contained line, then expand on evidence. |
   | 40–59 | Prepare | Promising, but close the weak dimensions before committing capital. |
   | Below 40 | Not Ready | Foundational gaps make this the wrong time — build the base first. |

5. **Build vs. buy.** Set by the overall score and the Organizational Readiness score (the dimension that shows whether the plant has the data, skills and infrastructure to own a custom system). The rules are checked in this order, and the first that applies decides:

   | Rule | Call |
   |---|---|
   | Overall below 40 | **Not yet** — the case and the foundation aren't there. Revisit after closing the gaps. |
   | Overall 60 or more **and** Organizational Readiness 70 or more | **Lean build / custom** — you have the data and skills to own and adapt the solution. |
   | Overall 60 or more | **Lean buy** — adopt a proven vendor system; you're ready to run it but not to build it. |
   | Otherwise (overall 40–59) | **Prepare, then buy** — pilot a vendor system on one line before any larger commitment. |

   The thresholds line up with the verdict bands, so the call never contradicts the verdict: Not Ready always reads "Not yet", Prepare always reads "Prepare, then buy", and Pilot or Adopt & Scale reads "Lean buy", or "Lean build / custom" when Organizational Readiness is 70 or more.

6. **Biggest gap to close.** The dimension with the most priority-weighted points missing, `weight × (100 − score)`. This is the dimension whose improvement would raise the overall score most, so a weak High-priority dimension is flagged ahead of an equally weak Low-priority one. If two dimensions tie, the one listed first in the table above is named.

### Worked example (example plant, not real data)

The "Balanced mid-size" example plant. Scores are shown to one decimal place; the tool works with the unrounded values and rounds only the overall score.

| Dimension | Criterion scores | Dimension score | Priority (weight) | Points missing × weight |
|---|---|---|---|---|
| Strategic Fit | 4, 4, 5 | 83.3 | High (3) | 3 × 16.7 = 50.0 |
| Economic Case | 3, 3, 2 | 41.7 | Med (2) | 2 × 58.3 = 116.7 |
| Organizational Readiness | 2, 2, 3 | 33.3 | Med (2) | 2 × 66.7 = **133.3** |
| Workforce & Change | 3, 4, 3 | 58.3 | Med (2) | 2 × 41.7 = 83.3 |
| Risk & Governance | 3, 2, 3 | 41.7 | Med (2) | 2 × 58.3 = 116.7 |

- Overall: (83.3 × 3 + 41.7 × 2 + 33.3 × 2 + 58.3 × 2 + 41.7 × 2) ÷ (3 + 2 + 2 + 2 + 2) = 600 ÷ 11 = 54.5, which rounds to **55**.
- Verdict: **Prepare** (40–59).
- Build vs. buy: **Prepare, then buy**. The overall score is at least 40 but below 60.
- Biggest gap: **Organizational Readiness**, with 133.3 weighted points missing.

The other two example plants score 35 (Not Ready, "Not yet") and 81 (Adopt & Scale, "Lean build / custom").

## The scoring model can be edited, and each version is tracked

The **Scoring model** section of the page lets you change:

- the priority weights (any number above 0, up to 100)
- where each verdict band starts (whole numbers, each band starting below the one above it)
- the build-vs-buy thresholds. They must stay in step with the bands, so the call still never contradicts the verdict: "Not yet" applies below the start of Prepare, "Lean buy" starts at the start of Pilot, and "Lean build" needs at least the start of Pilot.
- the criteria: rename them, rewrite their 1, 3 and 5 guidance, and add or remove criteria (each dimension keeps at least one and at most 30). The five dimensions themselves are fixed.

**Restore defaults** returns to the rules above. An edited model applies in this browser only; **Download this model** saves it as a file you can share or use elsewhere.

Every model has an eight-character **version code** worked out from its full content. The default model's code is `958c90d6`, and any change to a weight, threshold, criterion or its wording gives a different code. Each saved plant records the code of the model it was saved under. Saved plants are always re-scored under the model in use; a plant saved under a different model is marked "Different model", with what changed and, if its result differed, the result it had when saved. Comparisons warn when the plants being compared were saved under different models, and printed reports show the version code.

## Saving, comparing and exporting

- **Save** an assessment under a plant name with optional notes. Saved plants can be loaded, renamed, duplicated and deleted (deleting asks first).
- **Compare** two to four saved plants side by side: an overlaid radar chart and a table of dimension scores, verdicts and build-vs-buy calls.
- **Print report** gives a one-to-two-page report; choose "Save as PDF" in the print dialog to keep it as a file.
- **Download CSV** opens in Excel or another spreadsheet. **Download JSON** is a backup this tool can import again.

### Your saved plants stay in this browser

There are no accounts and no server. The scores, names and notes you enter are never sent anywhere; the page's only outside request is for its fonts, from Google Fonts. Saved plants and an edited model are kept in this browser's local storage, which means:

- they are on this device, in this browser, only. A different browser, computer or phone won't see them.
- clearing the browser's site data deletes them, and a private window forgets them when it closes.

**Download JSON** is the backup: keep the file, and use **Import from JSON…** to bring the plants back, here or in another browser. Import only adds plants and never changes one already saved.

## Run it locally

The tool is plain HTML, CSS and JavaScript, with no build step and no dependencies. It uses JavaScript modules, which browsers won't load from a file opened directly, so serve the folder with any static web server. For example, from this folder, either:

```sh
npx serve
```

and open the address it prints (`npx` downloads the `serve` package from npm the first time), or:

```sh
python -m http.server 8000
```

and open <http://localhost:8000/>.

## Run the tests

The scoring rules are pure functions with unit tests. They need Node.js and nothing else (they use Node's built-in test runner, and were run on Node 26):

```sh
node --test tests/
```

The tests check that the three example plants get the same dimension scores, overall scores and verdicts as in the original prototype (55 Prepare, 35 Not Ready, 81 Adopt & Scale), every verdict band edge (39/40, 59/60, 79/80), every build-vs-buy branch and the weighted biggest gap. They also cover saving, import and export, the CSV, the printed report and the Settings checks.

## What's in this repository

| Path | What it is |
|---|---|
| `index.html`, `css/`, `js/` | The tool. `js/model.js` holds the scoring rules, `js/config.js` the default model and example plants, and `js/ui/` the page. |
| `tests/` | Unit tests (`node --test tests/`). |
| `legacy/scorecard-v1.html` | The original single-file prototype, kept for reference. It uses the earlier rules described below. |
| `CLAUDE.md` | The working specification the tool was built to, including each scoring decision and its date. |

### Changes from the prototype

The prototype's layout and fonts were kept. Its colors changed: a neutral grey scheme with a charcoal accent replaced its blue tint, keeping color for the verdicts and the comparison chart, and text too faint to read easily was darkened to meet WCAG AA contrast. Its scoring was kept apart from three rule changes that make the results agree with each other:

- "Not yet" applies below 40, where Prepare starts (the prototype used below 45, so a plant at 40–44 read "Prepare" and "Not yet" at once).
- "Lean buy" starts at 60, where Pilot starts (the prototype used 55).
- The biggest gap is weighted by priority (the prototype named the lowest-scoring dimension, even if its priority was Low).

## Deployment

The site is served by GitHub Pages from the `main` branch, at the repository root, at <https://rambotx64.github.io/CapstoneToolEMGT895/>. Every link and file reference is relative, so it works from the `/CapstoneToolEMGT895/` path GitHub gives a project site, and the empty `.nojekyll` file tells GitHub Pages to publish the files as they are.

## Academic grounding

Grounded in EMGT 750 (Engineering Management) · 852 (Technical Leadership) · 806 (Financial Aspects of Technology) · 810 (Quantitative Decision Making) · 821 (Strategic Management of Technology) · 846 (Systems Engineering) · PFS 802 (Managing Teams & Leading People).

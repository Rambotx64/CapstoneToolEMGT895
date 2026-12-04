# CLAUDE.md — AI Adoption Readiness Scorecard (EMGT 895)

## What this project is
A hosted, static web app version of the **AI Adoption Readiness Scorecard**, the decision-support tool for Aaron's EMGT 895 capstone, "An Engineering Manager's Framework for Adopting AI in Manufacturing Quality Control" (KU Edwards). A manager scores a plant across five management **dimensions** (never call them "lenses"), and the tool returns a readiness verdict, a build-vs-buy call, and the biggest gap to close.

The starting point is `legacy/scorecard-v1.html` (a single-file prototype). Preserve its scoring logic and visual identity unless a change below says otherwise.
- Monochrome palette (Aaron, 2026-12-03): the blue tint is gone. Backgrounds, text greys and borders are neutral grey, and the accent (pressed buttons, dimension numbers, sliders, links, focus rings, the single-plant radar and bars) is charcoal, light grey in dark mode. Color is kept only for the verdict colors and the comparison chart's plant colors. Layout and fonts are unchanged, and all text still meets 4.5:1 in both themes.

## Audience and tone
Engineering managers and capstone reviewers. Management-level language, not ML jargon. Every figure that ships with the app is labeled as an **example plant**, not real data.

## Tech constraints
- Static site, deployable to GitHub Pages. No backend, no accounts, no build step required to run (plain HTML + CSS + ES modules). A dev server is fine for local work (`npx serve` or `python -m http.server`).
- No runtime dependencies unless clearly justified in a commit message. Fonts from Google Fonts are already used and allowed.
- Persistence: `localStorage` only, wrapped in try/catch, with JSON import/export as the durable backup (localStorage can be cleared).
- Accessibility: WCAG 2.1 AA. Keyboard-operable, visible focus, labeled controls, 4.5:1 text contrast in both light and dark themes.

## File layout (target)
```
index.html            app shell
css/app.css           all styles (light + dark tokens)
js/model.js           pure scoring functions — no DOM access
js/config.js          default model: dimensions, criteria, rubric anchors, weights, bands, presets
js/store.js           localStorage + JSON import/export
js/ui/*.js            rendering: inputs, results, radar, compare, settings, export
tests/model.test.js   node:test unit tests for model.js
legacy/scorecard-v1.html
```

## Scoring model (source of truth — keep model.js identical to this)
- Each criterion scored 1–5 (weak → strong). Dimension score = mean of its criteria, scaled `(mean − 1) / 4 × 100`.
- Overall = priority-weighted mean of dimension scores. Priority weights: Low = 1, Med = 2, High = 3.
- Verdict bands: Adopt & Scale ≥ 80, Pilot 60–79, Prepare 40–59, Not Ready < 40.
- Build vs. buy: see `bvb()` in the legacy file, with two thresholds changed (Aaron, 2026-11-25) so the call never contradicts the verdict: "Not yet" applies below 40 (legacy 45) and "Lean buy" starts at 60 (legacy 55). Not Ready → Not yet; Prepare → Prepare, then buy; Pilot and above → Lean buy, or Lean build when Organizational Readiness ≥ 70.
- Biggest gap = the dimension with the most priority-weighted points missing, `weight × (100 − score)`; a tie goes to the first dimension listed (Aaron, 2026-11-25; the legacy file used the lowest score).
All thresholds and weights move into `config.js` so the Editable Model feature can change them.

## Features to build (in order)
1. **Refactor** the prototype into the layout above with zero behavior change. Gate: tests reproduce the three presets' overall scores and verdicts exactly as the legacy file computes them.
2. **Criterion guidance**: each criterion gets anchored rubric text for scores 1, 3 and 5 (shown on hover/focus and in an expandable "How to score" panel). Draft the anchors in `config.js` and mark them `// DRAFT — Aaron to review` — they are capstone content and need his sign-off.
3. **Save & compare plants**: name and save an assessment (scores, weights, notes, date); list, rename, duplicate, delete (with confirm); compare 2–4 saved plants side by side (overlaid radar + table of dimension scores, verdicts, build-vs-buy).
4. **Export report**: (a) a print stylesheet producing a clean one-to-two-page PDF via the browser's Print → Save as PDF (title, plant name, date, verdict, dimension table, radar, build-vs-buy rationale, biggest gap, model version); (b) CSV export of one or all saved plants; (c) JSON export/import of plants and the model.
   - Long reports are trimmed (Aaron, 2026-11-27): the printed report leaves out the criterion rows when any dimension has more criteria than the default model or any criterion name is longer than 60 characters, and says so, pointing to the CSV export. Default-model reports keep every row.
   - Notes print as running text (Aaron, 2026-11-27): the printed report joins the lines of a plant's notes with " / " and drops blank lines, so notes written as many short lines stay within two pages. The stored notes, the app, the CSV and the JSON keep their line breaks.
   - Kept as built (Aaron, 2026-11-29): import only adds plants (one already saved with the same scores and notes is skipped; a clashing name becomes "Name (imported)"); a plant that began as an example plant keeps its example-data label after edits; CSV dimension scores are rounded to one decimal place, with the 1–5 criterion scores alongside.
5. **Editable model**: a Settings panel to edit priority weight values, verdict band thresholds, build-vs-buy thresholds, and criterion names/rubric text; add or remove criteria within a dimension (keep exactly five dimensions). Validate inputs (bands must be ascending, weights > 0). "Restore defaults" button. Every saved plant records the model version/hash it was scored under, and comparisons warn when models differ.
   - Build vs. buy stays in step with the bands (Aaron, 2026-11-27): a model can't be saved unless "Not yet" applies below the Prepare start, "Lean buy" starts at the Pilot start, and "Lean build" needs an overall score of at least the Pilot start. This keeps the call from ever contradicting the verdict.
   - Saved plants are re-scored under the current model (Aaron, 2026-11-27). One saved under another model is marked "Different model", with what changed and, if different, its result when saved.
6. **Deploy** to GitHub Pages with a README covering purpose, how scores are computed, and the example-data disclaimer.

## Known defects in the legacy file (fix during step 1, as separate commits after the zero-change refactor)
- Dark-text override leaks into light mode: selectors like `:root:not([data-theme="light"]) .pill`, `.lens-num` and pressed `button.preset` sit outside the `prefers-color-scheme: dark` media query, so in light mode the verdict pill, dimension numbers and active preset button get #0D1220 text on dark fills (fails contrast). Scope them to dark mode only.
- RESOLVED 2026-11-25: Build-vs-buy "Not yet" fired below 45 while the verdict band "Prepare" starts at 40, so a 40–44 plant read "Prepare" and "Not yet" at once. Aaron chose below 40.
- RESOLVED 2026-11-25: Biggest gap ignored priority weights (a Low-priority dimension could be flagged over a High-priority one). Aaron chose to weight it.

## Working rules
- Work in the numbered order; finish and verify one feature before starting the next. Commit after each feature with a clear message.
- `model.js` stays pure and fully unit-tested (`node --test tests/`). Run tests before every commit.
- After each UI feature, open the app in a browser and check it in light and dark mode, at 375 px and 1280 px widths, and by keyboard only.
- Report defects honestly, including ones you introduced. A fix must address the root cause, not mask the symptom.
- Ask before: changing any scoring rule or threshold default, renaming dimensions/criteria, adding a dependency, or deploying.

# CLAUDE.md — AI Adoption Readiness Scorecard (EMGT 895)

## What this project is
A hosted, static web app version of the **AI Adoption Readiness Scorecard**, the decision-support tool for Aaron's EMGT 895 capstone, "An Engineering Manager's Framework for Adopting AI in Manufacturing Quality Control" (KU Edwards). A manager scores a plant across five management **dimensions** (never call them "lenses"), and the tool returns a readiness verdict, a build-vs-buy call, and the biggest gap to close.

The starting point is `legacy/scorecard-v1.html` (a single-file prototype). Preserve its scoring logic and visual identity unless a change below says otherwise.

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
- Build vs. buy: see `bvb()` in the legacy file. Its first threshold (overall < 45) does not line up with the 40-point verdict band — see Known defects.
- Biggest gap = lowest dimension score.
All thresholds and weights move into `config.js` so the Editable Model feature can change them.

## Features to build (in order)
1. **Refactor** the prototype into the layout above with zero behavior change. Gate: tests reproduce the three presets' overall scores and verdicts exactly as the legacy file computes them.
2. **Criterion guidance**: each criterion gets anchored rubric text for scores 1, 3 and 5 (shown on hover/focus and in an expandable "How to score" panel). Draft the anchors in `config.js` and mark them `// DRAFT — Aaron to review` — they are capstone content and need his sign-off.
3. **Save & compare plants**: name and save an assessment (scores, weights, notes, date); list, rename, duplicate, delete (with confirm); compare 2–4 saved plants side by side (overlaid radar + table of dimension scores, verdicts, build-vs-buy).
4. **Export report**: (a) a print stylesheet producing a clean one-to-two-page PDF via the browser's Print → Save as PDF (title, plant name, date, verdict, dimension table, radar, build-vs-buy rationale, biggest gap, model version); (b) CSV export of one or all saved plants; (c) JSON export/import of plants and the model.
5. **Editable model**: a Settings panel to edit priority weight values, verdict band thresholds, build-vs-buy thresholds, and criterion names/rubric text; add or remove criteria within a dimension (keep exactly five dimensions). Validate inputs (bands must be ascending, weights > 0). "Restore defaults" button. Every saved plant records the model version/hash it was scored under, and comparisons warn when models differ.
6. **Deploy** to GitHub Pages with a README covering purpose, how scores are computed, and the example-data disclaimer.

## Known defects in the legacy file (fix during step 1, as separate commits after the zero-change refactor)
- Dark-text override leaks into light mode: selectors like `:root:not([data-theme="light"]) .pill`, `.lens-num` and pressed `button.preset` sit outside the `prefers-color-scheme: dark` media query, so in light mode the verdict pill, dimension numbers and active preset button get #0D1220 text on dark fills (fails contrast). Scope them to dark mode only.
- Build-vs-buy "Not yet" fires below 45 while the verdict band "Prepare" starts at 40, so a 40–44 plant reads "Prepare" and "Not yet" at once. Ask Aaron which threshold is intended before changing it; do not guess.
- Biggest gap ignores priority weights (a Low-priority dimension can be flagged over a High-priority one). Flag to Aaron; offer a weighted-gap option rather than silently changing the rule.

## Working rules
- Work in the numbered order; finish and verify one feature before starting the next. Commit after each feature with a clear message.
- `model.js` stays pure and fully unit-tested (`node --test tests/`). Run tests before every commit.
- After each UI feature, open the app in a browser and check it in light and dark mode, at 375 px and 1280 px widths, and by keyboard only.
- Report defects honestly, including ones you introduced. A fix must address the root cause, not mask the symptom.
- Ask before: changing any scoring rule or threshold default, renaming dimensions/criteria, adding a dependency, or deploying.

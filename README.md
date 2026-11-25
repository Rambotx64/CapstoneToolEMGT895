# AI Adoption Readiness Scorecard

A decision-support tool for engineering managers deciding whether, when, and how to adopt AI in manufacturing quality control. Score a plant across five management dimensions; the tool returns a readiness verdict, a build-vs-buy call, and the biggest gap to close.

Built for the EMGT 895 capstone "An Engineering Manager's Framework for Adopting AI in Manufacturing Quality Control" (KU Edwards).

> The plants that ship with this tool are **example plants**, not real data.

## Run it locally

The app is a static site with no build step, but it uses ES modules, so it has to be served rather than opened as a file:

```
npx serve
```

## Run the tests

```
node --test tests/
```

_This README is a stub. How scores are computed, and deployment, are documented in step 6._

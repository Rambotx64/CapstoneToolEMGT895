// Pure scoring functions. No DOM access, no stored state: same inputs, same result.
// The rules are described in CLAUDE.md under "Scoring model"; keep the two identical.

/** Mean of a dimension's criterion scores, scaled to 0–100. */
export function dimensionScore(values, scale) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return ((mean - scale.min) / (scale.max - scale.min)) * 100;
}

/** Priority-weighted mean of the dimension scores, rounded to a whole number. */
export function overallScore(dimensionScores, priorities, weights) {
  const ws = priorities.map((p) => weights[p]);
  const weighted = dimensionScores.reduce((sum, score, i) => sum + score * ws[i], 0);
  return Math.round(weighted / ws.reduce((a, b) => a + b, 0));
}

/** First band whose minimum the overall score reaches. Bands run highest to lowest. */
export function verdictFor(overall, bands) {
  return bands.find((band) => overall >= band.min) ?? bands[bands.length - 1];
}

/** Build-vs-buy call from the overall score and the (unrounded) readiness dimension score. */
export function buildVsBuy(overall, readinessScore, { thresholds, outcomes }) {
  let key;
  if (overall < thresholds.notYetBelow) key = "notYet";
  else if (readinessScore >= thresholds.buildReadiness && overall >= thresholds.buildOverall) key = "build";
  else if (overall >= thresholds.buyOverall) key = "buy";
  else key = "prepareThenBuy";
  return { key, text: outcomes[key] };
}

/** Index of the lowest (unrounded) dimension score; the first one listed wins a tie. */
export function biggestGapIndex(dimensionScores) {
  let lowest = 0;
  dimensionScores.forEach((score, i) => {
    if (score < dimensionScores[lowest]) lowest = i;
  });
  return lowest;
}

/** Full result for one plant: { scores: number[][], priorities: string[] }, in dimension order. */
export function assess(model, plant) {
  const dimensionScores = plant.scores.map((values) => dimensionScore(values, model.scale));
  const overall = overallScore(dimensionScores, plant.priorities, model.weights);
  const readinessIndex = model.dimensions.findIndex((d) => d.key === model.buildVsBuy.readinessKey);
  return {
    dimensionScores,
    overall,
    verdict: verdictFor(overall, model.bands),
    buildVsBuy: buildVsBuy(overall, dimensionScores[readinessIndex], model.buildVsBuy),
    gapIndex: biggestGapIndex(dimensionScores),
  };
}

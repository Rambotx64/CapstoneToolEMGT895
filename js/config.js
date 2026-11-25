// Default scoring model and example plants. Data only: no logic, no DOM access.
// Changing a threshold, weight or name here changes the tool's results.

export const DEFAULT_MODEL = {
  // Each criterion is scored from min (weak) to max (strong).
  scale: { min: 1, max: 5 },

  // Priority weights used in the overall score.
  weights: { Low: 1, Med: 2, High: 3 },

  dimensions: [
    {
      key: "strategy",
      name: "Strategic Fit",
      short: "Strategy",
      sub: "Does adopting AI inspection align with the plant's goals and priorities?",
      criteria: [
        "Alignment with operational & business goals",
        "Priority vs. competing initiatives",
        "Clarity of the problem AI would solve",
      ],
    },
    {
      key: "economic",
      name: "Economic Case",
      short: "Economics",
      sub: "Is the investment justified, funded, and understood?",
      criteria: [
        "Strength of the ROI / payback case",
        "Budget & capital-approval path",
        "Total-cost-of-ownership clarity",
      ],
    },
    {
      key: "readiness",
      name: "Organizational Readiness",
      short: "Readiness",
      sub: "Can the organization actually support and sustain it?",
      criteria: [
        "Data availability & quality",
        "Technical skills / talent to support it",
        "Process & infrastructure maturity",
      ],
    },
    {
      key: "workforce",
      name: "Workforce & Change",
      short: "Workforce",
      sub: "Are the people ready, and is the change led?",
      criteria: [
        "Workforce acceptance (low resistance)",
        "Change-management & training plan",
        "Leadership sponsorship",
      ],
    },
    {
      key: "risk",
      name: "Risk & Governance",
      short: "Risk",
      sub: "Are reliability, accountability, and ethics handled?",
      criteria: [
        "Reliability & accountability for AI decisions",
        "Data security & compliance",
        "Ethics & quality-liability handling",
      ],
    },
  ],

  // Highest band first. A plant gets the first band whose minimum it reaches.
  // tone names a color token in css/app.css (--go, --pilot, --prep, --stop).
  bands: [
    {
      min: 80,
      label: "Adopt & Scale",
      tone: "go",
      text: "Strong readiness across the board — proceed toward a phased scale-up.",
    },
    {
      min: 60,
      label: "Pilot",
      tone: "pilot",
      text: "Ready enough to pilot on one contained line, then expand on evidence.",
    },
    {
      min: 40,
      label: "Prepare",
      tone: "prep",
      text: "Promising, but close the weak dimensions before committing capital.",
    },
    {
      min: 0,
      label: "Not Ready",
      tone: "stop",
      text: "Foundational gaps make this the wrong time — build the base first.",
    },
  ],

  buildVsBuy: {
    // The dimension that decides whether a plant can own a custom solution.
    readinessKey: "readiness",
    thresholds: {
      notYetBelow: 40, // where the Prepare band starts; the prototype used 45
      buildReadiness: 70,
      buildOverall: 60,
      buyOverall: 60, // where the Pilot band starts; the prototype used 55
    },
    outcomes: {
      notYet:
        "Not yet — the case and the foundation aren't there. Revisit after closing the gaps.",
      build:
        "Lean build / custom — you have the data and skills to own and adapt the solution.",
      buy: "Lean buy — adopt a proven vendor system; you're ready to run it but not to build it.",
      prepareThenBuy:
        "Prepare, then buy — pilot a vendor system on one line before any larger commitment.",
    },
  },
};

// Example plants, not real data. Scores and priorities follow the dimension order above.
export const DEFAULT_PRESET = "balanced";

export const PRESETS = {
  balanced: {
    scores: [[4, 4, 5], [3, 3, 2], [2, 2, 3], [3, 4, 3], [3, 2, 3]],
    priorities: ["High", "Med", "Med", "Med", "Med"],
  },
  datapoor: {
    scores: [[4, 3, 4], [3, 2, 2], [1, 2, 1], [2, 3, 3], [2, 2, 2]],
    priorities: ["High", "Med", "High", "Med", "High"],
  },
  ready: {
    scores: [[5, 4, 5], [4, 4, 4], [4, 5, 4], [4, 4, 5], [4, 4, 4]],
    priorities: ["High", "High", "Med", "Med", "High"],
  },
};

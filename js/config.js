// Default scoring model and example plants. Data only: no logic, no DOM access.
// Changing a threshold, weight or name here changes the tool's results.

export const DEFAULT_MODEL = {
  // Each criterion is scored from min (weak) to max (strong).
  scale: { min: 1, max: 5 },

  // Priority weights used in the overall score.
  weights: { Low: 1, Med: 2, High: 3 },

  // Each criterion's anchors describe a plant at scores 1, 3 and 5; 2 and 4 fall between them.
  dimensions: [
    {
      key: "strategy",
      name: "Strategic Fit",
      short: "Strategy",
      sub: "Does adopting AI inspection align with the plant's goals and priorities?",
      criteria: [
        {
          name: "Alignment with operational & business goals",
          // DRAFT — Aaron to review
          anchors: {
            1: "AI inspection is not tied to any plant or business goal; interest comes from the technology itself, a vendor, or outside pressure.",
            3: "AI inspection supports a stated goal, such as lower scrap or fewer customer complaints, but no target has been set for it.",
            5: "AI inspection is named in the plant's operating plan with a measurable target, an owner, and a clear link to business goals.",
          },
        },
        {
          name: "Priority vs. competing initiatives",
          // DRAFT — Aaron to review
          anchors: {
            1: "AI inspection is not on the plant's priority list; other projects claim the people, time, and line access it would need.",
            3: "AI inspection is on the priority list, but its people or line time are pulled whenever a more urgent project appears.",
            5: "AI inspection ranks among the plant's top initiatives, with people and line time reserved and lower-ranked work deferred to make room.",
          },
        },
        {
          name: "Clarity of the problem AI would solve",
          // DRAFT — Aaron to review
          anchors: {
            1: "The need is described only in general terms, such as “improve quality”; no product, defect, or inspection step has been named.",
            3: "The product line and defects are named, but today's cost, missed defects, or inspection errors have not been measured.",
            5: "The defect, line, and inspection step are defined, current performance is measured, and the improvement that would count as success is agreed.",
          },
        },
      ],
    },
    {
      key: "economic",
      name: "Economic Case",
      short: "Economics",
      sub: "Is the investment justified, funded, and understood?",
      criteria: [
        {
          name: "Strength of the ROI / payback case",
          // DRAFT — Aaron to review
          anchors: {
            1: "No payback estimate exists, or benefits are claimed without figures from the plant.",
            3: "A payback estimate uses some of the plant's own scrap, labor, and warranty costs, but key assumptions are untested.",
            5: "The payback case rests on measured plant costs, meets the company's required return under conservative assumptions, and has been reviewed by finance.",
          },
        },
        {
          name: "Budget & capital-approval path",
          // DRAFT — Aaron to review
          anchors: {
            1: "No budget has been identified, and the approval steps and approvers are unknown.",
            3: "The approval steps are known and a likely budget has been identified, but no request has been submitted.",
            5: "Funds are approved or set aside, and each remaining approval has a named approver and a date.",
          },
        },
        {
          name: "Total-cost-of-ownership clarity",
          // DRAFT — Aaron to review
          anchors: {
            1: "Only the purchase price has been considered; integration, support, and upkeep costs are unknown.",
            3: "Purchase, installation, and integration costs are estimated, but ongoing costs such as licenses, support, and updates for new products are rough guesses.",
            5: "Costs are itemized over the system's full life, including integration, licenses, support, training, and updates for new products, with quotes behind the largest items.",
          },
        },
      ],
    },
    {
      key: "readiness",
      name: "Organizational Readiness",
      short: "Readiness",
      sub: "Can the organization actually support and sustain it?",
      criteria: [
        {
          name: "Data availability & quality",
          // DRAFT — Aaron to review
          anchors: {
            1: "Inspection results are on paper, scattered, or not kept, and defects are recorded differently from shift to shift.",
            3: "Inspection results or images are stored electronically for some lines, but there are gaps and inspectors do not classify defects the same way.",
            5: "Images and inspection results for the target line are stored, complete, and traceable to the part, and defects follow one agreed definition.",
          },
        },
        {
          name: "Technical skills / talent to support it",
          // DRAFT — Aaron to review
          anchors: {
            1: "No one on site could support the system; every problem would wait on the vendor or corporate staff.",
            3: "A few people have relevant automation, camera-inspection, or data skills, but they have other duties and would lean on the vendor for most problems.",
            5: "Named staff with the right skills have time assigned to run, troubleshoot, and adjust the system, with backups in place.",
          },
        },
        {
          name: "Process & infrastructure maturity",
          // DRAFT — Aaron to review
          anchors: {
            1: "The inspection process is undocumented and varies by shift; network, power, or space at the line would need major work.",
            3: "The inspection process is documented but not always followed; line equipment and network could support a pilot after some upgrades.",
            5: "The inspection process is standardized and stable, and the line's equipment, network, and production systems are ready to connect to a new system.",
          },
        },
      ],
    },
    {
      key: "workforce",
      name: "Workforce & Change",
      short: "Workforce",
      sub: "Are the people ready, and is the change led?",
      criteria: [
        {
          name: "Workforce acceptance (low resistance)",
          // DRAFT — Aaron to review
          anchors: {
            1: "Inspectors and operators expect AI to replace them, and many openly oppose it.",
            3: "Opinions are mixed: some inspectors and operators are interested, while others doubt the system or worry about their roles.",
            5: "Inspectors and operators understand how their roles will change, support the effort, and have helped shape it.",
          },
        },
        {
          name: "Change-management & training plan",
          // DRAFT — Aaron to review
          anchors: {
            1: "There is no plan for training or for how inspection roles, procedures, and staffing will change.",
            3: "Training and role changes are outlined, but without a schedule, a budget, or an owner.",
            5: "A funded plan with an owner and dates covers communication, training, new roles, and support after launch.",
          },
        },
        {
          name: "Leadership sponsorship",
          // DRAFT — Aaron to review
          anchors: {
            1: "No leader has taken ownership; support is limited to general interest.",
            3: "A plant leader backs the project in meetings but has not committed time or resources, or accepted accountability for the result.",
            5: "A senior leader owns the result, reviews progress regularly, removes obstacles, and makes the case for it on the floor and with corporate.",
          },
        },
      ],
    },
    {
      key: "risk",
      name: "Risk & Governance",
      short: "Risk",
      sub: "Are reliability, accountability, and ethics handled?",
      criteria: [
        {
          name: "Reliability & accountability for AI decisions",
          // DRAFT — Aaron to review
          anchors: {
            1: "No one has defined how accurate the system must be or who answers for a wrong accept or reject decision.",
            3: "Accuracy targets exist and a person can override the system, but its results are not routinely checked and responsibility is informal.",
            5: "Accuracy limits are set and verified, results are audited on a schedule, a named role answers for decisions, and there is a fallback if the system fails.",
          },
        },
        {
          name: "Data security & compliance",
          // DRAFT — Aaron to review
          anchors: {
            1: "No one has reviewed where inspection data would be stored, who could see it, or which customer and regulatory rules apply.",
            3: "The main security and compliance requirements are known, but IT and compliance have not signed off and questions remain open.",
            5: "IT and compliance have approved how data is stored, shared, and retained, and any vendor contract covers data ownership and access.",
          },
        },
        {
          name: "Ethics & quality-liability handling",
          // DRAFT — Aaron to review
          anchors: {
            1: "Effects on workers and liability for a defect the system misses have not been discussed.",
            3: "Ethics and liability concerns have been raised and guidelines drafted, but legal, quality, and HR have not agreed on them.",
            5: "Written policy, approved by legal, quality, and HR, covers fair treatment of workers, openness with customers, and liability for missed defects.",
          },
        },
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

// Transparent, explainable priority score (0–100). Coordinators set the criteria; the server computes
// the score so the client can never submit an arbitrary priority. It is decision support, not triage.
export const URGENCY_BASE = { LOW: 10, MEDIUM: 25, HIGH: 40, CRITICAL: 55 };
export const CRITERIA_WEIGHTS = {
  threatToLife: 25,
  timeSensitive: 8,
  vulnerablePeople: 7,
  resourceNeed: 5,
};

export function peopleAtRiskPoints(n = 0) {
  if (n >= 50) return 10;
  if (n >= 10) return 6;
  if (n >= 1) return 3;
  return 0;
}

export function computePriority(urgency, criteria = {}) {
  const breakdown = { urgency: URGENCY_BASE[urgency] ?? 0 };
  for (const [key, weight] of Object.entries(CRITERIA_WEIGHTS)) breakdown[key] = criteria[key] ? weight : 0;
  breakdown.peopleAtRisk = peopleAtRiskPoints(criteria.peopleAtRisk);
  const score = Math.min(100, Object.values(breakdown).reduce((a, b) => a + b, 0));
  return { score, breakdown };
}

import type { MetricResult } from './types';

/**
 * Relative importance of each metric to how natural a hairline reads.
 *
 * Density and irregularity dominate because they are what the eye actually
 * decodes at conversational distance. Edge contrast is weighted lightly and
 * deliberately: it varies with skin tone and hair colour, and letting it drive
 * the headline number would penalise dark hair on dark skin for being itself.
 */
const WEIGHTS: Record<string, number> = {
  densityGradient: 30,
  irregularity: 30,
  holes: 20,
  symmetry: 10,
  placement: 5,
  knotContrast: 5,
};

const POINTS = { good: 1, warn: 0.5, bad: 0 } as const;

/** Below this share of total weight, too much was withheld to report a number. */
const MIN_ANSWERED_WEIGHT = 0.5;

/**
 * A single 0-100 figure, or null when too many metrics were withheld.
 *
 * Returning null matters more than it looks. A score assembled from two working
 * metrics out of six would look just as confident as one assembled from all
 * six, and a user cannot tell the difference from a number alone. Withholding
 * is the honest output when the inputs were not there.
 */
export function overallScore(metrics: MetricResult[]): number | null {
  let earned = 0;
  let answered = 0;
  let total = 0;

  for (const metric of metrics) {
    const weight = WEIGHTS[metric.id] ?? 0;
    total += weight;
    if (metric.severity === 'unknown') continue;
    answered += weight;
    earned += weight * POINTS[metric.severity];
  }

  if (total === 0 || answered / total < MIN_ANSWERED_WEIGHT) return null;
  return Math.round((earned / answered) * 100);
}

/**
 * Coarse band for the score. The underlying thresholds are an unvalidated
 * prior (see reference.ts), so the UI leads with this and treats the number
 * itself as secondary.
 */
export function scoreBand(score: number | null): string {
  if (score === null) return 'not enough signal';
  if (score >= 80) return 'reads natural';
  if (score >= 55) return 'close, with specific fixes';
  if (score >= 30) return 'reads as a wig';
  return 'needs rework';
}

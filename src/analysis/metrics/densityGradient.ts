import { DENSITY } from '../reference';
import { crossing } from '../signal';
import type { CoverageProfile } from '../hairline';
import type { MetricResult } from '../types';

/**
 * How gradually hair density builds through the hairline.
 *
 * Measured as the distance between the 15% and 85% coverage depths — the "ramp".
 * A factory wig steps from bare lace to full density in a millimetre or two and
 * the eye reads that hard edge as a wig. A well-plucked hairline takes a
 * centimetre or more to get there. Ramp too far, though, and the front is just
 * thin: that shows up as a long ramp together with a terminal density that
 * never reaches solid.
 */
export function densityGradient(profile: CoverageProfile): MetricResult {
  const { depthsMm, coverage } = profile;

  const low = crossing(depthsMm, coverage, DENSITY.rampLowCoverage);
  const high = crossing(depthsMm, coverage, DENSITY.rampHighCoverage);
  const terminal = terminalCoverage(profile);
  const rampMm = high - low;

  const values = { rampMm, rampStartMm: low, rampEndMm: high, terminalCoverage: terminal };

  if (Number.isNaN(low)) {
    return withheld('No hair found ahead of the hairline to measure a ramp from.', values);
  }
  if (Number.isNaN(high)) {
    // Density never reaches 85%: the whole front section is sparse.
    return {
      id: 'densityGradient',
      label: 'Density gradient',
      severity: 'bad',
      display: 'never reaches full density',
      values,
    };
  }

  let severity: MetricResult['severity'];
  if (rampMm < DENSITY.hardEdgeMaxMm) severity = 'bad';
  else if (rampMm >= DENSITY.diffuseMinMm) severity = 'bad';
  else if (rampMm >= DENSITY.naturalMinMm && rampMm <= DENSITY.naturalMaxMm) severity = 'good';
  else severity = 'warn';

  // A thinned-out front is a problem even when the ramp length looks right.
  if (severity === 'good' && terminal < DENSITY.terminalCoverageMin) severity = 'warn';

  return {
    id: 'densityGradient',
    label: 'Density gradient',
    severity,
    display: `${rampMm.toFixed(1)} mm ramp`,
    values,
  };
}

function terminalCoverage(profile: CoverageProfile): number {
  const { depthsMm, coverage } = profile;
  let best = NaN;
  let bestDistance = Infinity;
  for (let i = 0; i < depthsMm.length; i++) {
    const d = Math.abs(depthsMm[i] - DENSITY.terminalDepthMm);
    if (d < bestDistance && !Number.isNaN(coverage[i])) {
      bestDistance = d;
      best = coverage[i];
    }
  }
  return best;
}

function withheld(reason: string, values: Record<string, number>): MetricResult {
  return {
    id: 'densityGradient',
    label: 'Density gradient',
    severity: 'unknown',
    display: null,
    values,
    withheldReason: reason,
  };
}

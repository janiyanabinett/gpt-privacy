import { IRREGULARITY } from '../reference';
import { detrendPolynomial, movingAverage, resampleUniform, rms } from '../signal';
import type { MetricResult } from '../types';

/**
 * Whether the hairline is irregular in the way real ones are.
 *
 * This is the metric the rest of the tool leans on, and it turns on one
 * distinction: **not all roughness is the same roughness.**
 *
 * A real hairline is rough at a fine scale — individual hairs sit a
 * millimetre or two ahead of or behind their neighbours, changing every few
 * millimetres along the head. Damage is rough at a coarse scale — plucking too
 * long in one spot takes a bite several millimetres deep and a few centimetres
 * wide, and the result scallops.
 *
 * A single variance number cannot tell those apart. It sees "3mm of deviation"
 * either way, and will happily award a chewed-up hairline the same score as a
 * beautifully textured one. So the residual is split by spatial frequency and
 * the two bands are judged against opposite criteria: fine variation is
 * required, coarse variation is penalised.
 */
export function irregularity(
  xsMm: number[],
  ysMm: number[],
): MetricResult {
  const id = 'irregularity';
  const label = 'Edge irregularity';

  if (xsMm.length < 16) {
    return {
      id,
      label,
      severity: 'unknown',
      display: null,
      values: {},
      withheldReason: 'Not enough of the hairline was located to judge its texture.',
    };
  }

  const sampleCount = Math.max(64, xsMm.length);
  const { ys, spacing } = resampleUniform(xsMm, ysMm, sampleCount);

  // Remove the arc of the head; what remains is texture plus damage.
  const residual = detrendPolynomial(
    Float64Array.from({ length: ys.length }, (_, i) => xsMm[0] + spacing * i),
    ys,
    IRREGULARITY.detrendPolynomialDegree,
  );

  const splitSamples = Math.max(1, IRREGULARITY.splitWindowMm / Math.max(spacing, 1e-9));
  const coarse = movingAverage(residual, splitSamples);
  const fine = Float64Array.from(residual, (v, i) => v - coarse[i]);

  const fineMm = rms(fine);
  const coarseMm = rms(coarse);
  const straightRunMm = longestFlatRun(fine, spacing);

  const values = { fineAmplitudeMm: fineMm, coarseAmplitudeMm: coarseMm, straightRunMm };

  let severity: MetricResult['severity'] = 'good';
  if (fineMm < IRREGULARITY.fineMinMm) severity = 'bad';
  else if (coarseMm > IRREGULARITY.coarseMaxMm) severity = 'bad';
  else if (fineMm > IRREGULARITY.fineMaxMm) severity = 'warn';
  else if (straightRunMm > IRREGULARITY.straightRunMaxMm) severity = 'warn';

  return {
    id,
    label,
    severity,
    display: `${fineMm.toFixed(2)} mm texture, ${coarseMm.toFixed(2)} mm waviness`,
    values,
  };
}

/** Longest stretch, in mm, over which the edge is effectively a straight line. */
function longestFlatRun(fine: Float64Array, spacingMm: number): number {
  let best = 0;
  let run = 0;
  for (let i = 0; i < fine.length; i++) {
    if (Math.abs(fine[i]) < IRREGULARITY.flatToleranceMm) {
      run++;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }
  return best * spacingMm;
}

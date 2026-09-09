import { SYMMETRY } from '../reference';
import { mean, resampleUniform } from '../signal';
import type { MetricResult } from '../types';

/**
 * How closely the two sides of the hairline mirror each other.
 *
 * Both extremes are faults, which is why this cannot be a "higher is better"
 * score. Real hairlines are mildly asymmetric, so a hairline that mirrors
 * perfectly reads as manufactured. But a large mismatch means one temple got
 * worked harder than the other — the most common self-plucking error, because
 * the dominant hand does more work and the head is rarely square to the mirror.
 */
export function symmetry(
  xsMm: number[],
  ysMm: number[],
  midlineMm: number,
  densityPerColumn?: { xsMm: number[]; density: number[] },
): MetricResult {
  const id = 'symmetry';
  const label = 'Left/right symmetry';

  if (xsMm.length < 16) {
    return {
      id,
      label,
      severity: 'unknown',
      display: null,
      values: {},
      withheldReason: 'Not enough of the hairline was located to compare the two sides.',
    };
  }

  const { xs, ys } = resampleUniform(xsMm, ysMm, Math.max(64, xsMm.length));
  const reach = Math.min(midlineMm - xs[0], xs[xs.length - 1] - midlineMm);
  if (!(reach > 0)) {
    return {
      id,
      label,
      severity: 'unknown',
      display: null,
      values: {},
      withheldReason: 'The midline falls outside the analysed span.',
    };
  }

  const steps = 64;
  let sum = 0;
  let signed = 0;
  let count = 0;
  for (let i = 1; i <= steps; i++) {
    const offset = (reach * i) / steps;
    const left = sampleAt(xs, ys, midlineMm - offset);
    const right = sampleAt(xs, ys, midlineMm + offset);
    if (Number.isNaN(left) || Number.isNaN(right)) continue;
    const d = left - right;
    sum += d * d;
    signed += d;
    count++;
  }
  const mismatchMm = count === 0 ? NaN : Math.sqrt(sum / count);
  // Positive means the left side sits lower in the image, i.e. the right side
  // has been taken back further. Advice needs to name which side to leave alone.
  const signedMeanMm = count === 0 ? NaN : signed / count;

  let densityRatio = NaN;
  if (densityPerColumn) {
    const left: number[] = [];
    const right: number[] = [];
    for (let i = 0; i < densityPerColumn.xsMm.length; i++) {
      const v = densityPerColumn.density[i];
      if (Number.isNaN(v)) continue;
      (densityPerColumn.xsMm[i] < midlineMm ? left : right).push(v);
    }
    const l = mean(left);
    const r = mean(right);
    if (!Number.isNaN(l) && !Number.isNaN(r) && l > 0 && r > 0) {
      densityRatio = Math.max(l, r) / Math.min(l, r);
    }
  }

  const values = { mismatchMm, signedMeanMm, densityRatio };

  if (Number.isNaN(mismatchMm)) {
    return {
      id,
      label,
      severity: 'unknown',
      display: null,
      values,
      withheldReason: 'The two sides did not overlap enough to compare.',
    };
  }

  let severity: MetricResult['severity'];
  if (mismatchMm < SYMMETRY.suspiciouslyEvenMm) severity = 'warn';
  else if (mismatchMm > SYMMETRY.lopsidedMm) severity = 'bad';
  else severity = 'good';

  if (severity === 'good' && densityRatio > SYMMETRY.densityRatioMax) severity = 'warn';

  return {
    id,
    label,
    severity,
    display: `${mismatchMm.toFixed(1)} mm difference between sides`,
    values,
  };
}

function sampleAt(xs: Float64Array, ys: Float64Array, x: number): number {
  const n = xs.length;
  if (n === 0 || x < xs[0] || x > xs[n - 1]) return NaN;
  const spacing = (xs[n - 1] - xs[0]) / (n - 1);
  const pos = (x - xs[0]) / spacing;
  const i = Math.min(n - 2, Math.max(0, Math.floor(pos)));
  const t = pos - i;
  return ys[i] + (ys[i + 1] - ys[i]) * t;
}

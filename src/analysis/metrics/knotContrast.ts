import { KNOTS } from '../reference';
import { mmToPx } from '../scale';
import { SegClass } from '../types';
import type { Frontier, Luma, Mask, MetricResult, Scale } from '../types';

/**
 * How strongly the front edge of the hair stands out against bare skin.
 *
 * Read honestly, this measures visibility, not cause. High contrast at the
 * hairline is what makes knots read as a row of dark dots — but this number
 * cannot separate "the knots need bleaching" from "this is dark hair against
 * light skin, which is simply high contrast and entirely normal". The advice
 * built on it is phrased accordingly: it reports that the edge is reading hard,
 * and leaves bleaching as one of several possible responses.
 *
 * Judging it as a fault regardless of skin tone would systematically penalise
 * exactly the users this tool is meant to serve, so it never drives the
 * headline score on its own.
 */
export function knotContrast(
  mask: Mask,
  luma: Luma,
  frontier: Frontier,
  scale: Scale,
): MetricResult {
  const id = 'knotContrast';
  const label = 'Edge contrast';

  const hair = sampleBand(mask, luma, frontier, scale, KNOTS.hairBandMm, SegClass.Hair);
  const skin = sampleBand(mask, luma, frontier, scale, KNOTS.skinBandMm, SegClass.FaceSkin);

  if (hair.count < 32 || skin.count < 32) {
    return {
      id,
      label,
      severity: 'unknown',
      display: null,
      values: {},
      withheldReason: 'Not enough hair and bare skin were visible either side of the hairline.',
    };
  }

  const hairL = hair.sum / hair.count;
  const skinL = skin.sum / skin.count;
  const denominator = skinL + hairL;
  const contrast = denominator > 0 ? Math.abs(skinL - hairL) / denominator : 0;

  return {
    id,
    label,
    severity: contrast > KNOTS.visibleContrast ? 'warn' : 'good',
    display: `${(contrast * 100).toFixed(0)}% against skin`,
    values: { contrast, hairLuma: hairL, skinLuma: skinL },
  };
}

function sampleBand(
  mask: Mask,
  luma: Luma,
  frontier: Frontier,
  scale: Scale,
  bandMm: readonly [number, number],
  wanted: number,
): { sum: number; count: number } {
  let sum = 0;
  let count = 0;
  const step = 0.5;

  for (let i = 0; i < frontier.xs.length; i++) {
    const baseY = frontier.ys[i];
    if (Number.isNaN(baseY)) continue;
    const x = frontier.xs[i];
    for (let d = bandMm[0]; d <= bandMm[1]; d += step) {
      const y = Math.round(baseY - mmToPx(d, scale));
      if (y < 0 || y >= mask.height) continue;
      const idx = y * mask.width + x;
      if (mask.labels[idx] !== wanted) continue;
      sum += luma.values[idx];
      count++;
    }
  }
  return { sum, count };
}

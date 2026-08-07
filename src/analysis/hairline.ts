import { FRONTIER, DENSITY } from './reference';
import { mmToPx } from './scale';
import { SegClass } from './types';
import type { Frontier, Mask, Roi, Scale } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Hair coverage in a short vertical window at one column: the fraction of
 * pixels in `[y - half, y + half]` labelled as hair.
 */
function coverageAt(mask: Mask, x: number, y: number, half: number): number {
  const top = clamp(y - half, 0, mask.height - 1);
  const bottom = clamp(y + half, 0, mask.height - 1);
  let hair = 0;
  let total = 0;
  for (let yy = top; yy <= bottom; yy++) {
    if (mask.labels[yy * mask.width + x] === SegClass.Hair) hair++;
    total++;
  }
  return total === 0 ? 0 : hair / total;
}

/**
 * Raw hair fraction in the stretch directly below `y`. Used to reject candidate
 * crossings that have hair underneath them — a gap, not the hairline.
 */
function hairBelow(mask: Mask, x: number, y: number, depth: number): number {
  const bottom = Math.min(mask.height - 1, y + depth);
  let hair = 0;
  let total = 0;
  for (let yy = y; yy <= bottom; yy++) {
    if (mask.labels[yy * mask.width + x] === SegClass.Hair) hair++;
    total++;
  }
  return total === 0 ? 0 : hair / total;
}

function confidenceAt(mask: Mask, x: number, y: number, half: number): number {
  const top = clamp(y - half, 0, mask.height - 1);
  const bottom = clamp(y + half, 0, mask.height - 1);
  let sum = 0;
  let total = 0;
  for (let yy = top; yy <= bottom; yy++) {
    sum += mask.confidence[yy * mask.width + x];
    total++;
  }
  return total === 0 ? 0 : sum / total;
}

/**
 * Locate the hairline: for each sampled column, the depth at which hair
 * coverage falls through 50% on the way down the forehead.
 *
 * Image coordinates run downward, so scalp is at small y and forehead at large
 * y. Walking down each column, the crossing is the last place that still reads
 * as hair. Isolated baby hairs sitting ahead of the line do not trip the
 * threshold — a lone strand cannot fill half a window — which is what keeps
 * them counted as texture by the density metric rather than mistaken for the
 * hairline itself.
 *
 * A crossing only counts if the emptiness below it persists (see
 * FRONTIER.persistenceMm). The first thin spot is not the hairline: a bald
 * patch has hair underneath it, the hairline has bare forehead.
 *
 * The result is intentionally raw. Nothing here is smoothed across columns.
 */
export function extractFrontier(mask: Mask, roi: Roi, scale: Scale): Frontier {
  const half = Math.max(1, Math.round(mmToPx(FRONTIER.windowMm, scale) / 2));
  const persist = Math.max(1, Math.round(mmToPx(FRONTIER.persistenceMm, scale)));
  const x0 = clamp(Math.round(roi.x0), 0, mask.width - 1);
  const x1 = clamp(Math.round(roi.x1), 0, mask.width - 1);
  const y0 = clamp(Math.round(roi.y0), 0, mask.height - 1);
  const y1 = clamp(Math.round(roi.y1), 0, mask.height - 1);

  const n = Math.min(FRONTIER.samples, Math.max(2, x1 - x0 + 1));
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const confidence = new Float64Array(n);
  let found = 0;

  for (let i = 0; i < n; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / (n - 1));
    xs[i] = x;
    ys[i] = NaN;
    confidence[i] = 0;

    let prevCov = coverageAt(mask, x, y0, half);
    // A column that does not start in hair has no hairline to find here.
    if (prevCov < FRONTIER.crossingCoverage) continue;

    for (let y = y0 + 1; y <= y1; y++) {
      const cov = coverageAt(mask, x, y, half);
      if (cov < FRONTIER.crossingCoverage) {
        // Hair below means this is a gap in the hair, not the end of it.
        if (hairBelow(mask, x, y, persist) > FRONTIER.persistenceMaxCoverage) {
          prevCov = cov;
          continue;
        }
        // Linear interpolation between the bracketing samples, so the contour
        // carries sub-pixel detail rather than quantising to whole rows.
        const span = prevCov - cov;
        const frac = span > 0 ? (prevCov - FRONTIER.crossingCoverage) / span : 0;
        ys[i] = y - 1 + frac;
        confidence[i] = confidenceAt(mask, x, y, half);
        found++;
        break;
      }
      prevCov = cov;
    }
  }

  return { xs, ys, confidence, coverage: n === 0 ? 0 : found / n };
}

/**
 * The frontier smoothed along its length, gaps interpolated across. Used as the
 * depth reference for density measurement, where the hairline's shape is wanted
 * but its per-column noise is not.
 */
function smoothedFrontier(frontier: Frontier, scale: Scale, windowMm: number): Float64Array {
  const n = frontier.xs.length;
  const out = new Float64Array(n).fill(NaN);
  if (n === 0) return out;

  const spacingPx = n > 1 ? (frontier.xs[n - 1] - frontier.xs[0]) / (n - 1) : 1;
  const spacingMm = Math.max(1e-9, spacingPx * scale.mmPerPx);
  const half = Math.max(1, Math.round(windowMm / spacingMm / 2));

  for (let i = 0; i < n; i++) {
    let sum = 0;
    let count = 0;
    for (let j = i - half; j <= i + half; j++) {
      if (j < 0 || j >= n) continue;
      const y = frontier.ys[j];
      if (Number.isNaN(y)) continue;
      sum += y;
      count++;
    }
    if (count > 0) out[i] = sum / count;
  }
  return out;
}

export interface CoverageProfile {
  /** Depth behind the frontier, in mm. Negative values sit ahead of it, on bare forehead. */
  depthsMm: Float64Array;
  /** Fraction of columns showing hair at that depth. */
  coverage: Float64Array;
}

/**
 * Hair coverage as a function of depth through the hairline.
 *
 * This is the shape that separates a customised hairline from a factory one.
 * A natural hairline ramps: a few stray hairs well ahead of the line, thickening
 * over a centimetre or so to solid. An untouched wig steps almost vertically
 * from bare lace to full density, and that step is what the eye reads as a wig.
 */
export function coverageProfile(mask: Mask, frontier: Frontier, scale: Scale): CoverageProfile {
  const steps =
    Math.round((DENSITY.maxDepthMm - DENSITY.minDepthMm) / DENSITY.stepMm) + 1;
  const depthsMm = new Float64Array(steps);
  const coverage = new Float64Array(steps);
  // Depth is measured against the smoothed shape of the hairline, not against
  // each column's own crossing. Aligning every column to its own realisation
  // acts as a matched filter: it cancels the very column-to-column scatter that
  // constitutes a soft edge, and the averaged profile comes out far sharper
  // than the hairline really is. Measured, that turned a 20mm planted ramp into
  // a reported 2mm one — an over-plucked front reported as a hard edge, which
  // is the most damaging direction to be wrong in.
  const baseYs = smoothedFrontier(frontier, scale, DENSITY.profileSmoothingMm);

  for (let s = 0; s < steps; s++) {
    const depthMm = DENSITY.minDepthMm + s * DENSITY.stepMm;
    depthsMm[s] = depthMm;
    // Positive depth means further into the scalp, which is upward in the image.
    const offsetPx = -mmToPx(depthMm, scale);

    let hair = 0;
    let total = 0;
    for (let i = 0; i < frontier.xs.length; i++) {
      const baseY = baseYs[i];
      if (Number.isNaN(baseY)) continue;
      const y = Math.round(baseY + offsetPx);
      if (y < 0 || y >= mask.height) continue;
      const x = frontier.xs[i];
      if (mask.labels[y * mask.width + x] === SegClass.Hair) hair++;
      total++;
    }
    coverage[s] = total === 0 ? NaN : hair / total;
  }

  return { depthsMm, coverage };
}

/** Frontier positions in mm, with gaps dropped. Used by the shape metrics. */
export function frontierMm(frontier: Frontier, scale: Scale): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < frontier.xs.length; i++) {
    if (Number.isNaN(frontier.ys[i])) continue;
    xs.push(frontier.xs[i] * scale.mmPerPx);
    ys.push(frontier.ys[i] * scale.mmPerPx);
  }
  return { xs, ys };
}

export interface ControlPoint {
  /** x position in mask pixels. */
  x: number;
  /** Vertical correction to apply there, in mask pixels. */
  dy: number;
}

/**
 * Apply the user's hand corrections to a detected hairline.
 *
 * The corrections are a smooth offset field added to the detected contour, not
 * a replacement for it. That distinction is the whole design: if dragging a
 * handle redrew the hairline as a spline through the handles, the irregularity
 * metric would then be measuring the smoothness of the user's own curve and
 * would report every corrected hairline as "too uniform". Offsetting moves the
 * contour where the segmenter got the position wrong while leaving the measured
 * texture untouched.
 */
export function correctFrontier(frontier: Frontier, controls: ControlPoint[]): Frontier {
  if (controls.length === 0 || controls.every((c) => c.dy === 0)) return frontier;

  const sorted = [...controls].sort((a, b) => a.x - b.x);
  const ys = new Float64Array(frontier.ys.length);

  for (let i = 0; i < frontier.xs.length; i++) {
    const x = frontier.xs[i];
    let dy: number;
    if (x <= sorted[0].x) {
      dy = sorted[0].dy;
    } else if (x >= sorted[sorted.length - 1].x) {
      dy = sorted[sorted.length - 1].dy;
    } else {
      let k = 0;
      while (k < sorted.length - 2 && sorted[k + 1].x < x) k++;
      const a = sorted[k];
      const b = sorted[k + 1];
      const t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
      dy = a.dy + (b.dy - a.dy) * t;
    }
    ys[i] = frontier.ys[i] + dy;
  }

  return { ...frontier, ys };
}

/**
 * Local hair density per column: the fraction of hair pixels in the band just
 * behind the frontier. Used to compare one side of the head against the other.
 */
export function perColumnDensity(
  mask: Mask,
  frontier: Frontier,
  scale: Scale,
  depthMm: number,
): Float64Array {
  const depthPx = Math.max(1, Math.round(mmToPx(depthMm, scale)));
  const out = new Float64Array(frontier.xs.length).fill(NaN);

  for (let i = 0; i < frontier.xs.length; i++) {
    const baseY = frontier.ys[i];
    if (Number.isNaN(baseY)) continue;
    const x = frontier.xs[i];
    let hair = 0;
    let total = 0;
    for (let d = 0; d < depthPx; d++) {
      const y = Math.round(baseY) - d;
      if (y < 0 || y >= mask.height) continue;
      if (mask.labels[y * mask.width + x] === SegClass.Hair) hair++;
      total++;
    }
    if (total > 0) out[i] = hair / total;
  }
  return out;
}

/** Mean segmentation confidence across the located hairline. */
export function meanConfidence(frontier: Frontier): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < frontier.confidence.length; i++) {
    if (Number.isNaN(frontier.ys[i])) continue;
    sum += frontier.confidence[i];
    count++;
  }
  return count === 0 ? 0 : sum / count;
}

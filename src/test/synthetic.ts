import { SegClass } from '../analysis/types';
import type { Luma, Mask, Roi, Scale } from '../analysis/types';

/**
 * Synthetic hairline masks with known ground truth.
 *
 * Real photographs cannot be fabricated, but the analyser does not consume
 * photographs — it consumes masks. Masks can be generated with a planted ramp
 * depth, a planted irregularity amplitude and frequency, planted asymmetry and
 * planted holes, which makes the metrics testable against a known answer rather
 * than against a human's opinion of a picture.
 *
 * The generator deliberately mirrors how hair actually thins toward a hairline:
 * a probability of hair at a given depth, sampled per pixel, rather than a
 * clean filled polygon. A hard polygon edge would make the density metric
 * trivially correct and would never exercise the sparse-front case.
 */

export interface SyntheticOptions {
  width?: number;
  height?: number;
  /** Millimetres per pixel of the generated image. */
  mmPerPx?: number;
  /** Depth over which coverage climbs 0 → 1, in mm. 0 gives a hard step edge. */
  rampMm?: number;
  /** Amplitude of the fine, high-frequency jaggedness, in mm. */
  fineAmplitudeMm?: number;
  /** Wavelength of the fine jaggedness, in mm. */
  fineWavelengthMm?: number;
  /** Amplitude of coarse, low-frequency scalloping, in mm. */
  coarseAmplitudeMm?: number;
  /** Wavelength of the coarse scalloping, in mm. */
  coarseWavelengthMm?: number;
  /** Vertical offset applied to the right half only, in mm. */
  asymmetryMm?: number;
  /** Curvature of the head arc, in mm across the full span. */
  archMm?: number;
  /** Circular bald patches to punch out behind the hairline. */
  holes?: Array<{ centreXFraction: number; depthMm: number; radiusMm: number }>;
  /** Coverage deep behind the hairline. Below 1 simulates a thinned front. */
  terminalCoverage?: number;
  /** Deterministic seed. */
  seed?: number;
  /** Luminance of hair and of skin, 0..1, for the contrast metric. */
  hairLuma?: number;
  skinLuma?: number;
}

export interface Synthetic {
  mask: Mask;
  luma: Luma;
  scale: Scale;
  roi: Roi;
  /** Nominal hairline y (px) at the centre of the span, before modulation. */
  baseY: number;
  mmPerPx: number;
}

/** Deterministic PRNG so failures reproduce exactly. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

export function makeSynthetic(options: SyntheticOptions = {}): Synthetic {
  const {
    width = 400,
    height = 300,
    mmPerPx = 0.5,
    rampMm = 10,
    fineAmplitudeMm = 0,
    fineWavelengthMm = 4,
    coarseAmplitudeMm = 0,
    coarseWavelengthMm = 30,
    asymmetryMm = 0,
    archMm = 0,
    holes = [],
    terminalCoverage = 1,
    seed = 12345,
    hairLuma = 0.15,
    skinLuma = 0.6,
  } = options;

  const random = makeRandom(seed);
  const labels = new Uint8Array(width * height).fill(SegClass.FaceSkin);
  const confidence = new Float32Array(width * height).fill(0.95);
  const values = new Float32Array(width * height).fill(skinLuma);

  const baseY = Math.round(height * 0.55);
  const mmToPx = (mm: number) => mm / mmPerPx;

  // Hairline y for each column, in pixels.
  const lineY = new Float64Array(width);
  for (let x = 0; x < width; x++) {
    const xMm = x * mmPerPx;
    let y = baseY;
    if (fineAmplitudeMm > 0) {
      y += mmToPx(fineAmplitudeMm * Math.sin((2 * Math.PI * xMm) / fineWavelengthMm));
    }
    if (coarseAmplitudeMm > 0) {
      y += mmToPx(coarseAmplitudeMm * Math.sin((2 * Math.PI * xMm) / coarseWavelengthMm));
    }
    if (archMm !== 0) {
      const t = (x / (width - 1)) * 2 - 1; // -1 .. 1
      y += mmToPx(archMm * t * t);
    }
    if (asymmetryMm !== 0 && x > width / 2) {
      y -= mmToPx(asymmetryMm);
    }
    lineY[x] = y;
  }

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      // Depth behind the hairline, positive going up into the scalp.
      const depthMm = (lineY[x] - y) * mmPerPx;

      let probability: number;
      if (rampMm <= 0) {
        probability = depthMm >= 0 ? terminalCoverage : 0;
      } else {
        // Centre the ramp on the frontier so that coverage is 50% there, which
        // is where extractFrontier places the contour.
        const t = depthMm / rampMm + 0.5;
        probability = Math.min(1, Math.max(0, t)) * terminalCoverage;
      }

      if (probability > 0 && random() < probability) {
        const idx = y * width + x;
        labels[idx] = SegClass.Hair;
        values[idx] = hairLuma;
      }
    }
  }

  // Punch out bald patches behind the hairline.
  for (const hole of holes) {
    const cx = Math.round(hole.centreXFraction * (width - 1));
    const cy = Math.round(lineY[Math.min(width - 1, Math.max(0, cx))] - mmToPx(hole.depthMm));
    const r = mmToPx(hole.radiusMm);
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (x < 0 || x >= width || y < 0 || y >= height) continue;
        if (Math.hypot(x - cx, y - cy) > r) continue;
        const idx = y * width + x;
        labels[idx] = SegClass.FaceSkin;
        values[idx] = skinLuma;
      }
    }
  }

  return {
    mask: { width, height, labels, confidence },
    luma: { width, height, values },
    scale: { mmPerPx, source: 'manual' },
    roi: { x0: 0, x1: width - 1, y0: 0, y1: height - 1 },
    baseY,
    mmPerPx,
  };
}

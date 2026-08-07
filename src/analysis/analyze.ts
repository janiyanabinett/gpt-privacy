import { buildAdvice } from './advice';
import {
  coverageProfile,
  extractFrontier,
  frontierMm,
  meanConfidence,
  perColumnDensity,
} from './hairline';
import { densityGradient } from './metrics/densityGradient';
import { holes as findHoles } from './metrics/holes';
import { irregularity } from './metrics/irregularity';
import { knotContrast } from './metrics/knotContrast';
import { placement } from './metrics/placement';
import { symmetry } from './metrics/symmetry';
import { MIN_CONFIDENCE, MIN_FRONTIER_COVERAGE } from './reference';
import { overallScore } from './score';
import { mean } from './signal';
import type { AnalysisReport, Frontier, Luma, Mask, MetricResult, Roi, Scale } from './types';

export interface AnalyzeInput {
  mask: Mask;
  luma: Luma;
  scale: Scale;
  roi: Roi;
  mode: 'on-head' | 'on-stand';
  /** Present only for on-head shots; drives symmetry and placement. */
  face?: {
    midlineX: number;
    browY: number;
    noseBaseY: number;
  };
  /** Supply a hand-corrected hairline in place of the detected one. */
  frontier?: Frontier;
}

/**
 * Run the full analysis on one photo.
 *
 * Metrics are withheld rather than guessed whenever their inputs are not
 * trustworthy. That is a deliberate stance: a plausible-looking number computed
 * from a bad mask is worse than no number, because the user cannot audit it and
 * will act on it. This matters most for the users this tool is aimed at —
 * segmentation is weakest on coily hair at a lace edge, and silently reporting
 * degraded measurements there would make the tool least reliable exactly where
 * it is most needed.
 */
export function analyze(input: AnalyzeInput): AnalysisReport {
  const { mask, luma, scale, roi, mode, face } = input;
  const notes: string[] = [];

  const frontier = input.frontier ?? extractFrontier(mask, roi, scale);
  const confidence = meanConfidence(frontier);

  const metrics: MetricResult[] = [];
  let holeList: ReturnType<typeof findHoles>['holes'] = [];

  if (frontier.coverage < MIN_FRONTIER_COVERAGE) {
    notes.push(
      `The hairline could only be located across ${Math.round(frontier.coverage * 100)}% of the span. Re-shoot straight on, in even light, with the hair pushed back off the forehead.`,
    );
    return {
      mode,
      scale,
      metrics: [],
      advice: [],
      score: null,
      notes,
    };
  }

  if (confidence < MIN_CONFIDENCE) {
    notes.push(
      `Segmentation confidence along the hairline is low (${Math.round(confidence * 100)}%). Shape measurements are withheld — they would not be trustworthy. Correcting the hairline by hand will make them available.`,
    );
  }

  const profile = coverageProfile(mask, frontier, scale);
  metrics.push(densityGradient(profile));

  const { xs: xsMm, ys: ysMm } = frontierMm(frontier, scale);

  if (confidence >= MIN_CONFIDENCE) {
    metrics.push(irregularity(xsMm, ysMm));

    const holeResult = findHoles(mask, frontier, scale);
    holeList = holeResult.holes;
    metrics.push(stripHoles(holeResult));
  } else {
    metrics.push(withheldMetric('irregularity', 'Edge irregularity', confidence));
    metrics.push(withheldMetric('holes', 'Bald patches', confidence));
  }

  if (mode === 'on-head' && face) {
    const density = perColumnDensity(mask, frontier, scale, 10);
    metrics.push(
      symmetry(xsMm, ysMm, face.midlineX * scale.mmPerPx, {
        xsMm: Array.from(frontier.xs, (x) => x * scale.mmPerPx),
        density: Array.from(density),
      }),
    );
    metrics.push(
      placement({
        hairlineY: mean(frontier.ys.filter((y) => !Number.isNaN(y))),
        browY: face.browY,
        noseBaseY: face.noseBaseY,
      }),
    );
  } else {
    notes.push(
      'Wig-on-a-stand mode: there is no face to measure against, so symmetry about the midline and hairline placement are not computed.',
    );
  }

  metrics.push(knotContrast(mask, luma, frontier, scale));

  if (scale.source === 'manual') {
    notes.push(
      'Scale came from the reference length you marked, so every millimetre figure is only as accurate as that measurement.',
    );
  }

  return {
    mode,
    scale,
    metrics,
    advice: buildAdvice(metrics, holeList),
    score: overallScore(metrics),
    notes,
  };
}

function stripHoles(result: ReturnType<typeof findHoles>): MetricResult {
  const { holes: _holes, ...metric } = result;
  return metric;
}

function withheldMetric(id: string, label: string, confidence: number): MetricResult {
  return {
    id,
    label,
    severity: 'unknown',
    display: null,
    values: {},
    withheldReason: `Segmentation confidence was only ${Math.round(confidence * 100)}% here.`,
  };
}

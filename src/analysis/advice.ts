import { DENSITY, IRREGULARITY, PLACEMENT, SYMMETRY } from './reference';
import type { Advice, MetricResult } from './types';
import type { Hole } from './metrics/holes';

/**
 * Turns measurements into instructions.
 *
 * Two rules govern everything here.
 *
 * First, every line must be directional: what to do, where, and how much.
 * "Density looks off" is the exact failure this tool exists to replace — the
 * user already knew something was off, which is why they opened it.
 *
 * Second, every line must say when to stop. Plucking is subtractive and knot
 * bleaching is irreversible, so the expensive failure is not doing too little,
 * it is the spiral: over-pluck, notice patchiness, pluck more to even it out,
 * repeat. Where a measurement is already at target, the advice says so plainly
 * instead of staying silent and letting the user keep going.
 */
export function buildAdvice(metrics: MetricResult[], holes: Hole[]): Advice[] {
  const out: Advice[] = [];
  const by = new Map(metrics.map((m) => [m.id, m]));

  const density = by.get('densityGradient');
  if (density) {
    const ramp = density.values.rampMm;
    const terminal = density.values.terminalCoverage;
    if (density.severity === 'unknown') {
      push(out, density, density.withheldReason ?? 'Density could not be measured.');
    } else if (Number.isNaN(ramp)) {
      push(
        out,
        density,
        'Density never builds to solid anywhere behind the hairline. The front has been thinned too far — stop plucking here entirely. Nothing you remove from this point improves it.',
      );
    } else if (ramp < DENSITY.hardEdgeMaxMm) {
      push(
        out,
        density,
        `The hairline is still a hard wall: density goes from bare to full in ${ramp.toFixed(1)} mm. Pluck backwards from the front edge, one hair at a time, until that build-up spans roughly 10 mm. Work in thin sections and check after every few pulls.`,
      );
    } else if (ramp >= DENSITY.diffuseMinMm) {
      push(
        out,
        density,
        `Density is spread over ${ramp.toFixed(1)} mm, well past natural and into thin. Stop plucking the front — this is already further than you want, and more will not even it out.`,
      );
    } else if (ramp < DENSITY.naturalMinMm) {
      push(
        out,
        density,
        `Density builds over ${ramp.toFixed(1)} mm — nearly there. A few more single pulls at the very front edge, spaced randomly, and you are done.`,
      );
    } else if (terminal < DENSITY.terminalCoverageMin) {
      push(
        out,
        density,
        `The ramp length is right, but density behind it only reaches ${Math.round(terminal * 100)}% instead of solid. You have been taking hair from too far back. Leave the area behind the hairline alone.`,
      );
    } else {
      push(
        out,
        density,
        `Density builds over ${ramp.toFixed(1)} mm, which is in the natural range. This is your target — stop plucking the front.`,
      );
    }
  }

  const irregular = by.get('irregularity');
  if (irregular) {
    const fine = irregular.values.fineAmplitudeMm;
    const coarse = irregular.values.coarseAmplitudeMm;
    const straight = irregular.values.straightRunMm;
    if (irregular.severity === 'unknown') {
      push(out, irregular, irregular.withheldReason ?? 'Edge texture could not be measured.');
    } else if (coarse > IRREGULARITY.coarseMaxMm) {
      push(
        out,
        irregular,
        `The edge is scalloped — ${coarse.toFixed(1)} mm of slow waviness, which is the over-plucking signature rather than natural texture. Do not try to even this out by plucking the fuller spots; that only walks the whole hairline backwards. Leave it and let the style cover it.`,
      );
    } else if (fine < IRREGULARITY.fineMinMm) {
      push(
        out,
        irregular,
        `The front edge is too uniform — ${(straight / 10).toFixed(1)} cm of it runs effectively straight. Real hairlines never do. Pull single hairs at random spacing, and deliberately out of order: working along the line left-to-right is what produces this.`,
      );
    } else if (fine > IRREGULARITY.fineMaxMm) {
      push(
        out,
        irregular,
        `Texture is very ragged (${fine.toFixed(1)} mm). This is past natural variation. Stop pulling singles at the front edge.`,
      );
    } else if (straight > IRREGULARITY.straightRunMaxMm) {
      push(
        out,
        irregular,
        `Texture is good overall, but ${(straight / 10).toFixed(1)} cm runs straight in one stretch. Break just that section up with a few random pulls, then stop.`,
      );
    } else {
      push(
        out,
        irregular,
        `Edge texture is in the natural range (${fine.toFixed(1)} mm) with no scalloping. Leave it exactly as it is.`,
      );
    }
  }

  const holesMetric = by.get('holes');
  if (holesMetric && holes.length > 0) {
    const worst = holes[0];
    if (holesMetric.severity !== 'good') {
      push(
        out,
        holesMetric,
        `${describeHole(worst)} A gap this size cannot be plucked out — removing more hair around it only makes it wider. Part the style over it, or have hair ventilated back into the lace.`,
      );
    }
  } else if (holesMetric?.severity === 'good') {
    push(out, holesMetric, 'No bald patches behind the hairline.');
  }

  const sym = by.get('symmetry');
  if (sym) {
    const mismatch = sym.values.mismatchMm;
    const signed = sym.values.signedMeanMm;
    const ratio = sym.values.densityRatio;
    if (sym.severity === 'unknown') {
      push(out, sym, sym.withheldReason ?? 'Symmetry could not be measured.');
    } else if (mismatch > SYMMETRY.lopsidedMm) {
      const heavier = signed > 0 ? 'right' : 'left';
      const lighter = signed > 0 ? 'left' : 'right';
      push(
        out,
        sym,
        `The two sides differ by ${mismatch.toFixed(1)} mm — the ${heavier} side has been taken back noticeably further. Leave the ${heavier} side alone entirely. Only bring the ${lighter} side back if you are certain, and stop as soon as they read close.`,
      );
    } else if (mismatch < SYMMETRY.suspiciouslyEvenMm) {
      push(
        out,
        sym,
        `The two sides mirror each other to within ${mismatch.toFixed(1)} mm. Real hairlines are never that even, and the symmetry itself is reading as artificial. Take a few extra hairs from one side only.`,
      );
    } else if (ratio > SYMMETRY.densityRatioMax) {
      push(
        out,
        sym,
        `The shape matches, but one side is ${ratio.toFixed(1)}× denser than the other. Thin the fuller side slightly — a few pulls, then re-check.`,
      );
    } else {
      push(out, sym, `Sides differ by ${mismatch.toFixed(1)} mm, which is natural asymmetry. Leave it.`);
    }
  }

  const place = by.get('placement');
  if (place && place.severity !== 'unknown') {
    const ratio = place.values.ratio;
    if (ratio > PLACEMENT.highMax) {
      push(
        out,
        place,
        `The hairline sits high for this face (${ratio.toFixed(2)}× the middle third). This is where repeated evening-out ends up, and plucking cannot bring it forward again. Reposition the wig further down rather than removing more hair.`,
      );
    } else if (ratio < PLACEMENT.lowMin) {
      push(
        out,
        place,
        `The hairline sits low for this face (${ratio.toFixed(2)}× the middle third). Before plucking anything, try sitting the wig further back — placement will fix this where plucking cannot.`,
      );
    } else {
      push(out, place, 'Hairline placement is well balanced for this face.');
    }
  }

  const knots = by.get('knotContrast');
  if (knots && knots.severity !== 'unknown') {
    if (knots.severity === 'warn') {
      push(
        out,
        knots,
        `The front edge is reading hard against the skin (${Math.round(knots.values.contrast * 100)}% contrast), so the knots show as a dotted line. Bleaching the knots or tinting the lace closer to your skin will soften it. Note this measure cannot separate unbleached knots from naturally high hair-against-skin contrast — look at the close-up before reaching for bleach, which cannot be undone.`,
      );
    } else {
      push(out, knots, 'The front edge blends into the skin without a hard line.');
    }
  }

  return out;
}

function describeHole(hole: Hole): string {
  const side =
    hole.position < 0.33 ? 'left of centre' : hole.position > 0.67 ? 'right of centre' : 'near the centre';
  return `There is a ${hole.areaMm2.toFixed(0)} mm² gap ${side}, about ${hole.depthMm.toFixed(0)} mm behind the edge.`;
}

function push(out: Advice[], metric: MetricResult, text: string): void {
  out.push({ metricId: metric.id, severity: metric.severity, text });
}

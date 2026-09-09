import { describe, expect, it } from 'vitest';
import { analyze } from '../analysis/analyze';
import { coverageProfile, extractFrontier, frontierMm, perColumnDensity } from '../analysis/hairline';
import { densityGradient } from '../analysis/metrics/densityGradient';
import { holes } from '../analysis/metrics/holes';
import { irregularity } from '../analysis/metrics/irregularity';
import { knotContrast } from '../analysis/metrics/knotContrast';
import { placement } from '../analysis/metrics/placement';
import { symmetry } from '../analysis/metrics/symmetry';
import { overallScore } from '../analysis/score';
import { scaleFromIpd, scaleFromReference } from '../analysis/scale';
import { makeSynthetic } from './synthetic';
import type { SyntheticOptions } from './synthetic';

/**
 * The generator ramps coverage linearly from 0 to 1 across `rampMm`, centred on
 * the frontier. The metric measures the 15%-to-85% span, so it should recover
 * 70% of the planted value.
 */
const MEASURED_RAMP_FRACTION = 0.7;

function analyseShape(options: SyntheticOptions) {
  const s = makeSynthetic(options);
  const frontier = extractFrontier(s.mask, s.roi, s.scale);
  const { xs, ys } = frontierMm(frontier, s.scale);
  return { ...s, frontier, xsMm: xs, ysMm: ys };
}

describe('frontier extraction', () => {
  it('locates a flat hairline at the planted depth', () => {
    const s = makeSynthetic({ rampMm: 2 });
    const frontier = extractFrontier(s.mask, s.roi, s.scale);

    expect(frontier.coverage).toBeGreaterThan(0.95);
    const found = Array.from(frontier.ys).filter((y) => !Number.isNaN(y));
    const mean = found.reduce((a, b) => a + b, 0) / found.length;
    expect(mean).toBeCloseTo(s.baseY, 0);
  });

  it('reports low coverage when there is no hair to find', () => {
    const s = makeSynthetic({ rampMm: 2 });
    s.mask.labels.fill(3); // all face-skin
    const frontier = extractFrontier(s.mask, s.roi, s.scale);
    expect(frontier.coverage).toBe(0);
  });
});

describe('density gradient', () => {
  it('reads a step edge as an unplucked wall', () => {
    const s = makeSynthetic({ rampMm: 0 });
    const frontier = extractFrontier(s.mask, s.roi, s.scale);
    const result = densityGradient(coverageProfile(s.mask, frontier, s.scale));

    expect(result.values.rampMm).toBeLessThan(4);
    expect(result.severity).toBe('bad');
  });

  it('reads a plucked ramp as natural, and recovers the planted depth', () => {
    const planted = 14;
    const s = makeSynthetic({ rampMm: planted });
    const frontier = extractFrontier(s.mask, s.roi, s.scale);
    const result = densityGradient(coverageProfile(s.mask, frontier, s.scale));

    expect(result.values.rampMm).toBeCloseTo(planted * MEASURED_RAMP_FRACTION, 0);
    expect(result.severity).toBe('good');
  });

  it('grows monotonically with the planted ramp', () => {
    const measure = (rampMm: number) => {
      const s = makeSynthetic({ rampMm });
      return densityGradient(
        coverageProfile(s.mask, extractFrontier(s.mask, s.roi, s.scale), s.scale),
      ).values.rampMm;
    };
    const measured = [0, 6, 10, 14, 20].map(measure);
    for (let i = 1; i < measured.length; i++) {
      expect(measured[i]).toBeGreaterThan(measured[i - 1]);
    }
  });

  it('refuses to score a front that never builds to solid', () => {
    // A hairline whose density never reaches half cannot have a 50%-crossing
    // contour, so the honest output is no score at all rather than a number
    // derived from a contour that does not exist.
    const s = makeSynthetic({ rampMm: 14, terminalCoverage: 0.5 });
    const report = analyze({
      mask: s.mask,
      luma: s.luma,
      scale: s.scale,
      roi: s.roi,
      mode: 'on-stand',
    });

    expect(report.score).toBeNull();
    expect(report.notes.join(' ')).toContain('could only be located');
  });

  it('measures the same ramp in mm at two different resolutions', () => {
    const common = { rampMm: 14 } as const;
    const low = makeSynthetic({ ...common, width: 400, height: 300, mmPerPx: 0.5 });
    const high = makeSynthetic({ ...common, width: 800, height: 600, mmPerPx: 0.25 });

    const measure = (s: ReturnType<typeof makeSynthetic>) =>
      densityGradient(coverageProfile(s.mask, extractFrontier(s.mask, s.roi, s.scale), s.scale))
        .values.rampMm;

    expect(measure(low)).toBeCloseTo(measure(high), 0);
  });
});

describe('edge irregularity', () => {
  // The distinction this whole tool hinges on: fine, fast variation is what a
  // real hairline looks like, while slow, deep variation is over-plucking
  // damage. A single variance figure cannot tell them apart, so both
  // directions are asserted here.

  it('accepts fine, high-frequency jaggedness as natural texture', () => {
    const s = analyseShape({ rampMm: 2, fineAmplitudeMm: 1, fineWavelengthMm: 4 });
    const result = irregularity(s.xsMm, s.ysMm);

    expect(result.values.fineAmplitudeMm).toBeGreaterThan(0.3);
    expect(result.values.coarseAmplitudeMm).toBeLessThan(3);
    expect(result.severity).toBe('good');
  });

  it('rejects coarse, low-frequency scalloping as over-plucking', () => {
    const s = analyseShape({ rampMm: 2, coarseAmplitudeMm: 5, coarseWavelengthMm: 30 });
    const result = irregularity(s.xsMm, s.ysMm);

    expect(result.values.coarseAmplitudeMm).toBeGreaterThan(3);
    expect(result.severity).toBe('bad');
  });

  it('rejects a dead-straight edge as too uniform to be real', () => {
    const s = analyseShape({ rampMm: 2 });
    const result = irregularity(s.xsMm, s.ysMm);

    expect(result.values.fineAmplitudeMm).toBeLessThan(0.3);
    expect(result.severity).toBe('bad');
  });

  it('does not mistake the arc of the head for damage', () => {
    // A smooth 6mm arch across the span is anatomy, not scalloping. If the
    // detrend fails, this shows up as coarse amplitude and is misreported.
    const s = analyseShape({ rampMm: 2, fineAmplitudeMm: 1, fineWavelengthMm: 4, archMm: 6 });
    const result = irregularity(s.xsMm, s.ysMm);

    expect(result.values.coarseAmplitudeMm).toBeLessThan(3);
    expect(result.severity).toBe('good');
  });
});

describe('bald patches', () => {
  it('finds a planted hole at the planted position', () => {
    const s = makeSynthetic({
      rampMm: 2,
      holes: [{ centreXFraction: 0.25, depthMm: 8, radiusMm: 3 }],
    });
    const frontier = extractFrontier(s.mask, s.roi, s.scale);
    const result = holes(s.mask, frontier, s.scale);

    expect(result.holes.length).toBeGreaterThan(0);
    const largest = result.holes[0];
    expect(largest.position).toBeCloseTo(0.25, 1);
    expect(largest.depthMm).toBeGreaterThan(4);
    expect(largest.areaMm2).toBeGreaterThan(8);
    expect(result.severity).toBe('bad');
  });

  it('reports no patches on an intact hairline', () => {
    const s = makeSynthetic({ rampMm: 2 });
    const frontier = extractFrontier(s.mask, s.roi, s.scale);
    expect(holes(s.mask, frontier, s.scale).severity).toBe('good');
  });
});

describe('symmetry', () => {
  it('flags one side taken back further than the other', () => {
    const s = analyseShape({ rampMm: 2, fineAmplitudeMm: 1, asymmetryMm: 8 });
    const midlineMm = ((s.mask.width - 1) / 2) * s.mmPerPx;
    const result = symmetry(s.xsMm, s.ysMm, midlineMm);

    expect(result.values.mismatchMm).toBeGreaterThan(6);
    expect(result.severity).toBe('bad');
  });

  it('flags a hairline that mirrors too perfectly', () => {
    // Symmetric by construction: an even function about the midline.
    const s = analyseShape({ rampMm: 2, archMm: 4 });
    const midlineMm = ((s.mask.width - 1) / 2) * s.mmPerPx;
    const result = symmetry(s.xsMm, s.ysMm, midlineMm);

    expect(result.values.mismatchMm).toBeLessThan(0.5);
    expect(result.severity).toBe('warn');
  });

  it('picks up a density difference between the sides', () => {
    const s = makeSynthetic({ rampMm: 2 });
    // Thin the right half by ~30%, scattered rather than by whole columns —
    // removing entire columns would leave those columns with no hairline at all
    // and they would simply drop out of the comparison.
    for (let y = 0; y < s.mask.height; y++) {
      for (let x = Math.floor(s.mask.width / 2); x < s.mask.width; x++) {
        if ((x * 7 + y * 3) % 10 >= 3) continue;
        const idx = y * s.mask.width + x;
        if (s.mask.labels[idx] === 1) s.mask.labels[idx] = 3;
      }
    }
    const frontier = extractFrontier(s.mask, s.roi, s.scale);
    const density = perColumnDensity(s.mask, frontier, s.scale, 10);
    const { xs, ys } = frontierMm(frontier, s.scale);
    const midlineMm = ((s.mask.width - 1) / 2) * s.mmPerPx;

    const result = symmetry(xs, ys, midlineMm, {
      xsMm: Array.from(frontier.xs, (x) => x * s.mmPerPx),
      density: Array.from(density),
    });
    expect(result.values.densityRatio).toBeGreaterThan(1.3);
  });
});

describe('placement', () => {
  it('accepts a balanced forehead', () => {
    expect(placement({ hairlineY: 100, browY: 200, noseBaseY: 300 }).severity).toBe('good');
  });

  it('flags a hairline that has migrated up the forehead', () => {
    const result = placement({ hairlineY: 40, browY: 200, noseBaseY: 300 });
    expect(result.values.ratio).toBeGreaterThan(1.3);
    expect(result.display).toContain('sits high');
  });

  it('withholds rather than guessing when landmarks are unusable', () => {
    expect(placement({ hairlineY: 250, browY: 200, noseBaseY: 300 }).severity).toBe('unknown');
  });
});

describe('edge contrast', () => {
  it('flags dark hair sitting hard against light skin', () => {
    const s = makeSynthetic({ rampMm: 2, hairLuma: 0.05, skinLuma: 0.8 });
    const frontier = extractFrontier(s.mask, s.roi, s.scale);
    const result = knotContrast(s.mask, s.luma, frontier, s.scale);

    expect(result.values.contrast).toBeGreaterThan(0.35);
    expect(result.severity).toBe('warn');
  });

  it('passes a soft edge where hair and skin are close in tone', () => {
    const s = makeSynthetic({ rampMm: 2, hairLuma: 0.45, skinLuma: 0.55 });
    const frontier = extractFrontier(s.mask, s.roi, s.scale);
    expect(knotContrast(s.mask, s.luma, frontier, s.scale).severity).toBe('good');
  });
});

describe('scale', () => {
  it('derives mm-per-pixel from interpupillary distance', () => {
    const scale = scaleFromIpd({ x: 100, y: 200 }, { x: 226, y: 200 });
    expect(scale.mmPerPx).toBeCloseTo(0.5, 3);
    expect(scale.source).toBe('ipd');
  });

  it('derives mm-per-pixel from a marked reference length', () => {
    expect(scaleFromReference(200, 50).mmPerPx).toBeCloseTo(0.25, 5);
  });

  it('rejects a degenerate reference', () => {
    expect(() => scaleFromReference(0, 50)).toThrow();
  });
});

describe('scoring', () => {
  const metric = (id: string, severity: 'good' | 'warn' | 'bad' | 'unknown') => ({
    id,
    label: id,
    severity,
    display: null,
    values: {},
  });

  it('scores a clean hairline at the top', () => {
    const score = overallScore([
      metric('densityGradient', 'good'),
      metric('irregularity', 'good'),
      metric('holes', 'good'),
      metric('symmetry', 'good'),
      metric('placement', 'good'),
      metric('knotContrast', 'good'),
    ]);
    expect(score).toBe(100);
  });

  it('withholds a score when too much was unmeasurable', () => {
    const score = overallScore([
      metric('densityGradient', 'good'),
      metric('irregularity', 'unknown'),
      metric('holes', 'unknown'),
      metric('symmetry', 'unknown'),
      metric('placement', 'unknown'),
      metric('knotContrast', 'good'),
    ]);
    expect(score).toBeNull();
  });

  it('does not let edge contrast alone drag down an otherwise good hairline', () => {
    // Deliberate: contrast varies with skin tone and hair colour, so it must
    // not dominate. A hairline that is right in every other respect should
    // still read as good.
    const score = overallScore([
      metric('densityGradient', 'good'),
      metric('irregularity', 'good'),
      metric('holes', 'good'),
      metric('symmetry', 'good'),
      metric('placement', 'good'),
      metric('knotContrast', 'bad'),
    ]);
    expect(score).toBeGreaterThanOrEqual(90);
  });
});

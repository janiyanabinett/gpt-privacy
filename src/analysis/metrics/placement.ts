import { PLACEMENT } from '../reference';
import type { MetricResult } from '../types';

export interface FaceThirds {
  /** Mean y of the located hairline, in pixels. */
  hairlineY: number;
  /** y of the brow line, in pixels. */
  browY: number;
  /** y of the base of the nose, in pixels. */
  noseBaseY: number;
}

/**
 * Where the hairline sits on this particular face.
 *
 * Compared against the classical facial thirds: hairline-to-brow should be
 * roughly the same height as brow-to-nose-base. This catches the mistake that
 * plucking cannot undo — working backwards until the hairline has migrated up
 * the forehead. It is judged per face rather than against a fixed measurement,
 * because a hairline that suits one forehead is wrong on another.
 */
export function placement(thirds: FaceThirds): MetricResult {
  const id = 'placement';
  const label = 'Hairline placement';

  const upper = thirds.browY - thirds.hairlineY;
  const middle = thirds.noseBaseY - thirds.browY;

  if (!(middle > 0) || !(upper > 0)) {
    return {
      id,
      label,
      severity: 'unknown',
      display: null,
      values: {},
      withheldReason: 'Face landmarks did not give a usable forehead height.',
    };
  }

  const ratio = upper / middle;
  const values = { ratio, upperThirdPx: upper, middleThirdPx: middle };

  let severity: MetricResult['severity'];
  if (ratio < PLACEMENT.lowMin || ratio > PLACEMENT.highMax) severity = 'warn';
  else severity = 'good';

  const descriptor =
    ratio < PLACEMENT.lowMin ? 'sits low' : ratio > PLACEMENT.highMax ? 'sits high' : 'balanced';

  return {
    id,
    label,
    severity,
    display: `${descriptor} (${ratio.toFixed(2)}× the middle third)`,
    values,
  };
}

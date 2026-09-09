import { ADULT_IPD_MM } from './reference';
import type { Scale } from './types';

/**
 * Millimetres per pixel, derived from the distance between the pupils.
 *
 * Interpupillary distance is the most stable facial ruler available from a
 * single photo: it barely varies with expression, and unlike face width it is
 * not thrown off by hair. It does vary between people (roughly 55-70mm in
 * adults), so this is accurate to about ±10% — fine for "is the ramp 2mm or
 * 12mm", not fine enough to quote a measurement to a tenth of a millimetre.
 */
export function scaleFromIpd(leftPupil: Point, rightPupil: Point): Scale {
  const px = distance(leftPupil, rightPupil);
  if (!(px > 0)) throw new Error('degenerate interpupillary distance');
  return { mmPerPx: ADULT_IPD_MM / px, source: 'ipd' };
}

/**
 * Millimetres per pixel from a known length the user marked in the photo — a
 * ruler, a coin, or the width of the wig cap. Needed for wig-on-a-stand shots,
 * where there is no face to measure.
 */
export function scaleFromReference(pixels: number, millimetres: number): Scale {
  if (!(pixels > 0)) throw new Error('reference length must span at least one pixel');
  if (!(millimetres > 0)) throw new Error('reference length must be positive');
  return { mmPerPx: millimetres / pixels, source: 'manual' };
}

export interface Point {
  x: number;
  y: number;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export const mmToPx = (mm: number, scale: Scale): number => mm / scale.mmPerPx;
export const pxToMm = (px: number, scale: Scale): number => px * scale.mmPerPx;

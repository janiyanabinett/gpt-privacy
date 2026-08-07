import { HOLES } from '../reference';
import { mmToPx } from '../scale';
import { SegClass } from '../types';
import type { Frontier, Mask, MetricResult, Scale } from '../types';

export interface Hole {
  areaMm2: number;
  /** Position along the span, 0 at the left edge of the analysed region, 1 at the right. */
  position: number;
  /** Depth of the gap's centre behind the hairline, in mm. */
  depthMm: number;
}

const STEP_MM = 0.5;

/**
 * Bald patches behind the hairline — the signature of over-plucking.
 *
 * The search runs in hairline-relative coordinates (distance along the span ×
 * depth behind the frontier) rather than raw image space. That matters: a gap
 * is only a gap relative to where the hairline actually is, and working in this
 * frame means a tilted head or a curved hairline does not manufacture false
 * holes along the top edge of the band.
 */
export function holes(
  mask: Mask,
  frontier: Frontier,
  scale: Scale,
): MetricResult & { holes: Hole[] } {
  const cols = frontier.xs.length;
  const rows = Math.max(1, Math.round(HOLES.searchDepthMm / STEP_MM));
  const spanMm = (frontier.xs[cols - 1] - frontier.xs[0]) * scale.mmPerPx;
  const colSpacingMm = cols > 1 ? spanMm / (cols - 1) : 0;
  const cellAreaMm2 = colSpacingMm * STEP_MM;

  // 0 = hair, 1 = gap, 2 = outside the analysable region.
  const grid = new Uint8Array(cols * rows).fill(2);
  for (let c = 0; c < cols; c++) {
    const baseY = frontier.ys[c];
    if (Number.isNaN(baseY)) continue;
    const x = frontier.xs[c];
    for (let r = 0; r < rows; r++) {
      const y = Math.round(baseY - mmToPx(r * STEP_MM, scale));
      if (y < 0 || y >= mask.height) continue;
      const isHair = mask.labels[y * mask.width + x] === SegClass.Hair;
      grid[r * cols + c] = isHair ? 0 : 1;
    }
  }

  const found: Hole[] = [];
  const seen = new Uint8Array(cols * rows);
  const stack: number[] = [];

  for (let start = 0; start < grid.length; start++) {
    if (grid[start] !== 1 || seen[start]) continue;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;

    let count = 0;
    let sumC = 0;
    let sumR = 0;
    let touchesFront = false;

    while (stack.length > 0) {
      const idx = stack.pop()!;
      const c = idx % cols;
      const r = (idx - c) / cols;
      count++;
      sumC += c;
      sumR += r;
      // The first row sits right on the frontier, where sparse hair is correct
      // rather than damage. Gaps that only touch it are texture, not holes.
      if (r === 0) touchesFront = true;

      const neighbours = [
        c > 0 ? idx - 1 : -1,
        c < cols - 1 ? idx + 1 : -1,
        r > 0 ? idx - cols : -1,
        r < rows - 1 ? idx + cols : -1,
      ];
      for (const n of neighbours) {
        if (n < 0 || seen[n] || grid[n] !== 1) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }

    const areaMm2 = count * cellAreaMm2;
    const meanR = sumR / count;
    // Reject specks (segmentation noise) and anything hugging the front edge
    // that never gets deep enough to be a real bald spot.
    if (areaMm2 < HOLES.minAreaMm2) continue;
    if (touchesFront && meanR * STEP_MM < 2) continue;

    found.push({
      areaMm2,
      position: cols > 1 ? sumC / count / (cols - 1) : 0,
      depthMm: meanR * STEP_MM,
    });
  }

  found.sort((a, b) => b.areaMm2 - a.areaMm2);
  const visible = found.filter((h) => h.areaMm2 >= HOLES.reportAreaMm2);
  const largest = found.length > 0 ? found[0].areaMm2 : 0;

  return {
    id: 'holes',
    label: 'Bald patches',
    severity: visible.length > 0 ? 'bad' : found.length > 0 ? 'warn' : 'good',
    display:
      visible.length > 0
        ? `${visible.length} visible gap${visible.length === 1 ? '' : 's'}, largest ${largest.toFixed(1)} mm²`
        : 'none found',
    values: { count: found.length, visibleCount: visible.length, largestAreaMm2: largest },
    holes: found,
  };
}

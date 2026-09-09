import { useEffect, useRef, useState } from 'react';
import { SegClass } from '../analysis/types';
import type { ControlPoint } from '../analysis/hairline';
import type { Frontier, Mask, Roi } from '../analysis/types';

export type Interaction = 'inspect' | 'roi' | 'scale' | 'correct';

interface Props {
  canvas: HTMLCanvasElement;
  mask: Mask;
  frontier: Frontier | null;
  roi: Roi;
  controls: ControlPoint[];
  interaction: Interaction;
  scaleLine: { x0: number; y0: number; x1: number; y1: number } | null;
  onRoiChange: (roi: Roi) => void;
  onControlsChange: (controls: ControlPoint[]) => void;
  onScaleLineChange: (line: { x0: number; y0: number; x1: number; y1: number }) => void;
}

const HANDLE_RADIUS = 7;

/**
 * The photo with everything the analysis is working from drawn on top: the hair
 * mask, the detected hairline, and the handles for correcting it.
 *
 * This is shown before any number is, and that ordering is deliberate. The
 * segmenter is least reliable on coily hair at a lace edge — which is a large
 * part of who this tool is for — so the user gets to see what the model
 * actually found before being asked to trust a measurement derived from it.
 */
export function MaskOverlay(props: Props) {
  const { canvas, mask, frontier, roi, controls, interaction, scaleLine } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState<{ kind: 'roi' | 'scale' | 'control'; index?: number } | null>(
    null,
  );
  const [showMask, setShowMask] = useState(true);

  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    target.width = mask.width;
    target.height = mask.height;
    const ctx = target.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, mask.width, mask.height);
    ctx.drawImage(canvas, 0, 0);

    if (showMask) {
      const overlay = ctx.getImageData(0, 0, mask.width, mask.height);
      for (let i = 0; i < mask.labels.length; i++) {
        if (mask.labels[i] !== SegClass.Hair) continue;
        // Tint hair without hiding it, so the boundary stays judgeable.
        overlay.data[i * 4] = Math.min(255, overlay.data[i * 4] * 0.4 + 90);
        overlay.data[i * 4 + 1] = Math.min(255, overlay.data[i * 4 + 1] * 0.4 + 30);
        overlay.data[i * 4 + 2] = Math.min(255, overlay.data[i * 4 + 2] * 0.4 + 140);
      }
      ctx.putImageData(overlay, 0, 0);
    }

    // Region of interest.
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(roi.x0, roi.y0, roi.x1 - roi.x0, roi.y1 - roi.y0);
    ctx.setLineDash([]);

    // The detected hairline.
    if (frontier) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < frontier.xs.length; i++) {
        const y = frontier.ys[i];
        if (Number.isNaN(y)) {
          started = false;
          continue;
        }
        if (started) ctx.lineTo(frontier.xs[i], y);
        else {
          ctx.moveTo(frontier.xs[i], y);
          started = true;
        }
      }
      ctx.strokeStyle = '#26e0a3';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (scaleLine) {
      ctx.beginPath();
      ctx.moveTo(scaleLine.x0, scaleLine.y0);
      ctx.lineTo(scaleLine.x1, scaleLine.y1);
      ctx.strokeStyle = '#ffb020';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (interaction === 'correct') {
      for (const control of controls) {
        const y = sampleFrontier(frontier, control.x) + control.dy;
        ctx.beginPath();
        ctx.arc(control.x, y, HANDLE_RADIUS, 0, Math.PI * 2);
        ctx.fillStyle = control.dy === 0 ? 'rgba(255,255,255,0.85)' : '#26e0a3';
        ctx.fill();
        ctx.strokeStyle = '#0b0d12';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }, [canvas, mask, frontier, roi, controls, interaction, scaleLine, showMask]);

  const toLocal = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * target.width,
      y: ((event.clientY - rect.top) / rect.height) * target.height,
    };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = toLocal(event);
    event.currentTarget.setPointerCapture(event.pointerId);

    if (interaction === 'roi') {
      props.onRoiChange({ x0: x, y0: y, x1: x, y1: y });
      setDrag({ kind: 'roi' });
    } else if (interaction === 'scale') {
      props.onScaleLineChange({ x0: x, y0: y, x1: x, y1: y });
      setDrag({ kind: 'scale' });
    } else if (interaction === 'correct') {
      let nearest = -1;
      let best = Infinity;
      controls.forEach((control, index) => {
        const cy = sampleFrontier(frontier, control.x) + control.dy;
        const d = Math.hypot(control.x - x, cy - y);
        if (d < best) {
          best = d;
          nearest = index;
        }
      });
      if (nearest >= 0 && best < HANDLE_RADIUS * 3) setDrag({ kind: 'control', index: nearest });
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag) return;
    const { x, y } = toLocal(event);

    if (drag.kind === 'roi') {
      props.onRoiChange({ ...roi, x1: x, y1: y });
    } else if (drag.kind === 'scale' && scaleLine) {
      props.onScaleLineChange({ ...scaleLine, x1: x, y1: y });
    } else if (drag.kind === 'control' && drag.index !== undefined) {
      const control = controls[drag.index];
      const base = sampleFrontier(frontier, control.x);
      const next = [...controls];
      next[drag.index] = { ...control, dy: y - base };
      props.onControlsChange(next);
    }
  };

  const onPointerUp = () => {
    if (drag?.kind === 'roi') {
      // Normalise so a drag in any direction gives a sane rectangle.
      props.onRoiChange({
        x0: Math.min(roi.x0, roi.x1),
        x1: Math.max(roi.x0, roi.x1),
        y0: Math.min(roi.y0, roi.y1),
        y1: Math.max(roi.y0, roi.y1),
      });
    }
    setDrag(null);
  };

  return (
    <div className="overlay">
      <canvas
        ref={ref}
        className={`overlay-canvas interaction-${interaction}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      <label className="toggle">
        <input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} />
        Show what the model detected as hair
      </label>
    </div>
  );
}

function sampleFrontier(frontier: Frontier | null, x: number): number {
  if (!frontier) return 0;
  let best = NaN;
  let bestDistance = Infinity;
  for (let i = 0; i < frontier.xs.length; i++) {
    if (Number.isNaN(frontier.ys[i])) continue;
    const d = Math.abs(frontier.xs[i] - x);
    if (d < bestDistance) {
      bestDistance = d;
      best = frontier.ys[i];
    }
  }
  return Number.isNaN(best) ? 0 : best;
}

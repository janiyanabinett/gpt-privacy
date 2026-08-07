import { useEffect, useRef } from 'react';

/**
 * The hairline as other people actually see it.
 *
 * Wig blindness is partly ordinary perceptual adaptation: forty minutes at ten
 * inches in bathroom light and the visual system stops flagging what it sees.
 * But it is also a sampling problem — the wearer only ever inspects the hairline
 * from a distance nobody else ever views it from.
 *
 * Downsampling and re-enlarging discards the same high-frequency detail that
 * distance discards, so a hard lace edge that is invisible at arm's length
 * stays visible here, while genuine fine texture disappears the way it does in
 * life. The flash view exists because direct light is what exposes lace and
 * unbleached knots, and it is the lighting most photos of you get taken in.
 */

const VIEWS = [
  { label: 'Close up', divisor: 1, flash: false },
  { label: 'Arm’s length', divisor: 3, flash: false },
  { label: 'Across a room', divisor: 8, flash: false },
  { label: 'Phone flash', divisor: 3, flash: true },
] as const;

export function DistanceView({ canvas }: { canvas: HTMLCanvasElement }) {
  return (
    <section className="panel">
      <h2>How it reads to other people</h2>
      <div className="distance-grid">
        {VIEWS.map((view) => (
          <figure key={view.label}>
            <Rendered canvas={canvas} divisor={view.divisor} flash={view.flash} />
            <figcaption>{view.label}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function Rendered({
  canvas,
  divisor,
  flash,
}: {
  canvas: HTMLCanvasElement;
  divisor: number;
  flash: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    const width = 260;
    const height = Math.round((canvas.height / canvas.width) * width);
    target.width = width;
    target.height = height;

    const ctx = target.getContext('2d');
    if (!ctx) return;

    if (divisor === 1) {
      ctx.drawImage(canvas, 0, 0, width, height);
    } else {
      // Round-trip through a smaller buffer to throw away the detail that
      // distance would throw away.
      const small = document.createElement('canvas');
      small.width = Math.max(1, Math.round(width / divisor));
      small.height = Math.max(1, Math.round(height / divisor));
      const smallCtx = small.getContext('2d');
      if (!smallCtx) return;
      smallCtx.drawImage(canvas, 0, 0, small.width, small.height);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(small, 0, 0, width, height);
    }

    if (flash) {
      const data = ctx.getImageData(0, 0, width, height);
      for (let i = 0; i < data.data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          // Lift and harden: direct light blows out skin and makes the lace
          // edge read harder than it does in diffuse light.
          const v = data.data[i + c] / 255;
          data.data[i + c] = Math.min(255, Math.round((Math.pow(v, 0.75) * 1.18) * 255));
        }
      }
      ctx.putImageData(data, 0, 0);
    }
  }, [canvas, divisor, flash]);

  return <canvas ref={ref} className="distance-canvas" />;
}

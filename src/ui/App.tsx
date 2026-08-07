import { useCallback, useMemo, useState } from 'react';
import { analyze } from '../analysis/analyze';
import { correctFrontier, extractFrontier } from '../analysis/hairline';
import { distance, scaleFromIpd, scaleFromReference } from '../analysis/scale';
import type { ControlPoint } from '../analysis/hairline';
import type { Roi, Scale } from '../analysis/types';
import { detectFace, foreheadRoi } from '../vision/landmarks';
import { segment } from '../vision/segmenter';
import type { Segmented } from '../vision/segmenter';
import type { FaceGeometry } from '../vision/landmarks';
import { DistanceView } from './DistanceView';
import { MaskOverlay } from './MaskOverlay';
import type { Interaction } from './MaskOverlay';
import { MetricsPanel } from './MetricsPanel';

interface Loaded {
  segmented: Segmented;
  face: FaceGeometry | null;
}

const CONTROL_COUNT = 7;

export function App() {
  const [status, setStatus] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [roi, setRoi] = useState<Roi | null>(null);
  const [controls, setControls] = useState<ControlPoint[]>([]);
  const [interaction, setInteraction] = useState<Interaction>('inspect');
  const [scaleLine, setScaleLine] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null,
  );
  const [referenceMm, setReferenceMm] = useState(100);

  const onFile = useCallback(async (file: File) => {
    setStatus('Reading photo…');
    setLoaded(null);
    setControls([]);
    setScaleLine(null);

    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();

      setStatus('Finding hair and skin…');
      const segmented = await segment(image);

      setStatus('Looking for a face…');
      const face = await detectFace(segmented.canvas);

      const initialRoi = face
        ? foreheadRoi(face, segmented.mask.height)
        : {
            x0: segmented.mask.width * 0.25,
            y0: segmented.mask.height * 0.1,
            x1: segmented.mask.width * 0.75,
            y1: segmented.mask.height * 0.6,
          };

      setRoi(initialRoi);
      setControls(
        Array.from({ length: CONTROL_COUNT }, (_, i) => ({
          x: initialRoi.x0 + ((initialRoi.x1 - initialRoi.x0) * i) / (CONTROL_COUNT - 1),
          dy: 0,
        })),
      );
      setLoaded({ segmented, face });
      setInteraction(face ? 'inspect' : 'roi');
      setStatus(null);
    } catch (error) {
      setStatus(`Could not read that photo: ${(error as Error).message}`);
    } finally {
      URL.revokeObjectURL(url);
    }
  }, []);

  const scale: Scale | null = useMemo(() => {
    if (!loaded) return null;
    if (loaded.face) return scaleFromIpd(loaded.face.leftPupil, loaded.face.rightPupil);
    if (scaleLine) {
      const px = distance({ x: scaleLine.x0, y: scaleLine.y0 }, { x: scaleLine.x1, y: scaleLine.y1 });
      if (px > 1 && referenceMm > 0) return scaleFromReference(px, referenceMm);
    }
    return null;
  }, [loaded, scaleLine, referenceMm]);

  const report = useMemo(() => {
    if (!loaded || !roi || !scale) return null;
    const raw = extractFrontier(loaded.segmented.mask, roi, scale);
    const frontier = correctFrontier(raw, controls);
    return {
      frontier,
      result: analyze({
        mask: loaded.segmented.mask,
        luma: loaded.segmented.luma,
        scale,
        roi,
        mode: loaded.face ? ('on-head' as const) : ('on-stand' as const),
        face: loaded.face
          ? {
              midlineX: loaded.face.midlineX,
              browY: loaded.face.browY,
              noseBaseY: loaded.face.noseBaseY,
            }
          : undefined,
        frontier,
      }),
    };
  }, [loaded, roi, scale, controls]);

  return (
    <main>
      <header>
        <h1>Hairline Analyzer</h1>
        <p className="lede">
          Measures how a plucked lace hairline actually reads — density build-up, edge texture,
          symmetry, bald patches — and says what to change and when to stop. Everything runs on
          this device; the photo is never uploaded.
        </p>
      </header>

      {!loaded && (
        <section className="panel drop">
          <label className="drop-target">
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onFile(file);
              }}
            />
            <span>Choose a photo</span>
            <small>
              Straight on, even light, hair pushed back off the forehead. Works on a head or on a
              stand.
            </small>
          </label>
          {status && <p className="status">{status}</p>}
        </section>
      )}

      {loaded && roi && (
        <div className="layout">
          <section className="panel">
            <div className="toolbar">
              <button
                className={interaction === 'inspect' ? 'active' : ''}
                onClick={() => setInteraction('inspect')}
              >
                Inspect
              </button>
              <button
                className={interaction === 'roi' ? 'active' : ''}
                onClick={() => setInteraction('roi')}
              >
                Set region
              </button>
              {!loaded.face && (
                <button
                  className={interaction === 'scale' ? 'active' : ''}
                  onClick={() => setInteraction('scale')}
                >
                  Set scale
                </button>
              )}
              <button
                className={interaction === 'correct' ? 'active' : ''}
                onClick={() => setInteraction('correct')}
              >
                Correct hairline
              </button>
              <button onClick={() => setLoaded(null)}>New photo</button>
            </div>

            <p className="hint">{hintFor(interaction, Boolean(loaded.face))}</p>

            {!loaded.face && (
              <label className="reference">
                Marked length is
                <input
                  type="number"
                  min={1}
                  value={referenceMm}
                  onChange={(e) => setReferenceMm(Number(e.target.value))}
                />
                mm
              </label>
            )}

            <MaskOverlay
              canvas={loaded.segmented.canvas}
              mask={loaded.segmented.mask}
              frontier={report?.frontier ?? null}
              roi={roi}
              controls={controls}
              interaction={interaction}
              scaleLine={scaleLine}
              onRoiChange={setRoi}
              onControlsChange={setControls}
              onScaleLineChange={setScaleLine}
            />
          </section>

          {report ? (
            <MetricsPanel report={report.result} />
          ) : (
            <section className="panel">
              <p className="status">
                {loaded.face
                  ? 'Waiting for a usable region.'
                  : 'No face found, so this is a wig-on-a-stand shot. Use “Set scale” to drag a line across something you can measure, and type its real length — every millimetre figure depends on it.'}
              </p>
            </section>
          )}

          <DistanceView canvas={loaded.segmented.canvas} />
        </div>
      )}
    </main>
  );
}

function hintFor(interaction: Interaction, hasFace: boolean): string {
  switch (interaction) {
    case 'roi':
      return hasFace
        ? 'Drag across the forehead to change the searched region. It must stop above the eyebrows — brows segment as hair and will be measured as a hairline.'
        : 'Drag a box over the hairline area. Keep it above anything else hair-coloured.';
    case 'scale':
      return 'Drag a line across something whose real length you know, then type that length below.';
    case 'correct':
      return 'Drag the handles where the green line sits wrong. This shifts the detected line without smoothing it, so the texture measurement stays honest.';
    default:
      return 'Green is the hairline that was detected. Purple is what the model called hair. Check both before trusting the numbers.';
  }
}

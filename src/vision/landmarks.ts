import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Point } from '../analysis/scale';

/**
 * Face landmarks, used for two things only: the millimetre ruler (pupil
 * spacing) and the facial thirds that say whether the hairline sits right on
 * this particular face.
 */

let landmarkerPromise: Promise<FaceLandmarker> | null = null;

function loadLandmarker(): Promise<FaceLandmarker> {
  landmarkerPromise ??= (async () => {
    const vision = await FilesetResolver.forVisionTasks('/wasm');
    return FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: '/models/face_landmarker.task' },
      runningMode: 'IMAGE',
      numFaces: 1,
    });
  })();
  return landmarkerPromise;
}

/**
 * Indices into MediaPipe's 478-point face mesh.
 * The last ten points are the irises, which is why the iris centres are
 * available at all — they give a far more stable ruler than any face width.
 */
const LANDMARK = {
  leftIris: 468,
  rightIris: 473,
  /** Glabella, between the brows: doubles as the brow line and the midline. */
  glabella: 9,
  /** Subnasale, where the nose meets the lip. */
  noseBase: 2,
  chin: 152,
  leftTemple: 234,
  rightTemple: 454,
} as const;

export interface FaceGeometry {
  leftPupil: Point;
  rightPupil: Point;
  midlineX: number;
  browY: number;
  noseBaseY: number;
  chinY: number;
  leftTempleX: number;
  rightTempleX: number;
}

/** Returns null when no face is found — the wig-on-a-stand case. */
export async function detectFace(
  canvas: HTMLCanvasElement,
): Promise<FaceGeometry | null> {
  const landmarker = await loadLandmarker();
  const result = landmarker.detect(canvas);
  const points = result.faceLandmarks?.[0];
  if (!points || points.length < 478) return null;

  const at = (index: number): Point => ({
    x: points[index].x * canvas.width,
    y: points[index].y * canvas.height,
  });

  const leftPupil = at(LANDMARK.leftIris);
  const rightPupil = at(LANDMARK.rightIris);
  const glabella = at(LANDMARK.glabella);

  return {
    leftPupil,
    rightPupil,
    midlineX: glabella.x,
    browY: glabella.y,
    noseBaseY: at(LANDMARK.noseBase).y,
    chinY: at(LANDMARK.chin).y,
    leftTempleX: at(LANDMARK.leftTemple).x,
    rightTempleX: at(LANDMARK.rightTemple).x,
  };
}

/**
 * The region searched for the hairline: the span between the temples, from the
 * top of the frame down to the brow.
 *
 * Stopping at the brow is not a detail. Eyebrows segment as hair, and without
 * that bound the search would happily settle on the brow line and measure it as
 * a hairline. The frontal hairline is also the only part this tool claims to
 * analyse — the temples proper turn nearly vertical, where a column-wise scan
 * stops meaning anything.
 */
export function foreheadRoi(face: FaceGeometry, height: number) {
  const inset = (face.rightTempleX - face.leftTempleX) * 0.12;
  return {
    x0: face.leftTempleX + inset,
    x1: face.rightTempleX - inset,
    y0: 0,
    y1: Math.min(height - 1, face.browY),
  };
}

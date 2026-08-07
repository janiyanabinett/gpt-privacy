import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import type { Luma, Mask } from '../analysis/types';

/**
 * Hair/skin segmentation, running entirely in the browser.
 *
 * The model and its wasm runtime are served from this origin (see
 * scripts/fetch-models.mjs). Nothing about the photo leaves the device — that
 * is the point, given what these photos are of.
 */

let segmenterPromise: Promise<ImageSegmenter> | null = null;

function loadSegmenter(): Promise<ImageSegmenter> {
  segmenterPromise ??= (async () => {
    const vision = await FilesetResolver.forVisionTasks('/wasm');
    return ImageSegmenter.createFromOptions(vision, {
      baseOptions: { modelAssetPath: '/models/selfie_multiclass_256x256.tflite' },
      runningMode: 'IMAGE',
      outputCategoryMask: true,
      outputConfidenceMasks: true,
    });
  })();
  return segmenterPromise;
}

export interface Segmented {
  mask: Mask;
  luma: Luma;
  /** The analysis-resolution canvas the mask is aligned to. */
  canvas: HTMLCanvasElement;
}

/** Longest edge used for analysis. Larger costs time without adding detail. */
const ANALYSIS_MAX_EDGE = 1024;

export async function segment(image: HTMLImageElement): Promise<Segmented> {
  const scale = Math.min(1, ANALYSIS_MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('could not get a 2D canvas context');
  ctx.drawImage(image, 0, 0, width, height);

  const pixels = ctx.getImageData(0, 0, width, height).data;
  const values = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    // Rec. 601 luma, which is what perceived lightness tracks closely enough here.
    values[i] =
      (0.299 * pixels[i * 4] + 0.587 * pixels[i * 4 + 1] + 0.114 * pixels[i * 4 + 2]) / 255;
  }

  const segmenter = await loadSegmenter();
  const result = segmenter.segment(canvas);

  try {
    const category = result.categoryMask;
    if (!category) throw new Error('segmentation returned no category mask');

    const rawLabels = category.getAsUint8Array();
    const mw = category.width;
    const mh = category.height;

    // Per-class confidence maps, so the winning class's confidence can be read
    // back. Low confidence is what drives withholding a metric rather than
    // reporting a number nobody can audit.
    const confidenceByClass = (result.confidenceMasks ?? []).map((m) => m.getAsFloat32Array());

    const labels = new Uint8Array(width * height);
    const confidence = new Float32Array(width * height);

    for (let y = 0; y < height; y++) {
      const sy = mh === height ? y : Math.min(mh - 1, Math.floor((y * mh) / height));
      for (let x = 0; x < width; x++) {
        const sx = mw === width ? x : Math.min(mw - 1, Math.floor((x * mw) / width));
        const src = sy * mw + sx;
        const dst = y * width + x;
        const label = rawLabels[src];
        labels[dst] = label;
        const map = confidenceByClass[label];
        confidence[dst] = map ? map[src] : 1;
      }
    }

    return {
      mask: { width, height, labels, confidence },
      luma: { width, height, values },
      canvas,
    };
  } finally {
    result.close();
  }
}

/** Class labels emitted by MediaPipe's `selfie_multiclass_256x256` segmenter. */
export const SegClass = {
  Background: 0,
  Hair: 1,
  BodySkin: 2,
  FaceSkin: 3,
  Clothes: 4,
  Others: 5,
} as const;

export type SegClassValue = (typeof SegClass)[keyof typeof SegClass];

/** A per-pixel segmentation of one photo. */
export interface Mask {
  width: number;
  height: number;
  /** Winning class per pixel, row-major, length `width * height`. */
  labels: Uint8Array;
  /** Confidence of the winning class, 0..1, row-major. */
  confidence: Float32Array;
}

/** Grayscale luminance of the source photo, 0..1, row-major. Used for knot contrast. */
export interface Luma {
  width: number;
  height: number;
  values: Float32Array;
}

/**
 * Physical scale. Every threshold in this codebase is expressed in millimetres,
 * so that results are comparable across phones, crops and resolutions.
 */
export interface Scale {
  mmPerPx: number;
  source: 'ipd' | 'manual';
}

/** Rectangular region of the photo to analyse (the forehead span). */
export interface Roi {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * The extracted hairline. `ys[i]` is the y pixel coordinate at which hair
 * coverage crosses 50% for column `xs[i]`, or NaN where it could not be found.
 */
export interface Frontier {
  xs: Float64Array;
  ys: Float64Array;
  /** Mean segmentation confidence in the local band, per sample. */
  confidence: Float64Array;
  /** Fraction of columns where a crossing was found. */
  coverage: number;
}

export type Severity = 'good' | 'warn' | 'bad' | 'unknown';

export interface MetricResult {
  id: string;
  label: string;
  severity: Severity;
  /** Human-readable value, e.g. "11.4 mm". Null when withheld. */
  display: string | null;
  /** Raw numbers for tests and for advice generation. */
  values: Record<string, number>;
  /** Set when the metric was withheld rather than computed. */
  withheldReason?: string;
}

export interface Advice {
  metricId: string;
  severity: Severity;
  text: string;
}

export interface AnalysisReport {
  mode: 'on-head' | 'on-stand';
  scale: Scale;
  metrics: MetricResult[];
  advice: Advice[];
  /** 0-100. Null when too many metrics were withheld to score honestly. */
  score: number | null;
  notes: string[];
}

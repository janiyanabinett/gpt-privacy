/**
 * What a "natural" hairline is expected to look like, numerically.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * READ THIS BEFORE TRUSTING ANY NUMBER THIS FILE PRODUCES.
 *
 * These constants are a DESIGN PRIOR, not measured data. They were derived by
 * translating published stylist guidance (a sparse front edge ramping to full
 * density over roughly one to two centimetres; irregular rather than uniform
 * spacing; natural asymmetry) into thresholds a program can check. No curve
 * here has been fitted to, or validated against, photographs of real hairlines.
 *
 * Consequences, which the UI is expected to honour:
 *   - Report bands ("natural" / "too hard" / "over-plucked"), not false
 *     precision. A score of 71 does not mean more than "roughly this band".
 *   - Treat a borderline result as inconclusive, not as a verdict.
 *   - Calibrating these against a labelled photo set is the single highest-value
 *     follow-up for this project. Until then, every threshold is a hypothesis.
 *
 * Everything is in millimetres. Nothing downstream should hard-code a pixel.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Mean adult interpupillary distance, used as the on-head ruler. */
export const ADULT_IPD_MM = 63;

export const FRONTIER = {
  /**
   * Height of the vertical window used to decide "is this hair yet".
   * Deliberately smoothed in y only, never across columns: horizontal
   * smoothing would erase the very jaggedness the irregularity metric exists
   * to measure.
   */
  windowMm: 2,
  /** Coverage level that defines the hairline contour. */
  crossingCoverage: 0.5,
  /** Columns sampled across the span. */
  samples: 256,

  /**
   * How far below a candidate crossing must stay empty for it to count as the
   * hairline.
   *
   * Without this, the first thin spot wins. Two things break: a bald patch
   * behind the hairline captures the contour (measured: the frontier landed on
   * the patch's upper edge, 22px above the true hairline, which then hid the
   * patch from the metric meant to find it), and random gaps in a properly
   * plucked sparse front pull the contour upward — the softer the hairline, the
   * worse the bias, which is backwards.
   *
   * Requiring the emptiness to persist distinguishes the hairline, which has
   * bare forehead below it, from a hole, which has hair below it.
   *
   * The distance has to exceed the height of a plausible bald patch, or the
   * check passes while still inside one. A patch taller than this will still
   * capture the contour — at which point the hairline has bigger problems than
   * this tool can measure, and the mask overlay shows the user what happened.
   */
  persistenceMm: 12,
  persistenceMaxCoverage: 0.35,
} as const;

export const DENSITY = {
  /** Sampling window for the coverage-vs-depth profile. */
  minDepthMm: -14,
  maxDepthMm: 24,
  stepMm: 0.5,

  /**
   * Length over which the frontier is smoothed before being used as the depth
   * reference. Long enough to average out per-column noise, short enough to
   * follow the hairline's actual shape.
   */
  profileSmoothingMm: 12,

  /** Coverage levels whose separation defines the ramp. */
  rampLowCoverage: 0.15,
  rampHighCoverage: 0.85,

  /** A ramp shorter than this is an unplucked wall of hair. */
  hardEdgeMaxMm: 4,
  /** Comfortable natural band. */
  naturalMinMm: 6,
  naturalMaxMm: 18,
  /** Beyond this the front is diffuse — usually over-plucked. */
  diffuseMinMm: 25,

  /** Coverage deep behind the hairline should approach solid. */
  terminalDepthMm: 18,
  terminalCoverageMin: 0.85,
} as const;

export const IRREGULARITY = {
  /**
   * The overall arc of the head is removed by subtracting a least-squares
   * quadratic, not a moving average. A moving average wide enough to model the
   * arc also swallows scalloping at 20-40mm — exactly the damage this metric
   * exists to catch — and one narrow enough to spare it does not model the arc.
   * A quadratic separates them cleanly and has no edge artefacts.
   */
  detrendPolynomialDegree: 2,
  /** Split between "fine jaggedness" and "coarse scalloping". */
  splitWindowMm: 3,

  /**
   * Fine, high-frequency variation is what makes a hairline read as real.
   * Below the floor it looks machine-cut; above the ceiling it is shredded.
   */
  fineMinMm: 0.3,
  fineMaxMm: 3.0,

  /**
   * Coarse, low-frequency variation is damage: scalloped bites out of the
   * hairline from plucking too much in one spot.
   */
  coarseMaxMm: 3.0,

  /** |residual| below this counts as "flat" when measuring straight runs. */
  flatToleranceMm: 0.25,
  /** A dead-straight run longer than this is visible as fake. */
  straightRunMaxMm: 15,
} as const;

export const SYMMETRY = {
  /** Below this the two sides match too well to be real. */
  suspiciouslyEvenMm: 0.5,
  /** Above this the sides visibly disagree. */
  lopsidedMm: 6,
  /** Left/right density ratio beyond this means one temple got plucked harder. */
  densityRatioMax: 1.3,
} as const;

export const PLACEMENT = {
  /** Ratio of the upper facial third (hairline→brow) to the middle (brow→nose base). */
  lowMin: 0.75,
  highMax: 1.3,
} as const;

export const HOLES = {
  /** Depth behind the frontier searched for gaps. */
  searchDepthMm: 15,
  /** Ignore specks below this; they are segmentation noise, not bald patches. */
  minAreaMm2: 2,
  /** Above this a gap is visible to the naked eye. */
  reportAreaMm2: 8,
} as const;

export const KNOTS = {
  /** Band just behind the frontier, where knots sit. */
  hairBandMm: [0, 5] as const,
  /** Band of bare forehead used as the skin reference. */
  skinBandMm: [-8, -3] as const,
  /** Michelson contrast above this reads as visible dark dots. */
  visibleContrast: 0.35,
} as const;

/** Minimum segmentation confidence for a metric to be reported at all. */
export const MIN_CONFIDENCE = 0.6;
/** Minimum fraction of the span where the frontier must be locatable. */
export const MIN_FRONTIER_COVERAGE = 0.7;

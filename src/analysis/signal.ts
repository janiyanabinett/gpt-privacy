/** Small numeric helpers shared by the shape metrics. */

/** Resample scattered (x, y) samples onto a uniform x grid by linear interpolation. */
export function resampleUniform(
  xs: number[],
  ys: number[],
  count: number,
): { xs: Float64Array; ys: Float64Array; spacing: number } {
  if (xs.length < 2) {
    return { xs: new Float64Array(0), ys: new Float64Array(0), spacing: 0 };
  }
  const x0 = xs[0];
  const x1 = xs[xs.length - 1];
  const spacing = (x1 - x0) / (count - 1);
  const outX = new Float64Array(count);
  const outY = new Float64Array(count);

  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const x = x0 + spacing * i;
    outX[i] = x;
    while (cursor < xs.length - 2 && xs[cursor + 1] < x) cursor++;
    const xa = xs[cursor];
    const xb = xs[cursor + 1];
    const ya = ys[cursor];
    const yb = ys[cursor + 1];
    const t = xb === xa ? 0 : (x - xa) / (xb - xa);
    outY[i] = ya + (yb - ya) * t;
  }
  return { xs: outX, ys: outY, spacing };
}

/**
 * Subtract a least-squares polynomial of the given degree, removing the broad
 * curve of the head while leaving local structure intact.
 */
export function detrendPolynomial(
  xs: Float64Array,
  ys: Float64Array,
  degree: number,
): Float64Array {
  const n = xs.length;
  if (n === 0) return new Float64Array(0);

  // Centre and scale x for conditioning: raw millimetre coordinates raised to a
  // power produce a Vandermonde matrix that is near-singular.
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const half = Math.max(1e-9, (xs[n - 1] - xs[0]) / 2);
  const t = Float64Array.from(xs, (x) => (x - mean) / half);

  const m = degree + 1;
  // Normal equations: (VᵀV) c = Vᵀy, built directly from power sums.
  const powerSums = new Float64Array(2 * degree + 1);
  for (let i = 0; i < n; i++) {
    let p = 1;
    for (let k = 0; k <= 2 * degree; k++) {
      powerSums[k] += p;
      p *= t[i];
    }
  }
  const rhs = new Float64Array(m);
  for (let i = 0; i < n; i++) {
    let p = 1;
    for (let k = 0; k < m; k++) {
      rhs[k] += ys[i] * p;
      p *= t[i];
    }
  }
  const a: number[][] = [];
  for (let r = 0; r < m; r++) {
    const row = new Array<number>(m + 1);
    for (let c = 0; c < m; c++) row[c] = powerSums[r + c];
    row[m] = rhs[r];
    a.push(row);
  }

  // Gauss-Jordan with partial pivoting.
  for (let col = 0; col < m; col++) {
    let pivot = col;
    for (let r = col + 1; r < m; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    }
    const tmp = a[col];
    a[col] = a[pivot];
    a[pivot] = tmp;
    const p = a[col][col];
    if (Math.abs(p) < 1e-12) continue;
    for (let c = col; c <= m; c++) a[col][c] /= p;
    for (let r = 0; r < m; r++) {
      if (r === col) continue;
      const f = a[r][col];
      if (f === 0) continue;
      for (let c = col; c <= m; c++) a[r][c] -= f * a[col][c];
    }
  }

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let fit = 0;
    let p = 1;
    for (let k = 0; k < m; k++) {
      fit += a[k][m] * p;
      p *= t[i];
    }
    out[i] = ys[i] - fit;
  }
  return out;
}

/** Centred moving average with a window given in samples. */
export function movingAverage(values: Float64Array, windowSamples: number): Float64Array {
  const n = values.length;
  const w = Math.max(1, Math.round(windowSamples));
  const half = Math.floor(w / 2);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let count = 0;
    for (let j = i - half; j <= i + half; j++) {
      if (j < 0 || j >= n) continue;
      sum += values[j];
      count++;
    }
    out[i] = count === 0 ? 0 : sum / count;
  }
  return out;
}

export function rms(values: Float64Array): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i] * values[i];
  return Math.sqrt(sum / values.length);
}

export function mean(values: ArrayLike<number>): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isNaN(v)) continue;
    sum += v;
    count++;
  }
  return count === 0 ? NaN : sum / count;
}

/**
 * First depth at which a monotonically-rising profile crosses `level`,
 * linearly interpolated. NaN when the profile never reaches it.
 */
export function crossing(
  xs: Float64Array,
  ys: Float64Array,
  level: number,
): number {
  for (let i = 1; i < ys.length; i++) {
    const a = ys[i - 1];
    const b = ys[i];
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    if (a < level && b >= level) {
      const t = b === a ? 0 : (level - a) / (b - a);
      return xs[i - 1] + (xs[i] - xs[i - 1]) * t;
    }
  }
  return NaN;
}

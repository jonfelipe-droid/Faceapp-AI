/**
 * PROTÓTIPO (não ligado ao app) — Thin Plate Spline 2D.
 *
 * Kernel U(r) = r² ln r (U(0) = 0), com termo afim: u(p) = a0 + a1·x + a2·y + Σ wi U(|p − ci|).
 * Sistema [[K + λI, P], [Pᵀ, 0]] [w; a] = [d; 0]. Minimiza a energia de flexão (curvatura total).
 * Suporte GLOBAL (U cresce com r): é o que se quer avaliar quanto à influência fora da região.
 * Coordenadas são normalizadas por `scale` (raio de referência) para condicionar o sistema.
 */
export interface TpsField {
  n: number;
  scale: number;
  centers: Float64Array;
  w: Float64Array; // n*2
  a: Float64Array; // 3*2
}

export const tpsKernel = (r2: number): number => (r2 < 1e-24 ? 0 : 0.5 * r2 * Math.log(r2)); // r² ln r = ½ r² ln r²

/** Resolve A x = b (eliminação de Gauss com pivô parcial). A é n×n (linha-maior) e é destruída. */
export function solveDense(A: Float64Array, b: Float64Array, n: number): Float64Array {
  const x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let piv = c, best = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]) > best) { best = Math.abs(A[r * n + c]); piv = r; }
    if (best < 1e-14) throw new Error('Sistema singular');
    if (piv !== c) {
      for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[piv * n + k]; A[piv * n + k] = t; }
      const t = x[c]; x[c] = x[piv]; x[piv] = t;
    }
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / A[c * n + c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k];
      x[r] -= f * x[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r];
    for (let k = r + 1; k < n; k++) s -= A[r * n + k] * x[k];
    x[r] = s / A[r * n + r];
  }
  return x;
}

export function solveTps(points: ArrayLike<number>, disp: ArrayLike<number>, scale: number, lambda = 0): TpsField {
  const n = points.length / 2;
  const m = n + 3;
  const A = new Float64Array(m * m);
  const P = (i: number, k: number) => points[i * 2 + k] / scale;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i * m + j] = tpsKernel((P(i, 0) - P(j, 0)) ** 2 + (P(i, 1) - P(j, 1)) ** 2);
    A[i * m + i] += lambda;
    A[i * m + n] = 1; A[i * m + n + 1] = P(i, 0); A[i * m + n + 2] = P(i, 1);
    A[n * m + i] = 1; A[(n + 1) * m + i] = P(i, 0); A[(n + 2) * m + i] = P(i, 1);
  }
  const w = new Float64Array(n * 2), a = new Float64Array(6);
  for (let k = 0; k < 2; k++) {
    const b = new Float64Array(m);
    for (let i = 0; i < n; i++) b[i] = disp[i * 2 + k];
    const x = solveDense(Float64Array.from(A), b, m);
    for (let i = 0; i < n; i++) w[i * 2 + k] = x[i];
    for (let q = 0; q < 3; q++) a[q * 2 + k] = x[n + q];
  }
  return { n, scale, centers: Float64Array.from(points), w, a };
}

export function evalTps(f: TpsField, x: number, y: number, out: Float64Array): void {
  const px = x / f.scale, py = y / f.scale;
  let ux = f.a[0] + f.a[2] * px + f.a[4] * py;
  let uy = f.a[1] + f.a[3] * px + f.a[5] * py;
  for (let i = 0; i < f.n; i++) {
    const k = tpsKernel((px - f.centers[i * 2] / f.scale) ** 2 + (py - f.centers[i * 2 + 1] / f.scale) ** 2);
    ux += f.w[i * 2] * k;
    uy += f.w[i * 2 + 1] * k;
  }
  out[0] = ux;
  out[1] = uy;
}

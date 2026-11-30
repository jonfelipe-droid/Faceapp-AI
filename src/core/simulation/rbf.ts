/**
 * Interpolação por funções de base radial com suporte compacto (Wendland C2).
 * - Exata nos pontos de controle (deslocamento prescrito) e nas âncoras (deslocamento zero).
 * - Suave (C2) e LOCAL: nada se move fora do raio de suporte → preserva o restante do rosto.
 * - O núcleo de Wendland C2 é positivo-definido em até 3 dimensões → sistema sempre solúvel (Cholesky).
 */

export function wendland(r: number): number {
  if (r >= 1) return 0;
  const t = 1 - r;
  return t * t * t * t * (4 * r + 1);
}

/** derivada de wendland em relação a r */
export function wendlandDeriv(r: number): number {
  if (r >= 1) return 0;
  const t = 1 - r;
  return -20 * r * t * t * t;
}

export interface RbfField {
  dim: 2 | 3;
  n: number;
  centers: Float64Array; // n*dim
  weights: Float64Array; // n*dim (um peso vetorial por centro)
  radius: number;
}

/** Decomposição de Cholesky in-place (matriz n×n simétrica positiva-definida). */
export function cholesky(A: Float64Array, n: number): boolean {
  for (let j = 0; j < n; j++) {
    let s = A[j * n + j];
    for (let k = 0; k < j; k++) s -= A[j * n + k] * A[j * n + k];
    if (s <= 0) return false;
    const d = Math.sqrt(s);
    A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let t = A[i * n + j];
      for (let k = 0; k < j; k++) t -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = t / d;
    }
  }
  return true;
}

export function choleskySolve(L: Float64Array, n: number, b: Float64Array): Float64Array {
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k];
    y[i] = s / L[i * n + i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
    x[i] = s / L[i * n + i];
  }
  return x;
}

/**
 * Resolve o campo. points/disp são vetores achatados de dimensão dim.
 * Pontos duplicados (distância < 1e-6·raio) são fundidos (mantém o primeiro).
 */
export function solveRbf(points: ArrayLike<number>, disp: ArrayLike<number>, dim: 2 | 3, radius: number): RbfField {
  const n0 = points.length / dim;
  const keep: number[] = [];
  const eps = 1e-6 * radius;
  for (let i = 0; i < n0; i++) {
    let dup = false;
    for (const j of keep) {
      let d2 = 0;
      for (let k = 0; k < dim; k++) d2 += (points[i * dim + k] - points[j * dim + k]) ** 2;
      if (d2 < eps * eps) {
        dup = true;
        break;
      }
    }
    if (!dup) keep.push(i);
  }
  const n = keep.length;
  const centers = new Float64Array(n * dim);
  keep.forEach((src, i) => {
    for (let k = 0; k < dim; k++) centers[i * dim + k] = points[src * dim + k];
  });
  const A = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let d2 = 0;
      for (let k = 0; k < dim; k++) d2 += (centers[i * dim + k] - centers[j * dim + k]) ** 2;
      const v = wendland(Math.sqrt(d2) / radius);
      A[i * n + j] = v;
      A[j * n + i] = v;
    }
    A[i * n + i] += 1e-10; // regularização mínima
  }
  const weights = new Float64Array(n * dim);
  if (n === 0) return { dim, n, centers, weights, radius };
  if (!cholesky(A, n)) throw new Error('Sistema RBF não positivo-definido');
  for (let k = 0; k < dim; k++) {
    const b = new Float64Array(n);
    keep.forEach((src, i) => (b[i] = disp[src * dim + k]));
    const x = choleskySolve(A, n, b);
    for (let i = 0; i < n; i++) weights[i * dim + k] = x[i];
  }
  return { dim, n, centers, weights, radius };
}

/** Avalia o deslocamento no ponto p (acumula em out). */
export function evalRbf(f: RbfField, p: ArrayLike<number>, out: Float64Array): void {
  const { dim, n, centers, weights, radius } = f;
  const r2max = radius * radius;
  for (let i = 0; i < n; i++) {
    let d2 = 0;
    for (let k = 0; k < dim; k++) d2 += (p[k] - centers[i * dim + k]) ** 2;
    if (d2 >= r2max) continue;
    const w = wendland(Math.sqrt(d2) / radius);
    for (let k = 0; k < dim; k++) out[k] += w * weights[i * dim + k];
  }
}

/** Jacobiano 2D do campo (∂u/∂x, ∂u/∂y, ∂v/∂x, ∂v/∂y) acumulado em out. */
export function jacobianRbf2(f: RbfField, x: number, y: number, out: Float64Array): void {
  const { n, centers, weights, radius } = f;
  const r2max = radius * radius;
  for (let i = 0; i < n; i++) {
    const dx = x - centers[i * 2], dy = y - centers[i * 2 + 1];
    const d2 = dx * dx + dy * dy;
    // rejeição por distância ao quadrado (sem raiz) e sqrt no lugar de Math.hypot: mesma matemática, ~5× mais rápido
    if (d2 >= r2max || d2 < 1e-24) continue;
    const r = Math.sqrt(d2);
    const g = wendlandDeriv(r / radius) / (radius * r); // dφ/dx = φ'(r/R)/R · dx/r
    const wx = weights[i * 2], wy = weights[i * 2 + 1];
    out[0] += wx * g * dx;
    out[1] += wx * g * dy;
    out[2] += wy * g * dx;
    out[3] += wy * g * dy;
  }
}

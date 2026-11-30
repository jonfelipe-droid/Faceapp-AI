/**
 * PROTÓTIPO (não ligado ao app) — As-Rigid-As-Possible em malha triangulada 2D (Sorkine & Alexa 2007;
 * https://igl.ethz.ch/projects/ARAP/). Minimiza
 *   E(V') = Σi Σj∈N(i) wij ‖(v'i − v'j) − Ri (vi − vj)‖²
 * com restrições de posição (pontos fixos). Alterna:
 *   local : Ri = rotação ótima de Si = Σj wij (vi−vj)(v'i−v'j)ᵀ  (2D: θ = atan2(S12−S21, S11+S22));
 *   global: resolve o Laplaciano  Σj wij(v'i − v'j) = Σj wij/2 (Ri+Rj)(vi−vj)  para os vértices livres
 *           (matriz SPD fatorada UMA vez por Cholesky).
 * Pesos cotangentes (limitados a ≥ 0). Só deforma a MALHA: fora dela não há campo (limitação).
 */
import { cholesky, choleskySolve } from '../rbf';

export interface ArapResult {
  positions: Float64Array; // n*2
  /** energia após cada iteração (não crescente) */
  energy: number[];
  iterations: number;
  setupMs: number;
  iterMs: number;
}

export function buildWeights(V: ArrayLike<number>, tris: ArrayLike<number>, n: number): Map<number, number>[] {
  const W: Map<number, number>[] = Array.from({ length: n }, () => new Map());
  const add = (i: number, j: number, w: number) => {
    W[i].set(j, (W[i].get(j) ?? 0) + w);
    W[j].set(i, (W[j].get(i) ?? 0) + w);
  };
  for (let t = 0; t < tris.length; t += 3) {
    const idx = [tris[t], tris[t + 1], tris[t + 2]];
    for (let k = 0; k < 3; k++) {
      const a = idx[k], b = idx[(k + 1) % 3], c = idx[(k + 2) % 3]; // ângulo em c, oposto à aresta (a,b)
      const ux = V[a * 2] - V[c * 2], uy = V[a * 2 + 1] - V[c * 2 + 1];
      const vx = V[b * 2] - V[c * 2], vy = V[b * 2 + 1] - V[c * 2 + 1];
      const cross = Math.abs(ux * vy - uy * vx);
      const cot = cross < 1e-12 ? 0 : (ux * vx + uy * vy) / cross;
      add(a, b, Math.max(0.5 * cot, 0));
    }
  }
  for (let i = 0; i < n; i++) for (const [j, w] of W[i]) if (w < 1e-4) W[i].set(j, 1e-4);
  return W;
}

export function solveArap(V0: ArrayLike<number>, tris: ArrayLike<number>, fixedIdx: number[], fixedPos: ArrayLike<number>, opt: { iterations?: number; tol?: number } = {}): ArapResult {
  const t0 = performance.now();
  const n = V0.length / 2;
  const W = buildWeights(V0, tris, n);
  const isFixed = new Int32Array(n).fill(-1);
  fixedIdx.forEach((v, k) => (isFixed[v] = k));
  const free: number[] = [];
  const slot = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (isFixed[i] < 0) { slot[i] = free.length; free.push(i); }
  const m = free.length;
  const L = new Float64Array(m * m);
  for (const i of free) {
    const r = slot[i];
    for (const [j, w] of W[i]) {
      L[r * m + r] += w;
      if (isFixed[j] < 0) L[r * m + slot[j]] -= w;
    }
  }
  if (m > 0 && !cholesky(L, m)) throw new Error('ARAP: matriz global não positiva-definida (componente sem vértice fixo?)');
  const V = Float64Array.from(V0);
  fixedIdx.forEach((v, k) => { V[v * 2] = fixedPos[k * 2]; V[v * 2 + 1] = fixedPos[k * 2 + 1]; });
  const setupMs = performance.now() - t0;
  const t1 = performance.now();
  const R = new Float64Array(n * 4); // [c -s; s c]
  const energy: number[] = [];
  const maxIt = opt.iterations ?? 20, tol = opt.tol ?? 1e-6;
  let it = 0;
  for (; it < maxIt; it++) {
    // passo local
    for (let i = 0; i < n; i++) {
      let s11 = 0, s12 = 0, s21 = 0, s22 = 0;
      for (const [j, w] of W[i]) {
        const ex = V0[i * 2] - V0[j * 2], ey = V0[i * 2 + 1] - V0[j * 2 + 1];
        const fx = V[i * 2] - V[j * 2], fy = V[i * 2 + 1] - V[j * 2 + 1];
        s11 += w * ex * fx; s12 += w * ex * fy; s21 += w * ey * fx; s22 += w * ey * fy;
      }
      const th = Math.atan2(s12 - s21, s11 + s22);
      const c = Math.cos(th), s = Math.sin(th);
      R[i * 4] = c; R[i * 4 + 1] = -s; R[i * 4 + 2] = s; R[i * 4 + 3] = c;
    }
    // passo global
    if (m > 0) {
      const bx = new Float64Array(m), by = new Float64Array(m);
      for (const i of free) {
        const r = slot[i];
        for (const [j, w] of W[i]) {
          const ex = V0[i * 2] - V0[j * 2], ey = V0[i * 2 + 1] - V0[j * 2 + 1];
          const a = (R[i * 4] + R[j * 4]) / 2, b = (R[i * 4 + 1] + R[j * 4 + 1]) / 2, c = (R[i * 4 + 2] + R[j * 4 + 2]) / 2, d = (R[i * 4 + 3] + R[j * 4 + 3]) / 2;
          bx[r] += w * (a * ex + b * ey);
          by[r] += w * (c * ex + d * ey);
          if (isFixed[j] >= 0) { bx[r] += w * V[j * 2]; by[r] += w * V[j * 2 + 1]; }
        }
      }
      const sx = choleskySolve(L, m, bx), sy = choleskySolve(L, m, by);
      for (const i of free) { V[i * 2] = sx[slot[i]]; V[i * 2 + 1] = sy[slot[i]]; }
    }
    // energia (com as rotações da iteração; reavaliadas no próximo passo local)
    let E = 0;
    for (let i = 0; i < n; i++)
      for (const [j, w] of W[i]) {
        const ex = V0[i * 2] - V0[j * 2], ey = V0[i * 2 + 1] - V0[j * 2 + 1];
        const rx = R[i * 4] * ex + R[i * 4 + 1] * ey, ry = R[i * 4 + 2] * ex + R[i * 4 + 3] * ey;
        E += w * ((V[i * 2] - V[j * 2] - rx) ** 2 + (V[i * 2 + 1] - V[j * 2 + 1] - ry) ** 2);
      }
    energy.push(E);
    if (energy.length > 1 && Math.abs(energy[energy.length - 2] - E) < tol * (1 + E)) { it++; break; }
  }
  return { positions: V, energy, iterations: it, setupMs, iterMs: performance.now() - t1 };
}

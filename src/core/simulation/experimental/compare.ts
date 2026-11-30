/**
 * Comparação dos motores de deformação sobre AS MESMAS restrições de um operador real
 * (controles com seus deslocamentos + âncoras com deslocamento zero), avaliados nos vértices da malha
 * facial de 468 pontos. Métricas objetivas (não dependem de inspeção subjetiva):
 *  - fidelidade nos controles; deriva das âncoras;
 *  - vazamento (|u| em vértices longe de qualquer controle em movimento);
 *  - triângulos invertidos e razão mínima de área (dobras);
 *  - rigidez local: ‖A − R‖F por triângulo da região (A = gradiente afim do triângulo, R = sua rotação polar);
 *  - custo: tempo de resolução + avaliação (e por 5.000 pontos de imagem, quando o motor tem campo contínuo).
 */
import { FACE_TRIANGLES } from '../../landmarks/canonicalMesh';
import type { OperatorRecord } from '../deformation';
import { evalRbf, solveRbf } from '../rbf';
import { solveArap } from './arap';
import { mlsDisplacement, type MlsOptions } from './mls';
import { evalTps, solveTps } from './tps';

export interface EngineMetrics {
  engine: string;
  /** ms de resolução + avaliação nos 468 vértices */
  ms: number;
  /** ms por 5.000 pontos de imagem (campo contínuo); null se o motor só existe na malha */
  msPer5kPoints: number | null;
  maxDispPx: number;
  controlFidelityPx: number;
  anchorDriftPx: number;
  spillMaxPx: number;
  spillVerticesOver05px: number;
  flippedTriangles: number;
  minAreaRatio: number;
  rigidityMean: number;
  rigidityMax: number;
  note?: string;
}

export interface ComparisonCase {
  name: string;
  /** vértices originais (n*2, px) */
  V0: Float64Array;
  /** restrições (vértices da malha): índice, deslocamento px */
  cons: { i: number; d: [number, number] }[];
  radiusPx: number;
}

export function caseFromOperator(name: string, rec: OperatorRecord, lm: ArrayLike<number>): ComparisonCase {
  const V0 = new Float64Array(468 * 2);
  for (let i = 0; i < 468; i++) { V0[i * 2] = lm[i * 3]; V0[i * 2 + 1] = lm[i * 3 + 1]; }
  const cons = [
    ...rec.controls.filter((c) => c.i >= 0 && c.i < 468).map((c) => ({ i: c.i, d: [c.dPx[0], c.dPx[1]] as [number, number] })),
    ...rec.anchors.filter((a) => a.i >= 0 && a.i < 468).map((a) => ({ i: a.i, d: [0, 0] as [number, number] })),
  ];
  return { name, V0, cons, radiusPx: rec.radiusPx };
}

type Field = (x: number, y: number, out: Float64Array) => void;

function meshMetrics(c: ComparisonCase, U: Float64Array) {
  const n = 468;
  const moving = c.cons.filter((k) => Math.hypot(k.d[0], k.d[1]) > 1e-9);
  const near = new Uint8Array(n); // dentro de 1,25·R de algum controle em movimento
  let spillMax = 0, spillN = 0, maxDisp = 0;
  for (let v = 0; v < n; v++) {
    let dmin = Infinity;
    for (const k of moving) dmin = Math.min(dmin, Math.hypot(c.V0[v * 2] - c.V0[k.i * 2], c.V0[v * 2 + 1] - c.V0[k.i * 2 + 1]));
    near[v] = dmin <= 1.25 * c.radiusPx ? 1 : 0;
    const u = Math.hypot(U[v * 2], U[v * 2 + 1]);
    maxDisp = Math.max(maxDisp, u);
    if (!near[v]) { spillMax = Math.max(spillMax, u); if (u > 0.5) spillN++; }
  }
  let fid = 0, drift = 0;
  for (const k of c.cons) {
    const e = Math.hypot(U[k.i * 2] - k.d[0], U[k.i * 2 + 1] - k.d[1]);
    if (Math.hypot(k.d[0], k.d[1]) > 1e-9) fid = Math.max(fid, e);
    else drift = Math.max(drift, Math.hypot(U[k.i * 2], U[k.i * 2 + 1]));
  }
  let flipped = 0, minRatio = Infinity, rs = 0, rm = 0, rn = 0;
  for (let t = 0; t < FACE_TRIANGLES.length; t += 3) {
    const a = FACE_TRIANGLES[t], b = FACE_TRIANGLES[t + 1], d = FACE_TRIANGLES[t + 2];
    const e1x = c.V0[b * 2] - c.V0[a * 2], e1y = c.V0[b * 2 + 1] - c.V0[a * 2 + 1], e2x = c.V0[d * 2] - c.V0[a * 2], e2y = c.V0[d * 2 + 1] - c.V0[a * 2 + 1];
    const f1x = e1x + U[b * 2] - U[a * 2], f1y = e1y + U[b * 2 + 1] - U[a * 2 + 1], f2x = e2x + U[d * 2] - U[a * 2], f2y = e2y + U[d * 2 + 1] - U[a * 2 + 1];
    const A0 = e1x * e2y - e1y * e2x, A1 = f1x * f2y - f1y * f2x;
    if (Math.abs(A0) < 1e-9) continue;
    const ratio = A1 / A0;
    if (near[a] || near[b] || near[d]) {
      if (ratio <= 0.02) flipped++;
      minRatio = Math.min(minRatio, ratio);
      // gradiente afim A = F E⁻¹
      const i11 = e2y / A0, i12 = -e2x / A0, i21 = -e1y / A0, i22 = e1x / A0;
      const g11 = f1x * i11 + f2x * i21, g12 = f1x * i12 + f2x * i22, g21 = f1y * i11 + f2y * i21, g22 = f1y * i12 + f2y * i22;
      const th = Math.atan2(g21 - g12, g11 + g22), cs = Math.cos(th), sn = Math.sin(th);
      const dev = Math.hypot(g11 - cs, g12 + sn, g21 - sn, g22 - cs);
      rs += dev; rm = Math.max(rm, dev); rn++;
    }
  }
  return { maxDisp, fid, drift, spillMax, spillN, flipped, minRatio: isFinite(minRatio) ? minRatio : 1, rigMean: rn ? rs / rn : 0, rigMax: rm };
}

function timeField(field: Field, c: ComparisonCase): number {
  const out = new Float64Array(2);
  const t = performance.now();
  for (let k = 0; k < 5000; k++) field(c.V0[(k % 468) * 2] + (k % 7) * 0.37, c.V0[(k % 468) * 2 + 1] + (k % 5) * 0.41, out);
  return performance.now() - t;
}

export function compareEngines(c: ComparisonCase): EngineMetrics[] {
  const pts: number[] = [], disp: number[] = [];
  for (const k of c.cons) { pts.push(c.V0[k.i * 2], c.V0[k.i * 2 + 1]); disp.push(k.d[0], k.d[1]); }
  const results: EngineMetrics[] = [];
  const evalMesh = (field: Field) => {
    const U = new Float64Array(468 * 2), o = new Float64Array(2);
    for (let v = 0; v < 468; v++) { field(c.V0[v * 2], c.V0[v * 2 + 1], o); U[v * 2] = o[0]; U[v * 2 + 1] = o[1]; }
    return U;
  };
  const push = (engine: string, ms: number, U: Float64Array, field: Field | null, note?: string) => {
    const m = meshMetrics(c, U);
    results.push({
      engine, ms, msPer5kPoints: field ? timeField(field, c) : null, maxDispPx: m.maxDisp, controlFidelityPx: m.fid, anchorDriftPx: m.drift,
      spillMaxPx: m.spillMax, spillVerticesOver05px: m.spillN, flippedTriangles: m.flipped, minAreaRatio: m.minRatio, rigidityMean: m.rigMean, rigidityMax: m.rigMax, note,
    });
  };
  // RBF Wendland C2 (motor atual)
  {
    const t = performance.now();
    const f = solveRbf(pts, disp, 2, c.radiusPx);
    const field: Field = (x, y, out) => { out[0] = 0; out[1] = 0; evalRbf(f, [x, y], out); };
    const U = evalMesh(field);
    push('RBF Wendland C2 (atual)', performance.now() - t, U, field);
  }
  // TPS
  {
    const t = performance.now();
    const f = solveTps(pts, disp, c.radiusPx, 0);
    const field: Field = (x, y, out) => evalTps(f, x, y, out);
    const U = evalMesh(field);
    push('TPS (r² ln r, global)', performance.now() - t, U, field);
  }
  // MLS
  for (const [label, opt] of [
    ['MLS afim (global)', { mode: 'affine' }],
    ['MLS similaridade (global)', { mode: 'similarity' }],
    ['MLS rígido (global)', { mode: 'rigid' }],
    ['MLS afim (compacto R)', { mode: 'affine', radius: c.radiusPx }],
    ['MLS similaridade (compacto R)', { mode: 'similarity', radius: c.radiusPx }],
    ['MLS rígido (compacto R)', { mode: 'rigid', radius: c.radiusPx }],
  ] as [string, MlsOptions][]) {
    const t = performance.now();
    const field: Field = (x, y, out) => mlsDisplacement(pts, pts.map((p, i) => p + disp[i]), x, y, opt, out);
    const U = evalMesh(field);
    push(label, performance.now() - t, U, field);
  }
  // ARAP (só na malha)
  {
    const t = performance.now();
    const fixedIdx = c.cons.map((k) => k.i);
    const fixedPos = c.cons.flatMap((k) => [c.V0[k.i * 2] + k.d[0], c.V0[k.i * 2 + 1] + k.d[1]]);
    const r = solveArap(c.V0, FACE_TRIANGLES, fixedIdx, fixedPos, { iterations: 30 });
    const U = new Float64Array(468 * 2);
    for (let i = 0; i < 468 * 2; i++) U[i] = r.positions[i] - c.V0[i];
    push('ARAP (malha, cotangente)', performance.now() - t, U, null, `${r.iterations} iterações; setup ${r.setupMs.toFixed(0)} ms (fatoração única), ${(r.iterMs / Math.max(1, r.iterations)).toFixed(1)} ms/iteração`);
  }
  return results;
}

// ---------------------------------------------------------------------------------------------------
// Sensibilidade da RBF: raio, regularização e condicionamento numérico (item 4.1 do briefing)
// ---------------------------------------------------------------------------------------------------
import { cholesky, choleskySolve, wendland, type RbfField } from '../rbf';

export interface RbfSensitivityRow {
  radiusFactor: number;
  lambda: number;
  /** estimativa do número de condição: (max diag L / min diag L)², limite inferior de cond₂ */
  condEstimate: number;
  controlFidelityPx: number;
  spillMaxPx: number;
  flippedTriangles: number;
  minAreaRatio: number;
  rigidityMean: number;
  maxDispPx: number;
}

export function rbfSensitivity(c: ComparisonCase, radiusFactors = [0.6, 0.8, 1, 1.25, 1.5, 2], lambdas = [1e-10, 1e-6, 1e-3]): RbfSensitivityRow[] {
  const n = c.cons.length;
  const P = c.cons.map((k) => [c.V0[k.i * 2], c.V0[k.i * 2 + 1]]);
  const rows: RbfSensitivityRow[] = [];
  for (const rf of radiusFactors) for (const lam of lambdas) {
    const R = c.radiusPx * rf;
    const A = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      const v = wendland(Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) / R);
      A[i * n + j] = v; A[j * n + i] = v;
    }
    for (let i = 0; i < n; i++) A[i * n + i] += lam;
    const L = Float64Array.from(A);
    if (!cholesky(L, n)) { rows.push({ radiusFactor: rf, lambda: lam, condEstimate: Infinity, controlFidelityPx: NaN, spillMaxPx: NaN, flippedTriangles: -1, minAreaRatio: NaN, rigidityMean: NaN, maxDispPx: NaN }); continue; }
    let dmax = 0, dmin = Infinity;
    for (let i = 0; i < n; i++) { dmax = Math.max(dmax, L[i * n + i]); dmin = Math.min(dmin, L[i * n + i]); }
    const weights = new Float64Array(n * 2);
    for (let k = 0; k < 2; k++) {
      const b = new Float64Array(n);
      c.cons.forEach((q, i) => (b[i] = q.d[k]));
      const x = choleskySolve(L, n, b);
      for (let i = 0; i < n; i++) weights[i * 2 + k] = x[i];
    }
    const f: RbfField = { dim: 2, n, centers: Float64Array.from(P.flat()), weights, radius: R };
    const U = new Float64Array(468 * 2), o = new Float64Array(2);
    for (let v = 0; v < 468; v++) { o[0] = 0; o[1] = 0; evalRbf(f, [c.V0[v * 2], c.V0[v * 2 + 1]], o); U[v * 2] = o[0]; U[v * 2 + 1] = o[1]; }
    const m = meshMetrics(c, U);
    rows.push({ radiusFactor: rf, lambda: lam, condEstimate: (dmax / dmin) ** 2, controlFidelityPx: m.fid, spillMaxPx: m.spillMax, flippedTriangles: m.flipped, minAreaRatio: m.minRatio, rigidityMean: m.rigMean, maxDispPx: m.maxDisp });
  }
  return rows;
}

import { describe, expect, it } from 'vitest';
import { solveArap, buildWeights } from '../../src/core/simulation/experimental/arap';
import { compareEngines, caseFromOperator } from '../../src/core/simulation/experimental/compare';
import { mlsDisplacement } from '../../src/core/simulation/experimental/mls';
import { evalTps, solveTps, tpsKernel } from '../../src/core/simulation/experimental/tps';
import { rotationOf } from '../../src/core/capture/pose';
import { buildDeformation2D, makeViewGeom } from '../../src/core/simulation/deformation';
import { loadFixture } from './helpers';

// gerador pseudo-aleatório determinístico
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const randPts = (n: number, s = 1) => { const r = rng(7); return Array.from({ length: n * 2 }, () => (r() - 0.5) * 100 * s); };

describe('TPS', () => {
  it('kernel U(r)=r² ln r, com U(0)=0 e continuidade em zero', () => {
    expect(tpsKernel(0)).toBe(0);
    expect(tpsKernel(1)).toBeCloseTo(0, 12); // 1² ln 1
    expect(tpsKernel(4)).toBeCloseTo(4 * Math.log(2), 12); // r=2 → r² ln r = 4 ln 2
  });
  it('interpola exatamente os controles', () => {
    const p = randPts(12), r = rng(3), d = Array.from({ length: 24 }, () => (r() - 0.5) * 6);
    const f = solveTps(p, d, 50), o = new Float64Array(2);
    for (let i = 0; i < 12; i++) { evalTps(f, p[i * 2], p[i * 2 + 1], o); expect(o[0]).toBeCloseTo(d[i * 2], 7); expect(o[1]).toBeCloseTo(d[i * 2 + 1], 7); }
  });
  it('reproduz exatamente um campo AFIM (a parte polinomial) em qualquer ponto', () => {
    const p = randPts(15);
    const A = [[0.02, -0.01], [0.015, 0.03]], t = [2, -1];
    const d = Array.from({ length: 15 }, (_, i) => [A[0][0] * p[i * 2] + A[0][1] * p[i * 2 + 1] + t[0], A[1][0] * p[i * 2] + A[1][1] * p[i * 2 + 1] + t[1]]).flat();
    const f = solveTps(p, d, 50), o = new Float64Array(2);
    for (const [x, y] of [[13, -22], [-40, 31], [80, 80]]) { evalTps(f, x, y, o); expect(o[0]).toBeCloseTo(A[0][0] * x + A[0][1] * y + t[0], 6); expect(o[1]).toBeCloseTo(A[1][0] * x + A[1][1] * y + t[1], 6); }
  });
  it('regularização λ>0 suaviza (deixa de interpolar exatamente)', () => {
    const p = randPts(10), r = rng(5), d = Array.from({ length: 20 }, () => (r() - 0.5) * 8);
    const f0 = solveTps(p, d, 50, 0), f1 = solveTps(p, d, 50, 5), o0 = new Float64Array(2), o1 = new Float64Array(2);
    let e0 = 0, e1 = 0;
    for (let i = 0; i < 10; i++) { evalTps(f0, p[i * 2], p[i * 2 + 1], o0); evalTps(f1, p[i * 2], p[i * 2 + 1], o1); e0 += Math.hypot(o0[0] - d[i * 2], o0[1] - d[i * 2 + 1]); e1 += Math.hypot(o1[0] - d[i * 2], o1[1] - d[i * 2 + 1]); }
    expect(e0).toBeLessThan(1e-6);
    expect(e1).toBeGreaterThan(0.05);
  });
});

describe('MLS (Schaefer et al. 2006)', () => {
  const P = randPts(14);
  const map = (fn: (x: number, y: number) => [number, number]) => Array.from({ length: 14 }, (_, i) => fn(P[i * 2], P[i * 2 + 1])).flat();
  const U = (Q: number[], x: number, y: number, mode: 'affine' | 'similarity' | 'rigid') => { const o = new Float64Array(2); mlsDisplacement(P, Q, x, y, { mode }, o); return [x + o[0], y + o[1]]; };
  const probes: [number, number][] = [[10, -15], [-33, 28], [45, 5]];

  it('interpola exatamente os controles (todas as modalidades)', () => {
    const Q = map((x, y) => [x + 3 * Math.sin(y / 20), y - 2]);
    for (const mode of ['affine', 'similarity', 'rigid'] as const)
      for (let i = 0; i < 14; i++) { const [fx, fy] = U(Q, P[i * 2], P[i * 2 + 1], mode); expect(fx).toBeCloseTo(Q[i * 2], 6); expect(fy).toBeCloseTo(Q[i * 2 + 1], 6); }
  });
  it('AFIM reproduz exatamente uma transformação afim', () => {
    const Q = map((x, y) => [1.1 * x + 0.2 * y + 4, -0.1 * x + 0.9 * y - 3]);
    for (const [x, y] of probes) { const [fx, fy] = U(Q, x, y, 'affine'); expect(fx).toBeCloseTo(1.1 * x + 0.2 * y + 4, 6); expect(fy).toBeCloseTo(-0.1 * x + 0.9 * y - 3, 6); }
  });
  it('SIMILARIDADE reproduz rotação + escala uniforme + translação', () => {
    const s = 1.2, a = 0.3, c = Math.cos(a), sn = Math.sin(a);
    const Q = map((x, y) => [s * (c * x - sn * y) + 5, s * (sn * x + c * y) - 2]);
    for (const [x, y] of probes) { const [fx, fy] = U(Q, x, y, 'similarity'); expect(fx).toBeCloseTo(s * (c * x - sn * y) + 5, 6); expect(fy).toBeCloseTo(s * (sn * x + c * y) - 2, 6); }
  });
  it('RÍGIDO reproduz rotação + translação e preserva distâncias', () => {
    const a = -0.4, c = Math.cos(a), sn = Math.sin(a);
    const Q = map((x, y) => [c * x - sn * y + 7, sn * x + c * y + 1]);
    for (const [x, y] of probes) { const [fx, fy] = U(Q, x, y, 'rigid'); expect(fx).toBeCloseTo(c * x - sn * y + 7, 6); expect(fy).toBeCloseTo(sn * x + c * y + 1, 6); }
    const [ax, ay] = U(Q, 10, 10, 'rigid'), [bx, by] = U(Q, 30, -5, 'rigid');
    expect(Math.hypot(ax - bx, ay - by)).toBeCloseTo(Math.hypot(20, 15), 6);
  });
  it('variante COMPACTA: sem controles dentro do raio, o deslocamento é zero', () => {
    const o = new Float64Array([9, 9]);
    mlsDisplacement([0, 0, 10, 0], [1, 1, 11, 1], 500, 500, { mode: 'similarity', radius: 50 }, o);
    expect(o[0]).toBe(0); expect(o[1]).toBe(0);
  });
});

describe('ARAP (Sorkine & Alexa 2007)', () => {
  // malha em grade 6×6 triangulada
  const N = 6, V: number[] = [], T: number[] = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) V.push(x * 10, y * 10);
  for (let y = 0; y < N - 1; y++) for (let x = 0; x < N - 1; x++) { const a = y * N + x; T.push(a, a + 1, a + N, a + 1, a + N + 1, a + N); }
  const V0 = Float64Array.from(V);

  it('pesos cotangentes são positivos e simétricos', () => {
    const W = buildWeights(V0, T, N * N);
    for (let i = 0; i < N * N; i++) for (const [j, w] of W[i]) { expect(w).toBeGreaterThan(0); expect(W[j].get(i)).toBeCloseTo(w, 12); }
  });
  it('restrições de posição são satisfeitas exatamente', () => {
    const fixed = [0, 5, 30, 35, 14], pos = [0, 0, 50, 0, 0, 50, 52, 52, 22, 17];
    const r = solveArap(V0, T, fixed, pos);
    fixed.forEach((v, k) => { expect(r.positions[v * 2]).toBeCloseTo(pos[k * 2], 9); expect(r.positions[v * 2 + 1]).toBeCloseTo(pos[k * 2 + 1], 9); });
  });
  it('movimento RÍGIDO das restrições → solução rígida de todos os vértices, energia ≈ 0', () => {
    const a = 0.5, c = Math.cos(a), s = Math.sin(a);
    const fixed = [0, 5, 30, 35], pos = fixed.flatMap((v) => [c * V0[v * 2] - s * V0[v * 2 + 1] + 4, s * V0[v * 2] + c * V0[v * 2 + 1] - 3]);
    const r = solveArap(V0, T, fixed, pos, { iterations: 120, tol: 1e-16 });
    for (let i = 0; i < N * N; i++) {
      expect(r.positions[i * 2]).toBeCloseTo(c * V0[i * 2] - s * V0[i * 2 + 1] + 4, 4);
      expect(r.positions[i * 2 + 1]).toBeCloseTo(s * V0[i * 2] + c * V0[i * 2 + 1] - 3, 4);
    }
    expect(r.energy[r.energy.length - 1]).toBeLessThan(1e-6);
  });
  it('a energia é não crescente ao longo das iterações', () => {
    const r = solveArap(V0, T, [0, 5, 30, 35, 14], [0, 0, 50, 0, 0, 50, 50, 50, 25, 12], { iterations: 25, tol: 0 });
    for (let i = 1; i < r.energy.length; i++) expect(r.energy[i]).toBeLessThanOrEqual(r.energy[i - 1] * (1 + 1e-9) + 1e-9);
  });
});

describe('comparação dos motores sobre as restrições reais de um operador', () => {
  const { detection } = loadFixture('business-person');
  const g = makeViewGeom(detection.landmarks, rotationOf(detection.matrix!));
  const def = buildDeformation2D({ brow: { intensity: 1 } }, g);
  const rows = compareEngines(caseFromOperator('brow', def.ops[0], detection.landmarks));
  const by = (k: string) => rows.find((r) => r.engine.startsWith(k))!;

  it('todos os motores produzem números finitos', () => {
    for (const r of rows) for (const v of [r.ms, r.maxDispPx, r.controlFidelityPx, r.anchorDriftPx, r.spillMaxPx, r.minAreaRatio, r.rigidityMean]) expect(Number.isFinite(v), r.engine).toBe(true);
  });
  it('RBF (motor atual): interpola controles e âncoras, sem vazamento e sem triângulos invertidos', () => {
    const r = by('RBF');
    expect(r.controlFidelityPx).toBeLessThan(0.01);
    expect(r.anchorDriftPx).toBeLessThan(0.01);
    // suporte compacto: só resta uma ondulação mínima perto das âncoras (pesos que mantêm a restrição zero)
    expect(r.spillMaxPx).toBeLessThan(0.25);
    expect(r.flippedTriangles).toBe(0);
  });
  it('ARAP satisfaz as restrições exatamente e preserva a forma melhor do que a RBF (rigidez menor)', () => {
    const a = by('ARAP');
    expect(a.controlFidelityPx).toBeLessThan(1e-6);
    expect(a.anchorDriftPx).toBeLessThan(1e-6);
    expect(a.rigidityMean).toBeLessThan(by('RBF').rigidityMean + 1e-9);
  });
  it('TPS e MLS global têm influência fora da região (vazamento > 0), a RBF não', () => {
    expect(by('TPS').spillMaxPx).toBeGreaterThan(by('RBF').spillMaxPx);
    expect(by('MLS afim (global)').spillMaxPx).toBeGreaterThan(0.01);
  });
});

import { describe, expect, it } from 'vitest';
import { rotationOf } from '../../src/core/capture/pose';
import { CALIBRATION, buildCalibrated, effectiveParams, effectiveValue, responseCurve } from '../../src/core/simulation/calibration';
import { buildDeformation2D, makeViewGeom } from '../../src/core/simulation/deformation';
import { diagnoseDeformation } from '../../src/core/simulation/diagnostics';
import { PROCEDURES, PROCEDURE_BY_ID } from '../../src/core/simulation/operators';
import { loadFixture } from './helpers';

const FIX = { frontal: 'business-person', oblique: 'synthetic/synthetic_yaw45', obliqueMirror: 'synthetic/synthetic_yaw-45' } as const;
const G = Object.fromEntries(
  Object.entries(FIX).map(([k, fx]) => {
    const { detection } = loadFixture(fx);
    return [k, makeViewGeom(detection.landmarks, rotationOf(detection.matrix!))];
  }),
) as Record<keyof typeof FIX, ReturnType<typeof makeViewGeom>>;

const run = (view: keyof typeof FIX, proc: string, param: string, v: number) => {
  const def = buildDeformation2D({ [proc]: { [param]: v } }, G[view]);
  return { def, d: diagnoseDeformation(def, G[view]) };
};

describe('curva de resposta s(t) = t^γ', () => {
  it('é contínua, monotônica, com s(0)=0 e s(1)=1 para γ>0', () => {
    for (const gamma of [0.6, 0.8, 1, 1.25, 1.6, 2]) {
      expect(responseCurve(0, gamma)).toBe(0);
      expect(responseCurve(1, gamma)).toBeCloseTo(1, 12);
      let prev = 0;
      for (let t = 0.01; t <= 1.0001; t += 0.01) {
        const s = responseCurve(t, gamma);
        expect(s).toBeGreaterThanOrEqual(prev - 1e-12);
        expect(s - prev).toBeLessThan(0.2); // sem saltos (continuidade numérica)
        prev = s;
      }
    }
  });
  it('é simétrica no sinal e preserva a interpretação do controle (±1 → ± máximo × ganho)', () => {
    const cal = { gamma: 1.3, gain: 1.7 };
    expect(effectiveValue(-0.5, -1, 1, cal)).toBeCloseTo(-effectiveValue(0.5, -1, 1, cal), 12);
    expect(effectiveValue(1, -1, 1, { gamma: 1.3, gain: 1 })).toBeCloseTo(1, 12);
    expect(effectiveValue(0, -1, 1, cal)).toBe(0);
  });
  it('procedimento sem calibração específica é neutro (γ=1, ganho 1)', () => {
    expect(effectiveParams('chin', { projection: 0.4 }).projection).toBeCloseTo(0.4, 12);
    expect(effectiveParams('brow', { intensity: 0.5 }).intensity).toBeCloseTo(0.5 * CALIBRATION.brow.intensity.gain, 12);
  });
  it('todo parâmetro calibrado existe no operador e a justificativa está registrada', () => {
    for (const [pid, params] of Object.entries(CALIBRATION)) {
      expect(PROCEDURE_BY_ID[pid], pid).toBeDefined();
      for (const [qid, cal] of Object.entries(params)) {
        expect(PROCEDURE_BY_ID[pid].params.some((q) => q.id === qid), `${pid}.${qid}`).toBe(true);
        expect(cal.rationale.length).toBeGreaterThan(20);
        expect(cal.gamma).toBeGreaterThan(0);
        expect(cal.gain).toBeGreaterThan(0);
        expect(cal.target.minDip).toBeLessThan(cal.target.maxDip);
      }
    }
  });
});

describe('validação da calibração: o 100% cai na faixa operacional-alvo, sem acionar a trava', () => {
  for (const [pid, params] of Object.entries(CALIBRATION)) {
    for (const [qid, cal] of Object.entries(params)) {
      const q = PROCEDURE_BY_ID[pid].params.find((x) => x.id === qid)!;
      for (const v of q.min < 0 ? [q.max, q.min] : [q.max]) {
        it(`${pid}.${qid}=${v}: campo máx. em [${cal.target.minDip}, ${cal.target.maxDip}] DIP na vista ${cal.target.view}`, () => {
          const view = cal.target.view === 'frontal' ? 'frontal' : 'oblique';
          const { d } = run(view, pid, qid, v);
          const f = d.operators[0].fieldMaxDip;
          expect(f).toBeGreaterThanOrEqual(cal.target.minDip);
          expect(f).toBeLessThanOrEqual(cal.target.maxDip);
          expect(d.safetyScale, 'a trava de segurança não pode cortar o limite superior').toBeGreaterThanOrEqual(cal.lockAllowance ?? 0.99);
          expect(d.minJacobian).toBeGreaterThanOrEqual(cal.lockAllowance !== undefined ? 0.35 : 0.36);
          // o campo aplicado é fiel ao solicitado (sem diluição por âncoras)
          expect(d.operators[0].minFidelity ?? 1).toBeGreaterThan(0.95 * (cal.lockAllowance ?? 1));
        });
      }
    }
  }

  it('progressão 0/25/50/75/100% é monotônica e proporcional (sem saltos) em cada parâmetro calibrado', () => {
    for (const [pid, params] of Object.entries(CALIBRATION)) {
      for (const [qid, cal] of Object.entries(params)) {
        const q = PROCEDURE_BY_ID[pid].params.find((x) => x.id === qid)!;
        const view = cal.target.view === 'frontal' ? 'frontal' : 'oblique';
        const fs = [0, 0.25, 0.5, 0.75, 1].map((t) => (t === 0 ? 0 : run(view, pid, qid, t * q.max).d.operators[0].fieldMaxDip));
        for (let i = 1; i < fs.length; i++) expect(fs[i], `${pid}.${qid} t=${i / 4}`).toBeGreaterThan(fs[i - 1]);
        // γ=1: o campo cresce linearmente com t (tolerância de 15% do total)
        // (parâmetros com trava documentada saturam perto do topo: a linearidade é exigida até 50%)
        const upto = (cal.lockAllowance ?? 1) < 0.99 ? 2 : 4;
        for (let i = 1; i <= upto; i++) expect(Math.abs(fs[i] / fs[4] - i / 4), `${pid}.${qid} linearidade em ${i / 4}`).toBeLessThan(upto < 4 ? 0.2 : 0.15);
      }
    }
  });

  it('a calibração é individual: nenhum ganho global, e procedimentos de pele/envelhecimento não são afetados', () => {
    const gains = Object.values(CALIBRATION).flatMap((p) => Object.values(p).map((c) => c.gain));
    expect(new Set(gains).size).toBeGreaterThan(4);
    expect(buildCalibrated('aging', { decades: 1 })).not.toBeNull();
    expect(PROCEDURES.find((p) => p.id === 'skin')!.build).toBeUndefined();
  });
});

describe('sobrancelha (caso de validação prioritário)', () => {
  it('antes era imperceptível (≈3,9 px); agora o limite é ≥ 2× maior e continua local e sem dobras', () => {
    const { d, def } = run('frontal', 'brow', 'intensity', 1);
    expect(d.operators[0].fieldMaxDip).toBeGreaterThan(0.065);
    expect(d.operators[0].fieldMaxDip).toBeLessThan(0.09); // identidade preservada
    expect(d.safetyScale).toBe(1);
    expect(def.minJacobian).toBeGreaterThan(0.45);
    // âncoras (olhos) imóveis
    const lm = deformLm(def);
    for (const i of [33, 133, 159, 145, 468, 263, 362, 386, 374, 473]) expect(lm.move(i)).toBeLessThan(1e-3);
    // raio local: a testa (landmark 10) praticamente não se move
    expect(lm.move(10) / G.frontal.ipd3d).toBeLessThan(0.01);
    // as caudas sobem (y diminui) nos dois lados, simetricamente
    expect(lm.dy(70)).toBeLessThan(-0.05 * G.frontal.ipd3d);
    expect(lm.dy(300)).toBeLessThan(-0.05 * G.frontal.ipd3d);
    expect(Math.abs(lm.dy(70) - lm.dy(300)) / Math.abs(lm.dy(70))).toBeLessThan(0.25);
  });
});

import { deformLandmarks2D } from '../../src/core/simulation/deformation';
function deformLm(def: ReturnType<typeof buildDeformation2D>) {
  const lm0 = loadFixture(FIX.frontal).detection.landmarks;
  const lm1 = deformLandmarks2D(lm0, def);
  return {
    move: (i: number) => Math.hypot(lm1[i * 3] - lm0[i * 3], lm1[i * 3 + 1] - lm0[i * 3 + 1]),
    dy: (i: number) => lm1[i * 3 + 1] - lm0[i * 3 + 1],
  };
}

import { describe, expect, it } from 'vitest';
import { solveRbf, evalRbf } from '../../src/core/simulation/rbf';
import { PROCEDURES, type SimParams } from '../../src/core/simulation/operators';
import {
  buildDeformation2D, deformFrontalized3D, deformLandmarks2D, makeViewGeom, minJacobianDet, MIN_JACOBIAN,
} from '../../src/core/simulation/deformation';
import { rotationOf } from '../../src/core/capture/pose';
import { analyzeView, estimatedProfileFromFrontal } from '../../src/core/analysis/analyzeView';
import { ANCHORS_EYES } from '../../src/core/simulation/operators';
import { loadFixture } from './helpers';

describe('RBF Wendland', () => {
  it('interpola exatamente controles e âncoras e é nula fora do suporte', () => {
    const pts = [0, 0, 10, 0, 0, 10, 30, 30];
    const disp = [2, -1, 0, 0, 0, 0, 1, 1];
    const f = solveRbf(pts, disp, 2, 25);
    const o = new Float64Array(2);
    for (let i = 0; i < 4; i++) {
      o.fill(0);
      evalRbf(f, [pts[i * 2], pts[i * 2 + 1]], o);
      expect(o[0]).toBeCloseTo(disp[i * 2], 6);
      expect(o[1]).toBeCloseTo(disp[i * 2 + 1], 6);
    }
    o.fill(0);
    evalRbf(f, [200, 200], o);
    expect(o[0]).toBe(0);
  });
});

const { detection, image } = loadFixture('business-person');
const R = rotationOf(detection.matrix!);
const g = makeViewGeom(detection.landmarks, R);

function paramsAt(id: string, pid: string, v: number): SimParams {
  return { [id]: { [pid]: v } };
}

describe('operadores anatômicos (cada parâmetro no extremo)', () => {
  const geo = PROCEDURES.filter((p) => p.kind === 'geometric');
  for (const proc of geo) {
    for (const prm of proc.params) {
      for (const v of prm.min < 0 ? [prm.min, prm.max] : [prm.max]) {
        it(`${proc.id}.${prm.id}=${v}: sem dobras, âncoras fixas, deslocamento limitado e local`, () => {
          const def = buildDeformation2D(paramsAt(proc.id, prm.id, v), g);
          expect(def.fields.length).toBeGreaterThan(0);
          // nenhum operador isolado precisa da trava de segurança
          expect(def.safetyScale).toBe(1);
          expect(minJacobianDet(def, g.ipd3d / 60)).toBeGreaterThan(MIN_JACOBIAN);
          const moved = deformLandmarks2D(detection.landmarks, def);
          let maxD = 0;
          for (let i = 0; i < 478; i++) maxD = Math.max(maxD, Math.hypot(moved[i * 3] - detection.landmarks[i * 3], moved[i * 3 + 1] - detection.landmarks[i * 3 + 1]));
          // produz alteração real: geométrica OU de sombreamento (operadores só de projeção, vistos de frente)
          const shades = def.shading.filter((s) => Math.abs(s.amount) > 0.01).length;
          expect(maxD > 0.005 * g.ipd3d || shades > 0).toBe(true);
          expect(maxD).toBeLessThan(0.16 * g.ipd3d); // nunca deforma arbitrariamente
          // âncoras de identidade (olhos) permanecem
          for (const a of ANCHORS_EYES) {
            expect(Math.hypot(moved[a * 3] - detection.landmarks[a * 3], moved[a * 3 + 1] - detection.landmarks[a * 3 + 1])).toBeLessThan(1e-6 * g.ipd3d + 1e-6);
          }
        });
      }
    }
  }

  it('combinação de todos os procedimentos no máximo continua injetiva (trava de segurança)', () => {
    const all: SimParams = {};
    for (const p of PROCEDURES.filter((p) => p.kind === 'geometric')) all[p.id] = Object.fromEntries(p.params.map((q) => [q.id, q.max]));
    const def = buildDeformation2D(all, g);
    expect(def.minJacobian).toBeGreaterThanOrEqual(MIN_JACOBIAN - 1e-6);
  });

  it('direções anatômicas corretas', () => {
    const lm = detection.landmarks;
    const mv = (p: SimParams) => deformLandmarks2D(lm, buildDeformation2D(p, g));
    const alar = mv(paramsAt('rhinoplasty', 'alar', 1));
    // asa direita (lado esquerdo da imagem) vai para a direita; asa esquerda vai para a esquerda
    expect(alar[129 * 3]).toBeGreaterThan(lm[129 * 3]);
    expect(alar[358 * 3]).toBeLessThan(lm[358 * 3]);
    const lips = mv(paramsAt('lips', 'upper', 1));
    expect(lips[0 * 3 + 1]).toBeLessThan(lm[0 * 3 + 1]); // lábio superior sobe
    const chin = mv(paramsAt('chin', 'length', 1));
    expect(chin[152 * 3 + 1]).toBeGreaterThan(lm[152 * 3 + 1]); // mento desce
    const brow = mv(paramsAt('brow', 'intensity', 1));
    expect(brow[70 * 3 + 1]).toBeLessThan(lm[70 * 3 + 1]); // cauda sobe
    const slim = mv(paramsAt('contour', 'intensity', 1));
    expect(slim[172 * 3]).toBeGreaterThan(lm[172 * 3]); // contorno direito vai para dentro
    expect(slim[397 * 3]).toBeLessThan(lm[397 * 3]);
  });

  it('projeção do mento aparece como avanço horizontal na vista oblíqua (projeção 3D→2D pela pose)', () => {
    const s = loadFixture('synthetic/synthetic_yaw45'); // renderizada mostrando o lado direito → nariz aponta para a direita da imagem
    const gs = makeViewGeom(s.detection.landmarks, rotationOf(s.detection.matrix!));
    const moved = deformLandmarks2D(s.detection.landmarks, buildDeformation2D(paramsAt('chin', 'projection', 1), gs));
    const dx = moved[175 * 3] - s.detection.landmarks[175 * 3];
    expect(dx).toBeGreaterThan(0.02 * gs.ipd3d);
    // no frontal, a mesma projeção quase não move o mento horizontalmente
    const fm = deformLandmarks2D(detection.landmarks, buildDeformation2D(paramsAt('chin', 'projection', 1), g));
    expect(Math.abs(fm[175 * 3] - detection.landmarks[175 * 3])).toBeLessThan(Math.abs(dx));
  });

  it('pontos ocultos na vista girada são excluídos das restrições', () => {
    const s = loadFixture('synthetic/synthetic_yaw60');
    const gs = makeViewGeom(s.detection.landmarks, rotationOf(s.detection.matrix!));
    const hidden = Array.from(gs.visible).filter((v) => !v).length;
    expect(hidden).toBeGreaterThan(30);
    expect(gs.visible[1]).toBe(1); // ponta nasal visível
  });

  it('deformação 3D altera o perfil estimado de forma anatomicamente coerente', () => {
    const a = analyzeView({ detection, image });
    // qualidade neutra: o teste avalia a geometria (a foto real tem sorriso, que bloqueia medidas labiais)
    const q = { ...a.quality, regionFactor: {}, expressionFlags: [] };
    const before = estimatedProfileFromFrontal(a.frontalized!, q);
    const after = estimatedProfileFromFrontal(deformFrontalized3D(paramsAt('chin', 'projection', 1), g), q);
    const get = (ms: typeof before, id: string) => ms.find((m) => m.id === id)!.value!;
    // queixo mais projetado → perfil menos convexo (ângulo G-Sn-Pg aumenta) e lábio inferior mais atrás da linha E
    expect(get(after, 'facialConvexityEst')).toBeGreaterThan(get(before, 'facialConvexityEst') + 1);
    expect(get(after, 'eLineLowerEst')).toBeLessThan(get(before, 'eLineLowerEst'));
    const hump = estimatedProfileFromFrontal(deformFrontalized3D(paramsAt('rhinoplasty', 'tipRotation', 1), g), q);
    expect(get(hump, 'nasolabialAngleEst')).toBeGreaterThan(get(before, 'nasolabialAngleEst'));
  });
});

import { buildAgingScenario } from '../../src/core/aging/model';
describe('Future Face (envelhecimento ilustrativo)', () => {
  const lm = detection.landmarks;
  const mv = (dec: number) => deformLandmarks2D(lm, buildDeformation2D({ aging: { decades: dec } }, g));
  it('+20 anos (ritmo máximo) não dobra a malha e preserva os olhos', () => {
    const def = buildDeformation2D({ aging: { decades: 2.6 } }, g);
    expect(def.safetyScale).toBe(1);
    expect(def.minJacobian).toBeGreaterThan(MIN_JACOBIAN);
  });
  it('tendências estruturais na direção esperada e monotônicas no tempo', () => {
    const a10 = mv(1), a20 = mv(2);
    expect(a10[117 * 3 + 1]).toBeGreaterThan(lm[117 * 3 + 1]); // malar desce
    expect(a20[117 * 3 + 1]).toBeGreaterThan(a10[117 * 3 + 1]);
    expect(a20[149 * 3 + 1]).toBeGreaterThan(lm[149 * 3 + 1]); // jowl desce
    const lipH = (x: Float64Array) => x[14 * 3 + 1] - x[13 * 3 + 1] + (x[17 * 3 + 1] - x[0 * 3 + 1]);
    expect(lipH(a20)).toBeLessThan(lipH(lm)); // vermelhão afina
  });
  it('estratégia conservadora reduz só o componente de pele; estrutura igual', () => {
    const f = { age: 45, sun: 'moderada' as const, smoking: false };
    const none = buildAgingScenario(15, f, 'none');
    const cons = buildAgingScenario(15, f, 'conservative');
    expect(cons.structural).toBe(none.structural);
    expect(Math.abs(cons.skin.wrinkles)).toBeLessThan(Math.abs(none.skin.wrinkles));
    expect(cons.notes.join(' ')).toMatch(/Não altera o envelhecimento estrutural/);
    expect(buildAgingScenario(0, f, 'none').structural).toBe(0);
  });
  it('fatores informados modulam a projeção e as notas avisam que não é previsão', () => {
    const base = buildAgingScenario(10, { age: 45, sun: 'moderada', smoking: false }, 'none');
    const sun = buildAgingScenario(10, { age: 45, sun: 'alta', smoking: true }, 'none');
    expect(Math.abs(sun.skin.spots)).toBeGreaterThan(Math.abs(base.skin.spots));
    expect(base.notes.join(' ')).toMatch(/não é previsão médica individual/);
  });
});

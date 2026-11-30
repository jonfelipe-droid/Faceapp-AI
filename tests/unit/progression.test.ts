/**
 * Verificação por pixels E geometria da progressão 0/25/50/75/100% de cada parâmetro geométrico, nas três
 * vistas (frontal, +45°, −45°), com o renderizador de referência em CPU (mesma matemática do WebGL).
 * "100%" = limite superior da faixa operacional de simulação — não milímetros, não previsão clínica.
 */
import { describe, expect, it } from 'vitest';
import { rotationOf } from '../../src/core/capture/pose';
import { CALIBRATION } from '../../src/core/simulation/calibration';
import { renderReference } from '../../src/core/simulation/cpuWarp';
import { buildDeformation2D, deformLandmarks2D, displaceAt, makeViewGeom, minJacobianDet } from '../../src/core/simulation/deformation';
import { diagnoseDeformation, pixelDiff } from '../../src/core/simulation/diagnostics';
import { PROCEDURES, PROCEDURE_BY_ID } from '../../src/core/simulation/operators';
import { loadFixture } from './helpers';

const VIEWS = { frontal: 'business-person', 'oblíqua +45°': 'synthetic/synthetic_yaw45', 'oblíqua −45°': 'synthetic/synthetic_yaw-45' } as const;
const LEVELS = [0, 0.25, 0.5, 0.75, 1];
const GEO = PROCEDURES.filter((p) => p.kind === 'geometric' && p.category !== 'aging');

for (const [vname, fx] of Object.entries(VIEWS)) {
  const { detection, image } = loadFixture(fx);
  const lm = detection.landmarks;
  const g = makeViewGeom(lm, rotationOf(detection.matrix!));

  describe(`progressão 0/25/50/75/100% — ${vname}`, () => {
    for (const p of GEO) {
      for (const q of p.params) {
        for (const sign of q.min < 0 ? [1, -1] : [1]) {
          const peak = sign > 0 ? q.max : q.min;
          it(`${p.id}.${q.id} ${sign > 0 ? '+' : '−'}: 0% = original; pixels e geometria crescem sem saltos`, () => {
            const rows = LEVELS.map((t) => {
              const def = buildDeformation2D({ [p.id]: { [q.id]: peak * t } }, g);
              const moved = deformLandmarks2D(lm, def);
              let lmMax = 0;
              for (let i = 0; i < 468; i++) lmMax = Math.max(lmMax, Math.hypot(moved[i * 3] - lm[i * 3], moved[i * 3 + 1] - lm[i * 3 + 1]));
              const img = renderReference(image, def, lm, g.ipd3d).image;
              const d = pixelDiff(image.data, img.data, image.width, image.height, 3);
              return { t, def, lmMax, changed: d.changedFraction, maxDelta: d.maxDelta, field: t === 0 ? 0 : diagnoseDeformation(def, g).operators[0]?.fieldMaxPx ?? 0 };
            });
            // 0%: exatamente o original (nenhum pixel, nenhum landmark)
            expect(rows[0].changed).toBe(0);
            expect(rows[0].lmMax).toBe(0);
            // geometria: deslocamento do campo cresce a cada passo (sem saltos nem retrocesso)
            // (se a trava de segurança atua, o efeito SATURA — limitação documentada —, mas nunca retrocede além de 1%)
            for (let i = 1; i < rows.length; i++) {
              if (rows[i].def.safetyScale < 1) expect(rows[i].field, `campo em ${LEVELS[i] * 100}% (trava ${rows[i].def.safetyScale.toFixed(2)})`).toBeGreaterThanOrEqual(rows[i - 1].field * 0.99);
              else expect(rows[i].field, `campo em ${LEVELS[i] * 100}%`).toBeGreaterThan(rows[i - 1].field);
            }
            // pixels: a fração alterada nunca diminui com a intensidade; no limite há efeito visível
            for (let i = 1; i < rows.length; i++) expect(rows[i].changed, `pixels em ${LEVELS[i] * 100}%`).toBeGreaterThanOrEqual(rows[i - 1].changed - 1e-6);
            expect(rows[4].changed).toBeGreaterThan(0);
            // sem salto: nenhum passo de 25% ultrapassa 60% do efeito total em deslocamento do campo
            for (let i = 1; i < rows.length; i++) expect((rows[i].field - rows[i - 1].field) / rows[4].field, `passo ${i}`).toBeLessThan(0.6);
            // segurança: o campo nunca dobra a malha
            expect(rows[4].def.minJacobian).toBeGreaterThanOrEqual(0.35);
          });
        }
      }
    }
  });
}

describe('reprodutibilidade e combinações', () => {
  const { detection, image } = loadFixture('business-person');
  const lm = detection.landmarks;
  const g = makeViewGeom(lm, rotationOf(detection.matrix!));
  it('mesmos parâmetros → imagem idêntica, bit a bit', () => {
    const P = { chin: { projection: 0.6 }, brow: { intensity: 0.7 }, malar: { intensity: 0.5 } };
    const a = renderReference(image, buildDeformation2D(P, g), lm, g.ipd3d).image;
    const b = renderReference(image, buildDeformation2D(P, g), lm, g.ipd3d).image;
    expect(Buffer.compare(Buffer.from(a.data), Buffer.from(b.data))).toBe(0);
  });
  it('a ordem dos procedimentos não altera o resultado', () => {
    const A = { chin: { projection: 0.6 }, brow: { intensity: 0.7 } };
    const B = { brow: { intensity: 0.7 }, chin: { projection: 0.6 } };
    const a = renderReference(image, buildDeformation2D(A, g), lm, g.ipd3d).image;
    const b = renderReference(image, buildDeformation2D(B, g), lm, g.ipd3d).image;
    const d = pixelDiff(a.data, b.data, image.width, image.height, 1);
    expect(d.changedPixels).toBe(0);
  });
  it('todos os procedimentos no máximo: campo finito, sem dobra, e a combinação não excede a soma dos deslocamentos individuais', () => {
    const all: Record<string, Record<string, number>> = {};
    for (const p of GEO) all[p.id] = Object.fromEntries(p.params.map((q) => [q.id, q.max]));
    const def = buildDeformation2D(all, g);
    expect(def.minJacobian).toBeGreaterThanOrEqual(0.35);
    const moved = deformLandmarks2D(lm, def);
    let sumIndividual = 0, combined = 0;
    for (let i = 0; i < 468; i++) {
      expect(Number.isFinite(moved[i * 3]) && Number.isFinite(moved[i * 3 + 1])).toBe(true);
      combined = Math.max(combined, Math.hypot(moved[i * 3] - lm[i * 3], moved[i * 3 + 1] - lm[i * 3 + 1]));
    }
    for (const p of GEO) {
      const m = deformLandmarks2D(lm, buildDeformation2D({ [p.id]: all[p.id] }, g));
      let mx = 0;
      for (let i = 0; i < 468; i++) mx = Math.max(mx, Math.hypot(m[i * 3] - lm[i * 3], m[i * 3 + 1] - lm[i * 3 + 1]));
      sumIndividual += mx;
    }
    expect(combined).toBeLessThanOrEqual(sumIndividual + 1e-6);
  });
});

describe('visibilidade na vista-alvo da calibração (pixels, limiar 6/255)', () => {
  // frações mínimas de pixels alterados no 100%, medidas em 21 casos (docs/missao-02/dados/visibilidade-por-vista.json);
  // o piso é ~40% do menor valor observado: detecta regressão sem fixar um número frágil
  const FLOOR = { frontal: 0.0004, oblique: 0.0002 };
  const cache: Record<string, ReturnType<typeof loadFixture> & { g: ReturnType<typeof makeViewGeom> }> = {};
  const fx = (name: string) => {
    if (!cache[name]) {
      const f = loadFixture(name);
      cache[name] = { ...f, g: makeViewGeom(f.detection.landmarks, rotationOf(f.detection.matrix!)) };
    }
    return cache[name];
  };
  const changed = (name: string, proc: string, param: string, v: number) => {
    const { detection, image, g } = fx(name);
    const img = renderReference(image, buildDeformation2D({ [proc]: { [param]: v } }, g), detection.landmarks, g.ipd3d).image;
    return pixelDiff(image.data, img.data, image.width, image.height, 6).changedFraction;
  };
  for (const [pid, params] of Object.entries(CALIBRATION)) {
    for (const [qid, cal] of Object.entries(params)) {
      const q = PROCEDURE_BY_ID[pid].params.find((x) => x.id === qid)!;
      for (const v of q.min < 0 ? [q.max, q.min] : [q.max]) {
        it(`${pid}.${qid}=${v}: perceptível na vista ${cal.target.view} (alvo da calibração)`, () => {
          const f = cal.target.view === 'frontal'
            ? changed('business-person', pid, qid, v)
            : Math.max(changed('synthetic/synthetic_yaw45', pid, qid, v), changed('synthetic/synthetic_yaw-45', pid, qid, v));
          expect(f).toBeGreaterThan(FLOOR[cal.target.view]);
        });
      }
    }
  }
  it('operadores de projeção pura (raiz/ponta/dorso) são quase invisíveis de frente — por desenho, aparecem de lado', () => {
    for (const [p, q] of [['rhinomodel', 'radix'], ['rhinomodel', 'dorsum']] as const) {
      expect(changed('business-person', p, q, 1)).toBeLessThan(0.0005);
      expect(Math.max(changed('synthetic/synthetic_yaw45', p, q, 1), changed('synthetic/synthetic_yaw-45', p, q, 1))).toBeGreaterThan(0.0005);
    }
  });
});

describe('desempenho do motor (Fase F): verificação de injetividade em grade única', () => {
  const { detection } = loadFixture('business-person');
  const lm = detection.landmarks;
  const g = makeViewGeom(lm, rotationOf(detection.matrix!));
  const all: Record<string, Record<string, number>> = {};
  for (const p of GEO) all[p.id] = Object.fromEntries(p.params.map((q) => [q.id, q.max * 0.8]));

  it('o menor jacobiano calculado pela grade reutilizada é igual a um cálculo independente por diferenças finitas (±0,02)', () => {
    const def = buildDeformation2D({ chin: { projection: 1 }, jaw: { intensity: 1 }, brow: { intensity: 1 } }, g);
    const step = g.ipd3d / 40;
    const fast = minJacobianDet(def, step, 1);
    // referência independente: det(I + ∇u) por diferenças centrais do próprio campo (sem usar a derivada analítica)
    const [x0, y0, x1, y1] = def.bbox!;
    const u = (x: number, y: number) => { const o = new Float64Array(2); displaceAt({ ...def, safetyScale: 1 }, x, y, o); return o; };
    const h = 0.25;
    let min = Infinity;
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
      const a = u(x + h, y), b = u(x - h, y), c = u(x, y + h), d = u(x, y - h);
      const J00 = (a[0] - b[0]) / (2 * h), J01 = (c[0] - d[0]) / (2 * h), J10 = (a[1] - b[1]) / (2 * h), J11 = (c[1] - d[1]) / (2 * h);
      min = Math.min(min, (1 + J00) * (1 + J11) - J01 * J10);
    }
    expect(Math.abs(fast - min)).toBeLessThan(0.02);
  });

  it('a trava é aplicada com o mesmo resultado em chamadas repetidas e o custo de reconstruir TODOS os operadores fica dentro do orçamento', () => {
    const a = buildDeformation2D(all, g);
    const b = buildDeformation2D(all, g);
    expect(a.safetyScale).toBe(b.safetyScale);
    expect(a.minJacobian).toBe(b.minJacobian);
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) buildDeformation2D(all, g);
    const ms = (performance.now() - t0) / 5;
    // medido: ≈ 32 ms (antes da otimização: ≈ 330 ms com Math.hypot e grade recalculada a cada passo da busca)
    expect(ms, `buildDeformation2D(todos) levou ${ms.toFixed(0)} ms`).toBeLessThan(200);
  });
});

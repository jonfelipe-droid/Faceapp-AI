import { describe, expect, it } from 'vitest';
import { analyzeView } from '../../src/core/analysis/analyzeView';
import { runHarmony, type HarmonyReport } from '../../src/core/harmony/engine';
import { rotationOf } from '../../src/core/capture/pose';
import { deformFrontalized3D, makeViewGeom, toViewOrientation } from '../../src/core/simulation/deformation';
import type { SimParams } from '../../src/core/simulation/operators';
import { loadFixture } from './helpers';

const DOSE_WORDS = /\b(\d+\s?(ml|mL|unidades|U|UI|seringas?|cc))\b|\bdose\b/;

function modified(name: string, params: SimParams) {
  const { detection, image } = loadFixture(name);
  const g = makeViewGeom(detection.landmarks, rotationOf(detection.matrix!));
  const lm = toViewOrientation(deformFrontalized3D(params, g), g);
  return analyzeView({ detection: { ...detection, landmarks: lm, uncertainty: null }, image });
}

function allText(r: HarmonyReport): string {
  return JSON.stringify(r.opportunities.map((o) => [o.why, o.objective, o.alternatives, o.benefits, o.limitations, o.professional]));
}

describe('motor de harmonização', () => {
  it('rosto sem desvios relevantes → nenhuma intervenção sugerida, características preservadas', () => {
    const { detection, image } = loadFixture('business-person');
    const r = runHarmony(analyzeView({ detection, image }));
    expect(r.opportunities).toHaveLength(0);
    expect(r.preserve.filter((p) => p.kind === 'dentroDaFaixa').length).toBeGreaterThan(3);
    expect(r.notes.join(' ')).toMatch(/legítimo/);
  });

  it('queixo retraído (alteração conhecida) → sugere o mento, com ganho real e intensidade conservadora', () => {
    const a = modified('business-person', { chin: { projection: -1, length: -0.9 } });
    const r = runHarmony(a);
    const chin = r.opportunities.find((o) => o.procedureId === 'chin');
    expect(chin).toBeDefined();
    expect(r.opportunities[0].procedureId).toBe('chin');
    expect(chin!.score.deltaBalance).toBeGreaterThan(0.02);
    const p = chin!.previewParams.chin;
    expect((p.length ?? 0) + (p.projection ?? 0)).toBeGreaterThan(0);
    // campos obrigatórios da oportunidade
    for (const k of ['observed', 'why', 'alternatives', 'affectedRegions', 'benefits', 'limitations', 'professional'] as const) expect(chin![k]).toBeTruthy();
    expect(chin!.observed.length).toBeGreaterThan(0);
    expect(chin!.alternatives.some((x) => x.category === 'minimamenteInvasivo')).toBe(true);
    expect(chin!.affectedRegions.length).toBeGreaterThan(1); // interações entre regiões
  });

  it('desvio nasal moderado NÃO justifica cirurgia (viés conservador)', () => {
    const a = modified('business-person', { rhinoplasty: { alar: -1.6 } }); // razão ≈1,50 (faixa até 1,40)
    expect(a.measurements.find((m) => m.id === 'noseWidth')!.value!).toBeGreaterThan(1.4);
    expect(runHarmony(a).opportunities.some((o) => o.procedureId === 'rhinoplasty')).toBe(false);
  });

  it('nariz claramente alargado → sugere rinoplastia (cirúrgica); rinomodelação nunca é sugerida para reduzir largura', () => {
    const a = modified('business-person', { rhinoplasty: { alar: -2.5 } }); // razão ≈1,66
    const r = runHarmony(a);
    const rh = r.opportunities.find((o) => o.procedureId === 'rhinoplasty');
    expect(rh).toBeDefined();
    expect(rh!.primaryCategory).toBe('cirurgico');
    expect(rh!.previewParams.rhinoplasty.alar).toBeGreaterThan(0);
    const rm = r.opportunities.find((o) => o.procedureId === 'rhinomodel');
    expect(rm?.observed.some((x) => x.measurementId === 'noseWidth') ?? false).toBe(false);
  });

  it('nenhum texto contém doses, volumes ou unidades', () => {
    for (const params of [{ chin: { projection: -1, length: -0.9 } }, { rhinoplasty: { alar: -1.6 } }, { lips: { upper: -0.8, lower: -0.8 } }] as SimParams[]) {
      expect(allText(runHarmony(modified('business-person', params)))).not.toMatch(DOSE_WORDS);
    }
  });

  it('medidas comprometidas por expressão não geram sugestões', () => {
    const { detection, image } = loadFixture('face_stylizer_test_image'); // sorriso aberto
    const r = runHarmony(analyzeView({ detection, image }));
    expect(r.opportunities.some((o) => o.procedureId === 'lips')).toBe(false);
  });

  it('é determinístico', () => {
    const a = modified('business-person', { chin: { projection: -1, length: -0.9 } });
    expect(JSON.stringify(runHarmony(a).opportunities.map((o) => o.score))).toBe(JSON.stringify(runHarmony(a).opportunities.map((o) => o.score)));
  });
});

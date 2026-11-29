import { describe, expect, it } from 'vitest';
import { analyzeView } from '../../src/core/analysis/analyzeView';
import { computeFaceFrame } from '../../src/core/analysis/faceFrame';
import { computeMeasurements, type Measurement } from '../../src/core/analysis/measurements';
import { analyzeSymmetry } from '../../src/core/analysis/symmetry';
import { estimatePose } from '../../src/core/capture/pose';
import { MIRROR_MAP } from '../../src/core/landmarks/canonicalMesh';
import { loadFixture, transformLandmarks } from './helpers';

const byId = (ms: Measurement[], id: string) => ms.find((m) => m.id === id)!;
const okQuality = { regionFactor: {}, expressionFlags: [], checks: [], measurable: true };

describe('antropometria (foto frontal real)', () => {
  const { detection, image } = loadFixture('business-person');
  const a = analyzeView({ detection, image });
  it('produz medidas com proveniência, incerteza e confiança', () => {
    expect(a.view).toBe('frontal');
    const ms = a.measurements.filter((m) => m.value !== null);
    expect(ms.length).toBeGreaterThan(15);
    for (const m of ms) {
      expect(['observed', 'estimated', 'manual']).toContain(m.provenance);
      expect(m.uncertainty).not.toBeNull();
      expect(m.confidence).toBeGreaterThan(0);
      expect(m.confidence).toBeLessThanOrEqual(1);
    }
  });
  it('valores em faixas anatomicamente plausíveis', () => {
    const ms = a.measurements;
    expect(byId(ms, 'midLowerRatio').value!).toBeGreaterThan(0.7);
    expect(byId(ms, 'midLowerRatio').value!).toBeLessThan(1.4);
    expect(byId(ms, 'intercanthal').value!).toBeGreaterThan(0.7);
    expect(byId(ms, 'intercanthal').value!).toBeLessThan(1.5);
    expect(byId(ms, 'facialIndex').value!).toBeGreaterThan(70);
    expect(byId(ms, 'facialIndex').value!).toBeLessThan(110);
    expect(byId(ms, 'jawWidthRatio').value!).toBeGreaterThan(0.55);
    expect(byId(ms, 'jawWidthRatio').value!).toBeLessThan(0.95);
    const nose = byId(ms, 'noseWidth');
    expect(nose.mm!.value).toBeGreaterThan(25);
    expect(nose.mm!.value).toBeLessThan(45);
  });
  it('medidas em mm são sempre marcadas como escala estimada (via íris) com incerteza ≥ 4%', () => {
    for (const m of a.measurements.filter((m) => m.mm)) expect(m.mm!.uncertainty / m.mm!.value).toBeGreaterThan(0.04);
  });
  it('perfil estimado da foto frontal é rotulado como estimativa de baixa confiança', () => {
    const est = a.measurements.filter((m) => m.derived3d);
    expect(est.length).toBeGreaterThan(2);
    for (const m of est) {
      expect(m.provenance).toBe('estimated');
      expect(m.confidence).toBeLessThanOrEqual(0.3);
    }
  });
  it('cervicomentoniano nunca é inventado sem marcação manual', () => {
    expect(a.measurements.find((m) => m.id === 'cervicomentalAngle')).toBeUndefined();
  });
});

describe('honestidade das medidas', () => {
  it('sorriso torna medidas labiais indisponíveis com motivo explícito', () => {
    const { detection, image } = loadFixture('portrait');
    const a = analyzeView({ detection, image });
    const lip = byId(a.measurements, 'lipRatio');
    expect(lip.provenance).toBe('unavailable');
    expect(lip.value).toBeNull();
    expect(lip.reason).toMatch(/sorriso/i);
    // regiões não afetadas continuam mensuráveis
    expect(byId(a.measurements, 'intercanthal').value).not.toBeNull();
  });
  it('imagem com duas pessoas não gera nenhuma medida', () => {
    const { detection, image } = loadFixture('man-woman-okay');
    const a = analyzeView({ detection, image });
    expect(a.measurements.every((m) => m.value === null)).toBe(true);
  });
  it('vista oblíqua não produz medidas frontais', () => {
    const { detection, image } = loadFixture('synthetic/synthetic_yaw45');
    const a = analyzeView({ detection, image });
    expect(a.view).not.toBe('frontal');
    expect(a.measurements.find((m) => m.id === 'facialIndex')).toBeUndefined();
  });
  it('terço superior: indisponível sem linha do cabelo; manual quando marcado', () => {
    const { detection } = loadFixture('business-person');
    const lm = detection.landmarks;
    const frame = computeFaceFrame(lm);
    const pose = estimatePose(lm, detection.matrix);
    const none = computeMeasurements({ lm, unc: null, frame, view: 'frontal', pose, quality: okQuality, trichion: null });
    expect(byId(none, 'upperThird').provenance).toBe('unavailable');
    const top = { x: lm[10 * 3], y: lm[10 * 3 + 1] - 0.6 * frame.ipd };
    const man = computeMeasurements({ lm, unc: null, frame, view: 'frontal', pose, quality: okQuality, trichion: { point: top, provenance: 'manual', confidence: 0.8 } });
    expect(byId(man, 'upperThird').provenance).toBe('manual');
    expect(byId(man, 'upperThird').value).toBeGreaterThan(15);
  });
});

describe('invariância geométrica', () => {
  it('razões não mudam com rotação no plano, escala e translação da imagem', () => {
    const { detection } = loadFixture('business-person');
    const run = (lm: Float64Array) =>
      computeMeasurements({ lm, unc: null, frame: computeFaceFrame(lm), view: 'frontal', pose: { yaw: 0, pitch: 0, roll: 0, source: 'matrix' }, quality: okQuality, trichion: null });
    const a = run(detection.landmarks);
    const b = run(transformLandmarks(detection.landmarks, 17, 1.7, 230, -90));
    for (const id of ['midLowerRatio', 'intercanthal', 'noseWidth', 'mouthWidth', 'facialIndex', 'lipRatio', 'canthalTilt', 'jawContourAngle']) {
      expect(byId(b, id).value!).toBeCloseTo(byId(a, id).value!, 6);
    }
  });
});

describe('simetria', () => {
  const { detection } = loadFixture('business-person');
  const lm = detection.landmarks;
  const symmetrize = (src: Float64Array) => {
    const f = computeFaceFrame(src);
    const out = new Float64Array(src);
    for (let i = 0; i < 478; i++) {
      const j = MIRROR_MAP[i];
      const p = { x: src[i * 3] - f.origin.x, y: src[i * 3 + 1] - f.origin.y };
      const q = { x: src[j * 3] - f.origin.x, y: src[j * 3 + 1] - f.origin.y };
      // coordenadas no referencial; média de p com reflexo de q
      const px = p.x * f.ex.x + p.y * f.ex.y, py = p.x * f.ey.x + p.y * f.ey.y;
      const qx = q.x * f.ex.x + q.y * f.ex.y, qy = q.x * f.ey.x + q.y * f.ey.y;
      const X = (px - qx) / 2, Y = (py + qy) / 2;
      out[i * 3] = f.origin.x + f.ex.x * X + f.ey.x * Y;
      out[i * 3 + 1] = f.origin.y + f.ex.y * X + f.ey.y * Y;
    }
    return out;
  };
  it('rosto perfeitamente simétrico → assimetria ≈ 0 e veredito natural', () => {
    const s = symmetrize(lm);
    const r = analyzeSymmetry(s, null, {}, { lighting: { meanL: 150, clippedHigh: 0, clippedLow: 0, balance: 1 } }, null);
    expect(r.overall.raw).toBeLessThan(0.05);
    expect(r.overall.verdict).toBe('natural');
  });
  it('deslocar a comissura esquerda aumenta a assimetria apenas da boca', () => {
    const s = symmetrize(lm);
    const f = computeFaceFrame(s);
    const moved = new Float64Array(s);
    moved[291 * 3 + 1] -= 0.08 * f.ipd; // comissura esquerda sobe 8% da DIP
    const r0 = analyzeSymmetry(s, null, {}, { lighting: { meanL: 150, clippedHigh: 0, clippedLow: 0, balance: 1 } }, null);
    const r1 = analyzeSymmetry(moved, null, {}, { lighting: { meanL: 150, clippedHigh: 0, clippedLow: 0, balance: 1 } }, null);
    const boca = (r: typeof r0) => r.regions.find((x) => x.region === 'boca')!.raw;
    const olhos = (r: typeof r0) => r.regions.find((x) => x.region === 'olhos')!.raw;
    expect(boca(r1)).toBeGreaterThan(boca(r0) + 0.5);
    expect(Math.abs(olhos(r1) - olhos(r0))).toBeLessThan(0.3);
    expect(r1.vertical.mouthCorners).toBeGreaterThan(5); // positivo = lado esquerdo mais alto
  });
  it('sorriso assimétrico é sinalizado como possível influência de expressão', () => {
    const r = analyzeSymmetry(lm, null, { mouthSmileLeft: 0.7, mouthSmileRight: 0.2 }, { lighting: { meanL: 150, clippedHigh: 0, clippedLow: 0, balance: 1 } }, null);
    expect(r.regions.find((x) => x.region === 'boca')!.expressionNote).not.toBeNull();
  });
  it('luz lateral é sinalizada nas regiões de contorno', () => {
    const r = analyzeSymmetry(lm, null, {}, { lighting: { meanL: 150, clippedHigh: 0, clippedLow: 0, balance: 0.7 } }, null);
    expect(r.regions.find((x) => x.region === 'região malar')!.lightingNote).not.toBeNull();
  });
});

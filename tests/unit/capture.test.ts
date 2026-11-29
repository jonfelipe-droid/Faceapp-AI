import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyView, estimatePose, geometricYaw, poseFromMatrix, poseScoreForView } from '../../src/core/capture/pose';
import { assessQuality, assessExpression } from '../../src/core/capture/quality';
import { blurImage, loadFixture, loadDetection, scaleBrightness } from './helpers';

const truth: { name: string; renderRotY: number; expectedYawSign: number }[] = JSON.parse(
  readFileSync(join(__dirname, '../fixtures/generated/synthetic/truth.json'), 'utf8'),
);

describe('pose da cabeça (vistas sintéticas com rotação conhecida)', () => {
  it('sinal do yaw segue a convenção FACEFORM (yaw>0 mostra o lado esquerdo)', () => {
    const base = poseFromMatrix(loadDetection('synthetic/synthetic_yaw0').matrix!).yaw;
    for (const t of truth.filter((t) => t.renderRotY !== 0)) {
      const p = poseFromMatrix(loadDetection(`synthetic/${t.name}`).matrix!);
      expect(Math.sign(p.yaw - base)).toBe(t.expectedYawSign);
    }
  });
  it('yaw é monotônico com a rotação aplicada e próximo do valor real (±12°)', () => {
    const base = poseFromMatrix(loadDetection('synthetic/synthetic_yaw0').matrix!).yaw;
    const rows = truth
      .map((t) => ({ rot: t.renderRotY, yaw: poseFromMatrix(loadDetection(`synthetic/${t.name}`).matrix!).yaw - base }))
      .sort((a, b) => a.rot - b.rot);
    for (let i = 1; i < rows.length; i++) expect(rows[i].yaw).toBeLessThan(rows[i - 1].yaw);
    for (const r of rows) expect(Math.abs(r.yaw + r.rot)).toBeLessThan(12);
  });
  it('estimativa geométrica concorda em sinal com a matriz', () => {
    for (const t of truth.filter((t) => Math.abs(t.renderRotY) >= 20)) {
      const d = loadDetection(`synthetic/${t.name}`);
      expect(Math.sign(geometricYaw(d.landmarks))).toBe(Math.sign(poseFromMatrix(d.matrix!).yaw));
    }
  });
  it('classifica vistas: frontal, oblíquas e rejeita ângulos intermediários', () => {
    expect(classifyView(estimatePose(loadDetection('portrait').landmarks, loadDetection('portrait').matrix))).toBe('frontal');
    const p45 = poseFromMatrix(loadDetection('synthetic/synthetic_yaw45').matrix!);
    const pm45 = poseFromMatrix(loadDetection('synthetic/synthetic_yaw-45').matrix!);
    expect(classifyView(p45)).toBe('obliqueRight');
    expect(classifyView(pm45)).toBe('obliqueLeft');
    expect(classifyView({ yaw: 18, pitch: 0, roll: 0, source: 'matrix' })).toBeNull();
    expect(poseScoreForView(p45, 'obliqueRight')).toBeGreaterThan(poseScoreForView(p45, 'frontal'));
  });
});

describe('qualidade da captura', () => {
  it('foto frontal nítida e bem iluminada é mensurável', () => {
    const { detection, image } = loadFixture('business-person');
    const pose = estimatePose(detection.landmarks, detection.matrix);
    const q = assessQuality({ detection, pose, image });
    expect(q.measurable).toBe(true);
    expect(q.view).toBe('frontal');
    expect(q.checks.find((c) => c.id === 'sharpness')!.status).toBe('ok');
    expect(q.checks.find((c) => c.id === 'lighting')!.status).not.toBe('fail');
  });
  it('recusa imagem com duas pessoas (sem analisar terceiros)', () => {
    const { detection, image } = loadFixture('man-woman-okay');
    expect(detection.faceCount).toBe(2);
    const q = assessQuality({ detection, pose: estimatePose(detection.landmarks, detection.matrix), image });
    expect(q.measurable).toBe(false);
    expect(q.checks.find((c) => c.id === 'faceCount')!.status).toBe('fail');
  });
  it('detecta desfoque e reprova', () => {
    const { detection, image } = loadFixture('business-person');
    const blurred = blurImage(image, 6);
    const q = assessQuality({ detection, pose: estimatePose(detection.landmarks, detection.matrix), image: blurred });
    const sharp0 = assessQuality({ detection, pose: estimatePose(detection.landmarks, detection.matrix), image }).sharpness;
    expect(q.sharpness).toBeLessThan(sharp0 * 0.3);
    expect(q.checks.find((c) => c.id === 'sharpness')!.status).toBe('fail');
    expect(q.measurable).toBe(false);
  });
  it('detecta foto escura', () => {
    const { detection, image } = loadFixture('business-person');
    const q = assessQuality({ detection, pose: estimatePose(detection.landmarks, detection.matrix), image: scaleBrightness(image, 0.25) });
    expect(q.checks.find((c) => c.id === 'lighting')!.status).toBe('fail');
  });
  it('detecta sorriso e bloqueia regiões afetadas (lábios) sem bloquear a foto inteira', () => {
    const { detection, image } = loadFixture('portrait');
    const q = assessQuality({ detection, pose: estimatePose(detection.landmarks, detection.matrix), image });
    expect(q.expressionFlags.map((f) => f.id)).toContain('smile');
    expect(q.regionFactor.lips).toBe(0);
    expect(q.regionFactor.orbital ?? 1).toBeGreaterThan(0);
    expect(q.measurable).toBe(true);
  });
  it('expressão neutra não gera alertas', () => {
    expect(assessExpression({ mouthSmileLeft: 0.05, jawOpen: 0.02, eyeBlinkLeft: 0.1 })).toHaveLength(0);
  });
});

import { analyzeView } from '../../src/core/analysis/analyzeView';
import { checkConsistency, verticalRatio2D } from '../../src/core/capture/consistency';
import { transformLandmarks } from './helpers';
describe('consistência entre ângulos', () => {
  const fr = analyzeView(loadFixture('synthetic/synthetic_yaw0'));
  const ob = analyzeView(loadFixture('synthetic/synthetic_yaw45'));
  it('proporção vertical é aproximadamente invariante ao giro (mesmo rosto)', () => {
    expect(Math.abs(verticalRatio2D(ob)! / verticalRatio2D(fr)! - 1)).toBeLessThan(0.12);
    const items = checkConsistency({ frontal: fr, obliqueRight: ob });
    expect(items.find((i) => i.id === 'vertical')!.status).toBe('ok');
  });
  it('detecta incompatibilidade quando o terço inferior muda entre vistas', () => {
    const d = loadDetection('synthetic/synthetic_yaw45');
    const lm = new Float64Array(d.landmarks);
    lm[152 * 3 + 1] += 0.25 * (lm[152 * 3 + 1] - lm[2 * 3 + 1]); // "boca aberta" simulada
    const ob2 = { ...ob, landmarks: lm };
    expect(checkConsistency({ frontal: fr, obliqueRight: ob2 }).find((i) => i.id === 'vertical')!.status).toBe('warn');
  });
  it('é invariante a rotação no plano (roll corrigido)', () => {
    const rot = { ...fr, landmarks: transformLandmarks(fr.landmarks, 9, 1, 0, 0), pose: { ...fr.pose, roll: fr.pose.roll + 9 } };
    expect(verticalRatio2D(rot)!).toBeCloseTo(verticalRatio2D(fr)!, 2);
  });
});

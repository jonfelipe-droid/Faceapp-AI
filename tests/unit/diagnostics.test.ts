import { describe, expect, it } from 'vitest';
import { rotationOf } from '../../src/core/capture/pose';
import { renderReference } from '../../src/core/simulation/cpuWarp';
import { buildDeformation2D, makeViewGeom } from '../../src/core/simulation/deformation';
import { diagnoseDeformation, diagnosticsToJson, landmarkShift, pixelDiff } from '../../src/core/simulation/diagnostics';
import { deformLandmarks2D } from '../../src/core/simulation/deformation';
import { loadFixture } from './helpers';

const { detection, image } = loadFixture('business-person');
const g = makeViewGeom(detection.landmarks, rotationOf(detection.matrix!));
const lm = detection.landmarks;

describe('pixelDiff', () => {
  it('conta pixels acima do limiar e informa caixa e Δ máximo', () => {
    const a = new Uint8ClampedArray(10 * 10 * 4).fill(100);
    const b = new Uint8ClampedArray(a);
    for (const [x, y] of [[2, 3], [5, 6]]) b[(y * 10 + x) * 4] = 160;
    const d = pixelDiff(a, b, 10, 10, 6);
    expect(d.changedPixels).toBe(2);
    expect(d.maxDelta).toBe(60);
    expect(d.bbox).toEqual([2, 3, 5, 6]);
    expect(pixelDiff(a, a, 10, 10).changedPixels).toBe(0);
  });
});

describe('renderizador de referência (CPU)', () => {
  it('estado neutro preserva a imagem original, pixel a pixel', () => {
    const def = buildDeformation2D({}, g);
    const r = renderReference(image, def, lm, g.ipd3d);
    expect(r.region).toBeNull();
    expect(pixelDiff(image.data, r.image.data, image.width, image.height, 0).changedPixels).toBe(0);
    // parâmetros todos em zero também são neutros
    const zero = buildDeformation2D({ brow: { intensity: 0 }, chin: { projection: 0, length: 0 } }, g);
    expect(pixelDiff(image.data, renderReference(image, zero, lm, g.ipd3d).image.data, image.width, image.height, 0).changedPixels).toBe(0);
  });

  it('deslocamento RENDERIZADO = deslocamento APLICADO pelo campo (marcador sintético)', () => {
    // imagem preta com um ponto gaussiano exatamente sobre o controle; o centróide deve acompanhar o campo
    const def = buildDeformation2D({ chin: { length: 1 } }, g);
    const diag = diagnoseDeformation(def, g);
    const ctl = diag.operators[0].controls.filter((c) => c.requestedMagPx > 0).sort((a, b) => b.requestedMagPx - a.requestedMagPx)[0];
    const op = def.ops[0].controls.find((c) => c.i === ctl.index)!;
    const w = image.width, h = image.height, data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data[i * 4 + 3] = 255;
    const sig = 3;
    for (let y = Math.round(op.p[1]) - 12; y <= Math.round(op.p[1]) + 12; y++)
      for (let x = Math.round(op.p[0]) - 12; x <= Math.round(op.p[0]) + 12; x++) {
        const v = 255 * Math.exp(-((x - op.p[0]) ** 2 + (y - op.p[1]) ** 2) / (2 * sig * sig));
        const k = (y * w + x) * 4;
        data[k] = data[k + 1] = data[k + 2] = v;
      }
    const out = renderReference({ width: w, height: h, data }, def, lm, g.ipd3d, { shading: false }).image;
    let sx = 0, sy = 0, sm = 0;
    for (let y = Math.round(op.p[1]) - 25; y <= Math.round(op.p[1]) + 25; y++)
      for (let x = Math.round(op.p[0]) - 25; x <= Math.round(op.p[0]) + 25; x++) {
        const v = out.data[(y * w + x) * 4];
        sx += x * v; sy += y * v; sm += v;
      }
    const shiftX = sx / sm - op.p[0], shiftY = sy / sm - op.p[1];
    expect(Math.hypot(shiftX - ctl.appliedPx[0], shiftY - ctl.appliedPx[1])).toBeLessThan(0.6);
    expect(Math.hypot(ctl.appliedPx[0], ctl.appliedPx[1])).toBeGreaterThan(3); // houve deslocamento real
  });

  it('a alteração geométrica fica confinada à caixa do campo (localidade)', () => {
    const def = buildDeformation2D({ chin: { length: 1 } }, g);
    const r = renderReference(image, def, lm, g.ipd3d, { shading: false });
    const d = pixelDiff(image.data, r.image.data, image.width, image.height, 1);
    expect(d.bbox).not.toBeNull();
    const [bx0, by0, bx1, by1] = def.bbox!;
    expect(d.bbox![0]).toBeGreaterThanOrEqual(bx0 - 3);
    expect(d.bbox![1]).toBeGreaterThanOrEqual(by0 - 3);
    expect(d.bbox![2]).toBeLessThanOrEqual(bx1 + 3);
    expect(d.bbox![3]).toBeLessThanOrEqual(by1 + 3);
  });
});

describe('telemetria do motor', () => {
  it('reporta o solicitado e o aplicado em cada controle, com fidelidade ≈ 1 quando não há conflito', () => {
    const def = buildDeformation2D({ chin: { length: 1 } }, g);
    const d = diagnoseDeformation(def, g);
    const o = d.operators[0];
    expect(o.id).toBe('chin');
    expect(o.activeControls).toBeGreaterThan(8);
    expect(o.anchors).toBeGreaterThan(20);
    expect(o.radiusDip).toBeCloseTo(0.55);
    expect(o.radiusPx).toBeCloseTo(0.55 * g.ipd3d, 6);
    expect(d.safetyScale).toBe(1);
    expect(o.minFidelity!).toBeGreaterThan(0.98);
    for (const c of o.controls.filter((c) => c.requestedMagPx > 0)) {
      expect(c.appliedMagPx).toBeCloseTo(c.requestedMagPx, 3);
      expect(c.requestedDip.length).toBe(3);
    }
    expect(o.fieldMaxPx).toBeGreaterThanOrEqual(o.maxRequestedPx - 0.01);
    expect(d.landmarks.maxPx).toBeGreaterThan(2);
  });

  it('o deslocamento dos landmarks da malha coincide com o campo medido', () => {
    const def = buildDeformation2D({ chin: { length: 1 } }, g);
    const d = diagnoseDeformation(def, g);
    const moved = deformLandmarks2D(lm, def);
    expect(landmarkShift(lm, moved).maxPx).toBeCloseTo(d.landmarks.maxPx, 6);
  });

  it('operador sem deslocamento não gera campo e a exportação JSON não contém fotos nem coordenadas absolutas', () => {
    const none = diagnoseDeformation(buildDeformation2D({ chin: { length: 0 } }, g), g);
    expect(none.totalControls).toBe(0);
    const json = diagnosticsToJson(diagnoseDeformation(buildDeformation2D({ brow: { intensity: 1 } }, g), g), { params: { brow: { intensity: 1 } } });
    expect(json).not.toMatch(/data:image|base64/);
    expect(json).not.toContain('"p":'); // sem posições absolutas
    expect(JSON.parse(json).operators[0].controls.length).toBeGreaterThan(5);
  });
});

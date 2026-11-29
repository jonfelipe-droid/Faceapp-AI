import { describe, expect, it } from 'vitest';
import { eulerFromRotation, rotationFromEuler, rotationFromMat4 } from '../../src/core/geometry/matrix';
import { angleAt, fitLine, pointInPolygon, polygonArea } from '../../src/core/geometry/vec';
import { polygonMask, gaussianBlur, rgbToLab } from '../../src/core/geometry/raster';
import { MIRROR_MAP, FACE_TRIANGLES, CANONICAL_VERTICES } from '../../src/core/landmarks/canonicalMesh';

describe('geometria', () => {
  it('Euler ↔ rotação é inversível', () => {
    for (const [y, p, r] of [[10, -5, 3], [-45, 12, -8], [70, 0, 0], [0, 20, 15]]) {
      const e = eulerFromRotation(rotationFromEuler(y, p, r));
      expect(e.yaw).toBeCloseTo(y, 6);
      expect(e.pitch).toBeCloseTo(p, 6);
      expect(e.roll).toBeCloseTo(r, 6);
    }
  });
  it('extrai rotação de matriz 4x4 coluna-maior ignorando escala e translação', () => {
    const R = rotationFromEuler(30, 10, -5);
    const s = 2.5;
    // coluna-maior: m[col*4 + row]
    const m = new Array(16).fill(0);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[c * 4 + r] = s * R[r * 3 + c];
    m[12] = 4; m[13] = -2; m[14] = -60; m[15] = 1;
    const R2 = rotationFromMat4(m);
    R.forEach((v, i) => expect(R2[i]).toBeCloseTo(v, 9));
  });
  it('ângulos, polígonos e ajuste de reta', () => {
    expect(angleAt({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90);
    const sq = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(Math.abs(polygonArea(sq))).toBe(16);
    expect(pointInPolygon({ x: 2, y: 2 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 5, y: 2 }, sq)).toBe(false);
    const l = fitLine([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]);
    expect(Math.abs(l.u.x)).toBeCloseTo(Math.SQRT1_2, 6);
  });
  it('rasteriza máscara de polígono com área correta', () => {
    const m = polygonMask(20, 20, [[{ x: 2, y: 2 }, { x: 12, y: 2 }, { x: 12, y: 12 }, { x: 2, y: 12 }]]);
    expect(m.reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('desfoque preserva a média e reduz variância', () => {
    const w = 64, h = 64;
    const src = new Float32Array(w * h).map((_, i) => ((i * 7919) % 255));
    const b = gaussianBlur(src, w, h, 3);
    const mean = (a: Float32Array) => a.reduce((s, v) => s + v, 0) / a.length;
    const v = (a: Float32Array) => { const m = mean(a); return a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length; };
    expect(Math.abs(mean(b) - mean(src))).toBeLessThan(2);
    expect(v(b)).toBeLessThan(v(src) * 0.2);
  });
  it('Lab: branco ≈ L100 e cinza neutro tem croma ≈ 0', () => {
    const [L, a, b] = rgbToLab(255, 255, 255);
    expect(L).toBeCloseTo(100, 0);
    expect(Math.abs(a) + Math.abs(b)).toBeLessThan(1);
  });
});

describe('malha canônica', () => {
  it('mapa espelho é uma involução sobre 478 pontos', () => {
    expect(MIRROR_MAP.length).toBe(478);
    MIRROR_MAP.forEach((m, i) => expect(MIRROR_MAP[m]).toBe(i));
  });
  it('espelho reflete x da malha canônica', () => {
    for (let i = 0; i < 468; i++) {
      const j = MIRROR_MAP[i];
      expect(CANONICAL_VERTICES[j * 3]).toBeCloseTo(-CANONICAL_VERTICES[i * 3], 4);
      expect(CANONICAL_VERTICES[j * 3 + 1]).toBeCloseTo(CANONICAL_VERTICES[i * 3 + 1], 4);
    }
  });
  it('triangulação tem 898 triângulos válidos', () => {
    expect(FACE_TRIANGLES.length).toBe(898 * 3);
    expect(Math.max(...FACE_TRIANGLES)).toBeLessThan(468);
  });
});

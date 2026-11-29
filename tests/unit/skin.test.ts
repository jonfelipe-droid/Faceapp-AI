import { describe, expect, it } from 'vitest';
import { analyzeView } from '../../src/core/analysis/analyzeView';
import { analyzeSkin, skinMask } from '../../src/core/skin/analysis';
import type { ImageDataLike } from '../../src/core/geometry/raster';
import { loadFixture } from './helpers';

const { detection, image } = loadFixture('business-person');
const a = analyzeView({ detection, image });
const lm = detection.landmarks;
const ipd = a.quality.ipdPx;
const P = (i: number) => ({ x: lm[i * 3], y: lm[i * 3 + 1] });

function clone(img: ImageDataLike): ImageDataLike {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}
function paintDisc(img: ImageDataLike, cx: number, cy: number, r: number, f: (rgb: number[], w: number) => number[]) {
  for (let y = Math.floor(cy - r - 2); y <= cy + r + 2; y++)
    for (let x = Math.floor(cx - r - 2); x <= cx + r + 2; x++) {
      const d = Math.hypot(x - cx, y - cy);
      const wgt = Math.max(0, Math.min(1, r + 0.5 - d));
      if (wgt <= 0) continue;
      const k = (y * img.width + x) * 4;
      const out = f([img.data[k], img.data[k + 1], img.data[k + 2]], wgt);
      img.data[k] = out[0]; img.data[k + 1] = out[1]; img.data[k + 2] = out[2];
    }
}
const find = (r: ReturnType<typeof analyzeSkin>, id: string) => r.findings.find((f) => f.id === id)!;
const base = analyzeSkin(image, lm, a.quality);

describe('Skin Intelligence', () => {
  it('máscara de pele exclui olhos, lábios e narinas', () => {
    const m = skinMask(image, lm);
    const at = (p: { x: number; y: number }) => m[Math.round(p.y) * image.width + Math.round(p.x)];
    expect(at(P(468))).toBe(0); // íris
    expect(at({ x: (P(13).x + P(14).x) / 2, y: (P(0).y + P(17).y) / 2 })).toBe(0); // boca
    expect(at(P(117))).toBe(1); // bochecha
  });

  it('manchas sintéticas injetadas são detectadas nas posições certas', () => {
    const img = clone(image);
    const centers = [117, 118, 50, 101, 346, 347, 280, 330, 205, 425].map(P);
    for (const c of centers) paintDisc(img, c.x, c.y, ipd * 0.018, (rgb, w) => [rgb[0] - 45 * w, rgb[1] - 55 * w, rgb[2] - 60 * w]);
    const r = analyzeSkin(img, lm, a.quality);
    // 10 manchas pequenas no rosto inteiro elevam a densidade por área; o essencial é a localização
    expect(find(r, 'pigment').value!).toBeGreaterThan(find(base, 'pigment').value! + 1.5);
    let hits = 0;
    for (const c of centers) if (r.spots.some((s) => Math.hypot(s.x - c.x, s.y - c.y) < ipd * 0.03)) hits++;
    expect(hits).toBeGreaterThanOrEqual(9);
  });

  it('textura: ruído fino aumenta o indicador de textura', () => {
    const img = clone(image);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    for (let i = 0; i < img.data.length; i += 4) {
      const n = rnd() * 14;
      img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
    }
    const r = analyzeSkin(img, lm, a.quality);
    expect(find(r, 'texture').value!).toBeGreaterThan(find(base, 'texture').value! * 1.5);
  });

  it('vermelhidão: área avermelhada aumenta o indicador e não é confundida com mancha', () => {
    const img = clone(image);
    for (const i of [117, 346]) paintDisc(img, P(i).x, P(i).y, ipd * 0.12, (rgb, w) => [rgb[0] + 18 * w, rgb[1] - 22 * w, rgb[2] - 8 * w]);
    const r = analyzeSkin(img, lm, a.quality);
    // a área injetada é ~2% da pele
    expect(find(r, 'redness').value!).toBeGreaterThan(find(base, 'redness').value! + 1.2);
    expect(find(r, 'pigment').value!).toBeLessThan(find(base, 'pigment').value! + 1);
  });

  it('linhas: linhas escuras finas na testa aumentam o indicador', () => {
    const img = clone(image);
    const top = P(151), g = P(9);
    for (let k = 0; k < 4; k++) {
      const y = top.y + ((g.y - top.y) * (k + 1)) / 5;
      for (let x = top.x - ipd * 0.5; x < top.x + ipd * 0.5; x++) paintDisc(img, x, y, ipd * 0.006, (rgb, w) => rgb.map((v) => v - 35 * w));
    }
    const r = analyzeSkin(img, lm, a.quality);
    const fb = find(base, 'lines').zoneValues!.forehead, fr = find(r, 'lines').zoneValues!.forehead;
    expect(fr).toBeGreaterThan(fb * 3 + 0.05);
    expect(find(r, 'lines').zones).toContain('Testa');
    expect(find(r, 'lines').value!).toBeGreaterThan(find(base, 'lines').value!);
  });

  it('linhas: manchas circulares NÃO aumentam o indicador de linhas (especificidade)', () => {
    const img = clone(image);
    for (const i of [117, 346, 50, 280]) paintDisc(img, P(i).x, P(i).y, ipd * 0.02, (rgb, w) => rgb.map((v) => v - 40 * w));
    const r = analyzeSkin(img, lm, a.quality);
    expect(find(r, 'lines').value!).toBeLessThan(find(base, 'lines').value! * 1.5 + 0.05);
  });

  it('nunca diagnostica e sempre orienta avaliação de lesões', () => {
    const txt = JSON.stringify(base);
    expect(txt).not.toMatch(/melanoma|carcinoma|câncer|maligno|benigno/i);
    expect(base.suggestions.some((s) => /Lesões suspeitas/.test(s.title))).toBe(true);
    expect(base.disclaimers.join(' ')).toMatch(/não são diagnóstico/);
  });

  it('resolução insuficiente torna poros e textura indisponíveis (sem inventar)', () => {
    const s = loadFixture('face_stylizer_test_image');
    const q = analyzeView(s).quality;
    const r = analyzeSkin(s.image, s.detection.landmarks, q);
    expect(find(r, 'pores').level).toBe('indisponivel');
    expect(find(r, 'pores').value).toBeNull();
    expect(find(r, 'texture').level).toBe('indisponivel');
  });
});

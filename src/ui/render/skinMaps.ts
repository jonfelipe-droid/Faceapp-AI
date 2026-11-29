/**
 * Mapas pré-calculados por imagem para o renderizador de simulação:
 *  - bases desfocadas (σ proporcionais à DIP) para separação de frequências;
 *  - máscara RGBA: R pele (suavizada), G zonas de linhas, B manchas detectadas, A vermelhidão.
 * Calculados uma vez por foto (CPU), enviados como texturas.
 */
import { gaussianBlur, polygonMask, type ImageDataLike } from '../../core/geometry/raster';
import { pt } from '../../core/geometry/vec';
import { REGION_POLYGONS_CENTER, REGION_POLYGONS_R, mirrorList } from '../../core/landmarks/anatomy';
import { skinMask, type SkinReport } from '../../core/skin/analysis';
import type { LandmarkArray } from '../../core/types';

export interface SkinMaps {
  width: number;
  height: number;
  base1: Uint8Array; // RGBA
  base2: Uint8Array;
  base3: Uint8Array;
  mask: Uint8Array; // RGBA
  skinMean: [number, number, number];
  /** luminância média (0..1) de polígonos de referência, por chave "i,j,k" */
  refL: Map<string, number>;
  lum2: Float32Array;
}

function blurRGB(img: ImageDataLike, sigma: number): Uint8Array {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h * 4);
  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) ch[i] = data[i * 4 + c];
    const b = gaussianBlur(ch, w, h, sigma);
    for (let i = 0; i < w * h; i++) out[i * 4 + c] = b[i];
  }
  for (let i = 0; i < w * h; i++) out[i * 4 + 3] = 255;
  return out;
}

function feather(m: Uint8Array, w: number, h: number, sigma: number): Float32Array {
  const f = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) f[i] = m[i];
  return gaussianBlur(f, w, h, sigma);
}

export function computeSkinMaps(img: ImageDataLike, lm: LandmarkArray, ipd: number, report: SkinReport | null): SkinMaps {
  const { width: w, height: h } = img;
  const base1 = blurRGB(img, Math.max(0.8, ipd * 0.008));
  const base2 = blurRGB(img, ipd * 0.03);
  const base3 = blurRGB(img, ipd * 0.09);
  const P = (idx: number[]) => idx.map((i) => pt(lm, i));
  const skin = feather(skinMask(img, lm), w, h, ipd * 0.02);
  const wrinkleZones = polygonMask(w, h, [
    P(REGION_POLYGONS_CENTER.forehead!), P(REGION_POLYGONS_CENTER.glabella!), P(REGION_POLYGONS_CENTER.perioral!),
    P(REGION_POLYGONS_R.orbital!), P(mirrorList(REGION_POLYGONS_R.orbital!)),
    P(REGION_POLYGONS_R.infraorbital!), P(mirrorList(REGION_POLYGONS_R.infraorbital!)),
    P(REGION_POLYGONS_R.nasolabial!), P(mirrorList(REGION_POLYGONS_R.nasolabial!)),
    P(REGION_POLYGONS_R.marionette!), P(mirrorList(REGION_POLYGONS_R.marionette!)),
  ]);
  const wz = feather(wrinkleZones, w, h, ipd * 0.04);
  const spots = new Uint8Array(w * h);
  for (const s of report?.spots ?? []) {
    const r = Math.max(2, s.r * 1.8);
    for (let y = Math.max(0, Math.floor(s.y - r)); y <= Math.min(h - 1, s.y + r); y++)
      for (let x = Math.max(0, Math.floor(s.x - r)); x <= Math.min(w - 1, s.x + r); x++)
        if ((x - s.x) ** 2 + (y - s.y) ** 2 <= r * r) spots[y * w + x] = 1;
  }
  const sp = feather(spots, w, h, Math.max(1, ipd * 0.008));
  // vermelhidão relativa (r − g) acima da mediana da pele
  const rg: number[] = [];
  for (let i = 0; i < w * h; i += 7) if (skin[i] > 0.5) rg.push(base2[i * 4] - base2[i * 4 + 1]);
  rg.sort((a, b) => a - b);
  const rgMed = rg.length ? rg[rg.length >> 1] : 0;
  const mask = new Uint8Array(w * h * 4);
  let sr = 0, sg = 0, sb = 0, sn = 0;
  const lum2 = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const red = Math.max(0, Math.min(1, (base2[i * 4] - base2[i * 4 + 1] - rgMed - 6) / 18));
    mask[i * 4] = Math.round(255 * Math.min(1, skin[i]));
    mask[i * 4 + 1] = Math.round(255 * Math.min(1, wz[i]));
    mask[i * 4 + 2] = Math.round(255 * Math.min(1, sp[i] * 1.5));
    mask[i * 4 + 3] = Math.round(255 * red * Math.min(1, skin[i]));
    lum2[i] = (0.2126 * base2[i * 4] + 0.7152 * base2[i * 4 + 1] + 0.0722 * base2[i * 4 + 2]) / 255;
    if (skin[i] > 0.8) {
      sr += base3[i * 4];
      sg += base3[i * 4 + 1];
      sb += base3[i * 4 + 2];
      sn++;
    }
  }
  return {
    width: w, height: h, base1, base2, base3, mask,
    skinMean: sn ? [sr / sn / 255, sg / sn / 255, sb / sn / 255] : [0.7, 0.55, 0.5],
    refL: new Map(), lum2,
  };
}

/** Luminância média de um polígono de referência (cache). */
export function referenceLuminance(maps: SkinMaps, lm: LandmarkArray, ref: number[]): number {
  const key = ref.join(',');
  const c = maps.refL.get(key);
  if (c !== undefined) return c;
  const m = polygonMask(maps.width, maps.height, [ref.map((i) => pt(lm, i))]);
  let s = 0, n = 0;
  for (let i = 0; i < m.length; i++) if (m[i]) {
    s += maps.lum2[i];
    n++;
  }
  const v = n ? s / n : 0.6;
  maps.refL.set(key, v);
  return v;
}

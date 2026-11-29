/**
 * Renderizador de REFERÊNCIA em CPU, com a mesma matemática do renderizador WebGL2 (simRenderer.ts):
 *  - geometria: a imagem de saída em p amostra a origem q tal que q + u(q) = p (mapeamento inverso por
 *    ponto fixo; o WebGL faz o equivalente deslocando os vértices da malha);
 *  - sombreamento regional (ganho e preenchimento de sombra) com a mesma gaussiana e rotação.
 * Serve para testar em Node a "deformação renderizada" (pixels) sem navegador e para gerar imagens de
 * validação. Não inclui os efeitos de pele por frequência (shader).
 */
import { gaussianBlur, luminance, polygonMask, type ImageDataLike } from '../geometry/raster';
import { pt } from '../geometry/vec';
import type { LandmarkArray } from '../types';
import { displaceAt, type Deformation2D } from './deformation';

function bilinear(img: ImageDataLike, x: number, y: number, c: number): number {
  const w = img.width, h = img.height;
  x = Math.min(w - 1, Math.max(0, x));
  y = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const d = img.data;
  return (
    d[(y0 * w + x0) * 4 + c] * (1 - fx) * (1 - fy) +
    d[(y0 * w + x1) * 4 + c] * fx * (1 - fy) +
    d[(y1 * w + x0) * 4 + c] * (1 - fx) * fy +
    d[(y1 * w + x1) * 4 + c] * fx * fy
  );
}

export interface CpuWarpResult {
  image: ImageDataLike;
  /** região (x0,y0,x1,y1) efetivamente processada */
  region: [number, number, number, number] | null;
}

export function renderReference(img: ImageDataLike, def: Deformation2D, lm: LandmarkArray, ipd: number, opts: { shading?: boolean } = {}): CpuWarpResult {
  const { width: w, height: h } = img;
  const out: ImageDataLike = { width: w, height: h, data: new Uint8ClampedArray(img.data) };
  const useShade = opts.shading !== false && def.shading.length > 0;
  // região de trabalho: caixa da deformação ∪ elipses de sombreamento
  let rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
  const grow = (x0: number, y0: number, x1: number, y1: number) => {
    rx0 = Math.min(rx0, x0); ry0 = Math.min(ry0, y0); rx1 = Math.max(rx1, x1); ry1 = Math.max(ry1, y1);
  };
  if (def.bbox && def.fields.length) grow(def.bbox[0] - 2, def.bbox[1] - 2, def.bbox[2] + 2, def.bbox[3] + 2);
  if (useShade) for (const b of def.shading) { const r = Math.max(b.rx, b.ry) * 3.2; grow(b.cx - r, b.cy - r, b.cx + r, b.cy + r); }
  if (!isFinite(rx0)) return { image: out, region: null };
  const x0 = Math.max(0, Math.floor(rx0)), y0 = Math.max(0, Math.floor(ry0));
  const x1 = Math.min(w - 1, Math.ceil(rx1)), y1 = Math.min(h - 1, Math.ceil(ry1));

  // luminância suavizada e luminância de referência (para 'fill')
  let L2: Float32Array | null = null;
  const refCache = new Map<string, number>();
  if (useShade && def.shading.some((b) => b.kind === 'fill')) {
    const lum = luminance(img);
    for (let i = 0; i < lum.length; i++) lum[i] /= 255;
    L2 = gaussianBlur(lum, w, h, ipd * 0.03);
  }
  const refLum = (ref: number[]): number => {
    const key = ref.join(',');
    const c = refCache.get(key);
    if (c !== undefined) return c;
    const m = polygonMask(w, h, [ref.map((i) => pt(lm, i))]);
    let s = 0, n = 0;
    for (let i = 0; i < m.length; i++) if (m[i]) { s += L2![i]; n++; }
    const v = n ? s / n : 0.6;
    refCache.set(key, v);
    return v;
  };
  const blobs = def.shading.map((b) => ({ ...b, ang: (b.angle * Math.PI) / 180, refL: b.kind === 'fill' && b.ref && L2 ? refLum(b.ref) : 0 }));

  const u = new Float64Array(2);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // geometria: ponto fixo q = p - u(q)
      let qx = x, qy = y;
      if (def.fields.length) {
        for (let it = 0; it < 4; it++) {
          displaceAt(def, qx, qy, u);
          qx = x - u[0];
          qy = y - u[1];
        }
      }
      const i = (y * w + x) * 4;
      let r = bilinear(img, qx, qy, 0), g = bilinear(img, qx, qy, 1), b = bilinear(img, qx, qy, 2);
      if (useShade) {
        for (const bl of blobs) {
          const dx = qx - bl.cx, dy = qy - bl.cy;
          const ca = Math.cos(bl.ang), sa = Math.sin(bl.ang);
          const px = (ca * dx + sa * dy) / Math.max(1, bl.rx), py = (-sa * dx + ca * dy) / Math.max(1, bl.ry);
          const wgt = Math.exp(-0.5 * (px * px + py * py) * 2.2);
          if (wgt < 1e-4) continue;
          const amt = bl.amount * def.safetyScale;
          if (bl.kind === 'gain') {
            const k = 1 + amt * wgt;
            r *= k; g *= k; b *= k;
          } else if (L2) {
            const add = Math.max(0, bl.refL - L2[Math.min(h - 1, Math.max(0, Math.round(qy))) * w + Math.min(w - 1, Math.max(0, Math.round(qx)))]) * amt * wgt * 255;
            r += add; g += add; b += add;
          }
        }
      }
      out.data[i] = r; out.data[i + 1] = g; out.data[i + 2] = b;
    }
  }
  return { image: out, region: [x0, y0, x1, y1] };
}

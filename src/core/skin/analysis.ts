/**
 * Skin Intelligence — indicadores VISUAIS de pele por zona. Não é diagnóstico.
 *
 * Princípios:
 *  - escalas de filtro proporcionais à distância interpupilar (independem da resolução);
 *  - filtros passa-banda removem o sombreamento da forma 3D (que não é característica da pele);
 *  - máscara de pele exclui olhos, sobrancelhas, lábios, narinas e pixels fora do modelo de cor da pele
 *    (cabelo, óculos, sombras profundas);
 *  - cada indicador tem confiança dependente de resolução, nitidez, iluminação e expressão;
 *  - o módulo NUNCA classifica lesões nem sugere tratamento automático.
 */
import { dec } from '../format';
import { gaussianBlur, polygonMask, type ImageDataLike } from '../geometry/raster';
import { median, pt } from '../geometry/vec';
import {
  BROW_L, BROW_R, EYE_L, EYE_R, FACE_OVAL, LIPS_OUTER, NOSTRILS_L, NOSTRILS_R, REGION_POLYGONS_CENTER, REGION_POLYGONS_R, mirrorList,
} from '../landmarks/anatomy';
import type { LandmarkArray, Vec2 } from '../types';
import type { QualityReport } from '../capture/quality';

export type SkinLevel = 'baixo' | 'moderado' | 'evidente' | 'indisponivel';

export interface SkinZone {
  id: string;
  label: string;
  polygon: Vec2[];
  pixels: number;
}

export interface SkinFinding {
  id: 'pigment' | 'tone' | 'texture' | 'lines' | 'pores' | 'redness' | 'luminosity';
  label: string;
  level: SkinLevel;
  /** valor do indicador (unidade própria, comparável apenas entre fotos semelhantes) */
  value: number | null;
  explanation: string;
  confidence: number;
  /** zonas onde o indicador é mais alto */
  zones: string[];
  /** valor do indicador por zona (id da zona → valor), quando aplicável */
  zoneValues?: Record<string, number>;
  reason?: string;
}

export interface SkinReport {
  findings: SkinFinding[];
  zones: SkinZone[];
  /** centros das manchas aparentes detectadas (px), para o mapa */
  spots: { x: number; y: number; r: number }[];
  /** regiões de vermelhidão aparente (centros), para o mapa */
  rednessPoints: { x: number; y: number }[];
  suggestions: { title: string; detail: string }[];
  disclaimers: string[];
  workingScale: number;
}

function scalePoly(poly: Vec2[], k: number): Vec2[] {
  const c = poly.reduce((a, p) => ({ x: a.x + p.x / poly.length, y: a.y + p.y / poly.length }), { x: 0, y: 0 });
  return poly.map((p) => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k }));
}

/** Reduz a imagem para que a DIP fique ≤ maxIpd px (processamento rápido). */
function downscale(img: ImageDataLike, lm: LandmarkArray, ipd: number, maxIpd: number): { img: ImageDataLike; lm: LandmarkArray; s: number } {
  if (ipd <= maxIpd) return { img, lm, s: 1 };
  const s = maxIpd / ipd;
  const w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s));
  const out = new Uint8ClampedArray(w * h * 4);
  const inv = 1 / s;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // média de caixa (antialias)
      const x0 = Math.floor(x * inv), y0 = Math.floor(y * inv);
      const x1 = Math.min(img.width, Math.floor((x + 1) * inv)), y1 = Math.min(img.height, Math.floor((y + 1) * inv));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < Math.max(y0 + 1, y1); yy++)
        for (let xx = x0; xx < Math.max(x0 + 1, x1); xx++) {
          const k = (yy * img.width + xx) * 4;
          r += img.data[k];
          g += img.data[k + 1];
          b += img.data[k + 2];
          n++;
        }
      const k = (y * w + x) * 4;
      out[k] = r / n;
      out[k + 1] = g / n;
      out[k + 2] = b / n;
      out[k + 3] = 255;
    }
  const lm2 = new Float64Array(lm.length);
  for (let i = 0; i < lm.length; i++) lm2[i] = lm[i] * s;
  return { img: { width: w, height: h, data: out }, lm: lm2, s };
}

/** Remove de uma máscara os componentes conexos menores que minArea (in-place). */
function dropSmallComponents(mask: Uint8Array, w: number, minArea: number): void {
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  const comp: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    comp.length = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      comp.push(k);
      const x = k % w;
      for (const nb of [k - 1, k + 1, k - w, k + w]) {
        if (nb < 0 || nb >= mask.length || seen[nb] || !mask[nb]) continue;
        if ((nb === k - 1 && x === 0) || (nb === k + 1 && x === w - 1)) continue;
        seen[nb] = 1;
        stack.push(nb);
      }
    }
    if (comp.length < minArea) for (const k of comp) mask[k] = 0;
  }
}

/**
 * Máscara de pele (1 = pele). Duas partes:
 *  - geométrica: contorno facial menos olhos, sobrancelhas, lábios e narinas;
 *  - cor: exclui apenas REGIÕES GRANDES fora do modelo de cor da pele (cabelo, armação de óculos).
 *    Regiões pequenas (manchas, linhas, áreas avermelhadas) permanecem — são o que se quer medir.
 */
export function skinMask(img: ImageDataLike, lm: LandmarkArray, Lab?: { L: Float32Array; a: Float32Array; b: Float32Array }, ipd = 100): Uint8Array {
  const { width: w, height: h } = img;
  const P = (idx: number[]) => idx.map((i) => pt(lm, i));
  const m = polygonMask(w, h, [P(FACE_OVAL)]);
  const excl = polygonMask(w, h, [
    scalePoly(P(EYE_R), 1.7), scalePoly(P(EYE_L), 1.7), scalePoly(P(BROW_R), 1.25), scalePoly(P(BROW_L), 1.25),
    scalePoly(P(LIPS_OUTER), 1.12), scalePoly(P(NOSTRILS_R), 1.15), scalePoly(P(NOSTRILS_L), 1.15),
  ]);
  for (let i = 0; i < m.length; i++) if (excl[i]) m[i] = 0;
  if (Lab) {
    const cheeks = polygonMask(w, h, [P(REGION_POLYGONS_R.malar!), P(mirrorList(REGION_POLYGONS_R.malar!))]);
    const Ls: number[] = [], bs: number[] = [];
    for (let i = 0; i < cheeks.length; i += 3) if (cheeks[i]) {
      Ls.push(Lab.L[i]);
      bs.push(Lab.b[i]);
    }
    if (Ls.length > 30) {
      const mL = median(Ls), mb = median(bs);
      const mad = (arr: number[], c: number) => median(arr.map((v) => Math.abs(v - c))) * 1.4826;
      const sL = Math.max(6, mad(Ls, mL)), sb = Math.max(3, mad(bs, mb));
      // vermelhidão (a*) não é critério de exclusão: é um achado a medir
      const out = new Uint8Array(m.length);
      for (let i = 0; i < m.length; i++) {
        if (!m[i]) continue;
        if (Math.hypot((Lab.L[i] - mL) / (sL * 1.6), (Lab.b[i] - mb) / (sb * 1.5)) > 4.2) out[i] = 1;
      }
      dropSmallComponents(out, w, (ipd * 0.1) ** 2 * Math.PI);
      for (let i = 0; i < m.length; i++) if (out[i]) m[i] = 0;
    }
  }
  return m;
}

/** Máscara geométrica erodida combinada com a exclusão de cor (sem erodir buracos pequenos). */
function analysisMask(img: ImageDataLike, lm: LandmarkArray, Lab: { L: Float32Array; a: Float32Array; b: Float32Array }, ipd: number): Uint8Array {
  const { width: w, height: h } = img;
  const geo = erode(skinMask(img, lm, undefined, ipd), w, h, Math.round(ipd * 0.025));
  const col = skinMask(img, lm, Lab, ipd);
  const full = skinMask(img, lm, undefined, ipd);
  for (let i = 0; i < geo.length; i++) if (geo[i] && full[i] && !col[i]) geo[i] = 0;
  return geo;
}

const LIN = new Float32Array(256).map((_, c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
const fLab = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** sRGB → Lab com tabela de linearização (equivalente a rgbToLab, mais rápido). */
function toLab(img: ImageDataLike) {
  const n = img.width * img.height;
  const L = new Float32Array(n), a = new Float32Array(n), b = new Float32Array(n);
  const d = img.data;
  for (let i = 0; i < n; i++) {
    const R = LIN[d[i * 4]], G = LIN[d[i * 4 + 1]], B = LIN[d[i * 4 + 2]];
    const fx = fLab((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
    const fy = fLab(0.2126 * R + 0.7152 * G + 0.0722 * B);
    const fz = fLab((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    L[i] = 116 * fy - 16;
    a[i] = 500 * (fx - fy);
    b[i] = 200 * (fy - fz);
  }
  return { L, a, b };
}

/** Recorta a imagem à caixa do rosto (com margem) — o fundo não interessa à análise de pele. */
function cropToFace(img: ImageDataLike, lm: LandmarkArray, margin: number): { img: ImageDataLike; lm: LandmarkArray; ox: number; oy: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 468; i++) {
    x0 = Math.min(x0, lm[i * 3]);
    y0 = Math.min(y0, lm[i * 3 + 1]);
    x1 = Math.max(x1, lm[i * 3]);
    y1 = Math.max(y1, lm[i * 3 + 1]);
  }
  const mx = (x1 - x0) * margin, my = (y1 - y0) * margin;
  const ox = Math.max(0, Math.floor(x0 - mx)), oy = Math.max(0, Math.floor(y0 - my));
  const ex = Math.min(img.width, Math.ceil(x1 + mx)), ey = Math.min(img.height, Math.ceil(y1 + my));
  const w = Math.max(1, ex - ox), h = Math.max(1, ey - oy);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y + oy) * img.width + ox) * 4, ((y + oy) * img.width + ox + w) * 4), y * w * 4);
  const lm2 = new Float64Array(lm);
  for (let i = 0; i < lm.length / 3; i++) {
    lm2[i * 3] -= ox;
    lm2[i * 3 + 1] -= oy;
  }
  return { img: { width: w, height: h, data }, lm: lm2, ox, oy };
}

/** Erosão binária com raio r (quadrado) — afasta a análise das bordas de olhos, lábios e narinas. */
function erode(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r < 1) return m;
  const tmp = new Uint8Array(m.length), out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x < w; x++) {
      run = m[y * w + x] ? run + 1 : 0;
      tmp[y * w + x] = run;
    }
  }
  // horizontal: pixel mantido se há 2r+1 pixels consecutivos centrados
  const hor = new Uint8Array(m.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const xe = Math.min(w - 1, x + r);
      hor[y * w + x] = tmp[y * w + xe] >= xe - Math.max(0, x - r) + 1 ? 1 : 0;
    }
  for (let x = 0; x < w; x++) {
    let run = 0;
    for (let y = 0; y < h; y++) {
      run = hor[y * w + x] ? run + 1 : 0;
      tmp[y * w + x] = run;
    }
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ye = Math.min(h - 1, y + r);
      out[y * w + x] = tmp[ye * w + x] >= ye - Math.max(0, y - r) + 1 ? 1 : 0;
    }
  return out;
}

interface ZoneDef {
  id: string;
  label: string;
  poly: number[];
}

const CHEEK_R_POLY = [...REGION_POLYGONS_R.malar!.slice(0, 7), ...REGION_POLYGONS_R.cheek!.slice(2, 8)];

const ZONES: ZoneDef[] = [
  { id: 'forehead', label: 'Testa', poly: REGION_POLYGONS_CENTER.forehead! },
  { id: 'glabella', label: 'Glabela', poly: REGION_POLYGONS_CENTER.glabella! },
  { id: 'cheekR', label: 'Bochecha direita', poly: CHEEK_R_POLY },
  { id: 'cheekL', label: 'Bochecha esquerda', poly: mirrorList(CHEEK_R_POLY) },
  { id: 'nose', label: 'Nariz', poly: REGION_POLYGONS_CENTER.nose! },
  { id: 'chin', label: 'Queixo', poly: REGION_POLYGONS_CENTER.chin! },
  { id: 'perioral', label: 'Região perioral', poly: REGION_POLYGONS_CENTER.perioral! },
  { id: 'underEyeR', label: 'Abaixo do olho direito', poly: REGION_POLYGONS_R.infraorbital! },
  { id: 'underEyeL', label: 'Abaixo do olho esquerdo', poly: mirrorList(REGION_POLYGONS_R.infraorbital!) },
  { id: 'crowR', label: 'Canto externo do olho direito', poly: REGION_POLYGONS_R.orbital! },
  { id: 'crowL', label: 'Canto externo do olho esquerdo', poly: mirrorList(REGION_POLYGONS_R.orbital!) },
];

function levelOf(v: number, t1: number, t2: number): SkinLevel {
  return v < t1 ? 'baixo' : v < t2 ? 'moderado' : 'evidente';
}

/**
 * Medida de crista escura (linha) por autovalores da Hessiana, normalizada pela escala:
 * linhas são alongadas (λ_max ≫ |λ_min|); poros e manchas, aproximadamente circulares, não pontuam.
 */
function ridgeMap(L: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const G = gaussianBlur(L, w, h, sigma);
  const R = new Float32Array(w * h);
  const s2 = sigma * sigma;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x;
      const lxx = G[k + 1] - 2 * G[k] + G[k - 1];
      const lyy = G[k + w] - 2 * G[k] + G[k - w];
      const lxy = (G[k + w + 1] - G[k + w - 1] - G[k - w + 1] + G[k - w - 1]) / 4;
      const m = (lxx + lyy) / 2;
      const d = Math.sqrt(((lxx - lyy) / 2) ** 2 + lxy * lxy);
      const lmax = m + d, lmin = m - d;
      R[k] = Math.max(0, lmax - Math.abs(lmin)) * s2;
    }
  return R;
}

/** Componentes conexos simples (4-vizinhança). Retorna {area, cx, cy}. */
function components(mask: Uint8Array, w: number, minArea: number, maxArea: number) {
  const seen = new Uint8Array(mask.length);
  const out: { area: number; cx: number; cy: number }[] = [];
  const stack: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    let area = 0, sx = 0, sy = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % w, y = (k / w) | 0;
      area++;
      sx += x;
      sy += y;
      if (area > maxArea * 4) continue;
      for (const nb of [k - 1, k + 1, k - w, k + w]) {
        if (nb < 0 || nb >= mask.length || seen[nb] || !mask[nb]) continue;
        if ((nb === k - 1 && x === 0) || (nb === k + 1 && x === w - 1)) continue;
        seen[nb] = 1;
        stack.push(nb);
      }
    }
    if (area >= minArea && area <= maxArea) out.push({ area, cx: sx / area, cy: sy / area });
  }
  return out;
}

export function analyzeSkin(
  image: ImageDataLike,
  landmarks: LandmarkArray,
  quality: Pick<QualityReport, 'checks' | 'lighting' | 'expressionFlags' | 'measurable' | 'ipdPx'>,
): SkinReport {
  const disclaimers = [
    'Indicadores visuais calculados a partir da foto — não são diagnóstico médico.',
    'Iluminação, câmera, maquiagem e filtros alteram fortemente estes indicadores; compare apenas fotos feitas nas mesmas condições.',
    'O Aesthetic não avalia lesões. Procure um(a) dermatologista diante de pintas ou manchas que mudam de cor, tamanho ou forma, sangram, coçam ou não cicatrizam.',
  ];
  const ipd0 = quality.ipdPx;
  const empty = (reason: string): SkinReport => ({
    findings: (['pigment', 'tone', 'texture', 'lines', 'pores', 'redness', 'luminosity'] as const).map((id) => ({
      id, label: LABEL[id], level: 'indisponivel', value: null, explanation: EXPLAIN[id], confidence: 0, zones: [], reason,
    })),
    zones: [], spots: [], rednessPoints: [], suggestions: [], disclaimers, workingScale: 1,
  });
  if (!quality.measurable) return empty('Imagem reprovada no controle de qualidade.');
  const crop = cropToFace(image, landmarks, 0.08);
  const { img, lm, s } = downscale(crop.img, crop.lm, ipd0, 220);
  const ipd = ipd0 * s;
  const { width: w, height: h } = img;
  const Lab = toLab(img);
  const mask = analysisMask(img, lm, Lab, ipd);
  const sharpOk = quality.checks.find((c) => c.id === 'sharpness')?.status === 'ok';
  const lightOk = quality.checks.find((c) => c.id === 'lighting')?.status === 'ok';
  const baseConf = (sharpOk ? 1 : 0.6) * (lightOk ? 1 : 0.6) * (0.5 + 0.5 * Math.min(1, (quality.lighting.balance - 0.6) / 0.3));
  const resFactor = Math.min(1, Math.max(0, (ipd - 60) / 100));

  // bandas de frequência (escalas proporcionais à DIP)
  const L = Lab.L;
  const b1 = gaussianBlur(L, w, h, Math.max(0.6, ipd * 0.006));
  const b2 = gaussianBlur(L, w, h, ipd * 0.03);
  const b3 = gaussianBlur(L, w, h, ipd * 0.07);
  const aBlur = gaussianBlur(Lab.a, w, h, ipd * 0.03);
  const aLarge = gaussianBlur(Lab.a, w, h, ipd * 0.25);

  const Z = ZONES.map((z) => ({ ...z, m: polygonMask(w, h, [z.poly.map((i) => pt(lm, i))]) }));
  for (const z of Z) for (let i = 0; i < z.m.length; i++) if (!mask[i]) z.m[i] = 0;
  const zoneStat = (z: (typeof Z)[number], f: (i: number) => number) => {
    let sum = 0, n = 0;
    for (let i = 0; i < z.m.length; i++) if (z.m[i]) {
      sum += f(i);
      n++;
    }
    return n ? sum / n : NaN;
  };
  const zonePixels = Z.map((z) => z.m.reduce((acc, v) => acc + v, 0));
  const valid = Z.filter((_, k) => zonePixels[k] > (ipd * 0.05) ** 2);

  const findings: SkinFinding[] = [];
  const exprLines = quality.expressionFlags.filter((f) => ['smile', 'frown', 'browRaise', 'squint'].includes(f.id));

  // 1. manchas pigmentares aparentes: escuras na banda média, mais "marrons" (b* local elevado)
  const spotMask = new Uint8Array(w * h);
  const bands: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) bands.push(b1[i] - b3[i]);
  const madBand = median(bands.map((v) => Math.abs(v))) * 1.4826 || 1;
  const thr = -Math.max(3, 2.8 * madBand);
  // escurecimento explicado por vermelhidão (a* local elevado) não é pigmento
  for (let i = 0; i < mask.length; i++) if (mask[i] && b1[i] - b3[i] < thr && aBlur[i] - aLarge[i] < 3) spotMask[i] = 1;
  const rmin = Math.max(2, (ipd * 0.008) ** 2 * Math.PI);
  const rmax = (ipd * 0.07) ** 2 * Math.PI;
  const comps = components(spotMask, w, rmin, rmax);
  const skinArea = mask.reduce((acc, v) => acc + v, 0) || 1;
  const spotDensity = (comps.length / skinArea) * (ipd * ipd); // manchas por DIP²
  const spotZones = valid
    .map((z) => ({ z, n: comps.filter((c) => z.m[Math.round(c.cy) * w + Math.round(c.cx)]).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map((x) => x.z.label);
  findings.push({
    id: 'pigment', label: LABEL.pigment, value: spotDensity, level: resFactor < 0.2 ? 'indisponivel' : levelOf(spotDensity, 4, 12),
    explanation: EXPLAIN.pigment, confidence: baseConf * resFactor * 0.8, zones: spotZones,
    reason: resFactor < 0.2 ? 'Resolução do rosto insuficiente para identificar manchas pequenas.' : undefined,
  });

  // 2. uniformidade de tom (mosqueamento de luminância e cor, sem o sombreamento 3D)
  const toneZones = valid.filter((z) => ['cheekR', 'cheekL', 'forehead', 'chin'].includes(z.id));
  const toneVals = toneZones.map((z) => zoneStat(z, (i) => (b2[i] - b3[i]) ** 2));
  const chromaVals = toneZones.map((z) => zoneStat(z, (i) => (aBlur[i] - aLarge[i]) ** 2));
  const tone = Math.sqrt(median(toneVals)) + 0.7 * Math.sqrt(median(chromaVals));
  findings.push({
    id: 'tone', label: LABEL.tone, value: tone, level: levelOf(tone, 5.5, 8), explanation: EXPLAIN.tone, confidence: baseConf * 0.7,
    zones: toneZones.map((z, k) => ({ z, v: toneVals[k] })).sort((a, b) => b.v - a.v).slice(0, 2).map((x) => x.z.label),
  });

  // 3. textura (alta frequência) — exige resolução
  const texZones = valid.filter((z) => ['cheekR', 'cheekL', 'forehead', 'chin'].includes(z.id));
  const texVals = texZones.map((z) => Math.sqrt(zoneStat(z, (i) => (L[i] - b1[i]) ** 2)));
  const tex = median(texVals);
  const texRes = Math.min(1, Math.max(0, (ipd - 90) / 80));
  findings.push({
    id: 'texture', label: LABEL.texture, value: texRes > 0 ? tex : null, level: texRes <= 0 ? 'indisponivel' : levelOf(tex, 1.4, 2.4),
    explanation: EXPLAIN.texture, confidence: baseConf * texRes * (sharpOk ? 1 : 0.4) * 0.7,
    zones: texZones.map((z, k) => ({ z, v: texVals[k] })).sort((a, b) => b.v - a.v).slice(0, 2).map((x) => x.z.label),
    reason: texRes <= 0 ? 'Resolução insuficiente para avaliar textura (aproxime a câmera ou use foto de maior resolução).' : undefined,
  });

  // 4. poros aparentes: pequenos pontos escuros (nariz e bochechas) — exige resolução alta
  const poreRes = Math.min(1, Math.max(0, (ipd - 140) / 60));
  let poreDensity: number | null = null;
  if (poreRes > 0) {
    const pm = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) if (mask[i] && L[i] - b1[i] < -Math.max(2.5, 2.2 * madBand)) pm[i] = 1;
    const pc = components(pm, w, 1, Math.max(4, (ipd * 0.006) ** 2 * Math.PI));
    const poreZones = valid.filter((z) => ['nose', 'cheekR', 'cheekL'].includes(z.id));
    const area = poreZones.reduce((acc, z) => acc + zonePixels[Z.indexOf(z)], 0) || 1;
    poreDensity = (pc.filter((c) => poreZones.some((z) => z.m[Math.round(c.cy) * w + Math.round(c.cx)])).length / area) * (ipd * 0.1) ** 2;
  }
  findings.push({
    id: 'pores', label: LABEL.pores, value: poreDensity, level: poreDensity === null ? 'indisponivel' : levelOf(poreDensity, 0.6, 1.5),
    explanation: EXPLAIN.pores, confidence: baseConf * poreRes * (sharpOk ? 0.8 : 0.3), zones: poreDensity !== null ? ['Nariz', 'Bochechas'] : [],
    reason: poreDensity === null ? 'Poros só são avaliáveis com o rosto em alta resolução (distância interpupilar acima de ~140 px).' : undefined,
  });

  // 5. linhas e rugas aparentes: cristas escuras alongadas (Hessiana) em duas escalas, nas zonas típicas
  const r1 = ridgeMap(L, w, h, Math.max(0.8, ipd * 0.008));
  const r2 = ridgeMap(L, w, h, ipd * 0.02);
  const ridge = new Float32Array(w * h);
  for (let i = 0; i < ridge.length; i++) ridge[i] = Math.max(r1[i], r2[i]);
  const rs: number[] = [];
  for (let i = 0; i < mask.length; i += 3) if (mask[i]) rs.push(ridge[i]);
  const rNoise = 2 * median(rs);
  const lineZones = valid.filter((z) => ['forehead', 'glabella', 'crowR', 'crowL', 'underEyeR', 'underEyeL', 'perioral'].includes(z.id));
  const lineVals = lineZones.map((z) => zoneStat(z, (i) => Math.max(0, ridge[i] - rNoise)));
  const lines = lineVals.length ? median(lineVals) + 0.5 * Math.max(...lineVals) : 0;
  findings.push({
    id: 'lines', label: LABEL.lines, value: lines, level: levelOf(lines, 0.35, 0.8),
    zoneValues: Object.fromEntries(lineZones.map((z, k) => [z.id, lineVals[k]])),
    explanation: EXPLAIN.lines + (exprLines.length ? ' Atenção: a expressão na foto (' + exprLines.map((f) => f.label.toLowerCase()).join(', ') + ') acentua linhas dinâmicas.' : ''),
    confidence: baseConf * resFactor * (exprLines.length ? 0.5 : 0.8) * (sharpOk ? 1 : 0.5),
    zones: lineZones.map((z, k) => ({ z, v: lineVals[k] })).sort((a, b) => b.v - a.v).slice(0, 3).map((x) => x.z.label),
  });

  // 6. vermelhidão aparente
  const aVals: number[] = [];
  for (let i = 0; i < mask.length; i += 2) if (mask[i]) aVals.push(aBlur[i]);
  const aMed = median(aVals);
  const aMad = Math.max(2, median(aVals.map((v) => Math.abs(v - aMed))) * 1.4826);
  const redMask = new Uint8Array(w * h);
  let redCount = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] && aBlur[i] > aMed + Math.max(5, 2.5 * aMad)) {
    redMask[i] = 1;
    redCount++;
  }
  const redFrac = redCount / skinArea;
  const redComps = components(redMask, w, (ipd * 0.02) ** 2, Infinity);
  findings.push({
    id: 'redness', label: LABEL.redness, value: redFrac * 100 + Math.max(0, aMed - 14) * 0.5, level: levelOf(redFrac * 100 + Math.max(0, aMed - 14) * 0.5, 4, 10),
    explanation: EXPLAIN.redness, confidence: baseConf * 0.6,
    zones: valid.map((z) => ({ z, v: zoneStat(z, (i) => aBlur[i]) })).sort((a, b) => b.v - a.v).slice(0, 2).map((x) => x.z.label),
  });

  // 7. luminosidade: diferença entre lados e brilho especular
  const cheekR = Z.find((z) => z.id === 'cheekR')!, cheekL = Z.find((z) => z.id === 'cheekL')!;
  const lr = zoneStat(cheekR, (i) => b3[i]), ll = zoneStat(cheekL, (i) => b3[i]);
  let spec = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] && L[i] > 88 && Math.hypot(Lab.a[i], Lab.b[i]) < 12) spec++;
  const lumDiff = Math.abs(lr - ll);
  findings.push({
    id: 'luminosity', label: LABEL.luminosity, value: lumDiff, level: levelOf(lumDiff, 6, 12),
    explanation: `${EXPLAIN.luminosity} Brilho especular em ${dec((100 * spec) / skinArea, 1)}% da pele.`,
    confidence: 0.4 * baseConf, zones: lr < ll ? ['Bochecha direita (mais escura)'] : ['Bochecha esquerda (mais escura)'],
  });

  const suggestions = buildSuggestions(findings);
  return {
    findings,
    zones: Z.map((z, k) => ({ id: z.id, label: z.label, polygon: z.poly.map((i) => ({ x: landmarks[i * 3], y: landmarks[i * 3 + 1] })), pixels: zonePixels[k] })),
    spots: comps.map((c) => ({ x: c.cx / s + crop.ox, y: c.cy / s + crop.oy, r: Math.sqrt(c.area / Math.PI) / s })),
    rednessPoints: redComps.slice(0, 60).map((c) => ({ x: c.cx / s + crop.ox, y: c.cy / s + crop.oy })),
    suggestions,
    disclaimers,
    workingScale: s,
  };
}

const LABEL: Record<SkinFinding['id'], string> = {
  pigment: 'Manchas pigmentares aparentes',
  tone: 'Uniformidade de tom',
  texture: 'Textura irregular',
  lines: 'Linhas e rugas aparentes',
  pores: 'Aparência de poros',
  redness: 'Vermelhidão aparente',
  luminosity: 'Diferenças de luminosidade',
};

const EXPLAIN: Record<SkinFinding['id'], string> = {
  pigment: 'Pequenas áreas localmente mais escuras que a pele ao redor (densidade por área). Podem ser sardas, lentigos, melasma, marcas pós-inflamatórias ou pintas — a foto não diferencia.',
  tone: 'Variação de luminância e cor em escala média, sem o sombreamento da forma do rosto. Valores maiores = tom menos uniforme.',
  texture: 'Energia de detalhes finos na pele. Valores maiores sugerem superfície mais irregular — também aumentam com nitidez e luz rasante.',
  lines: 'Linhas finas escuras nas zonas típicas (testa, glabela, cantos dos olhos, perioral). Não distingue linhas de expressão de rugas estáticas.',
  pores: 'Densidade de pequenos pontos escuros no nariz e bochechas.',
  redness: 'Proporção de pele com componente avermelhado acima do habitual da própria pessoa.',
  luminosity: 'Diferença de luminosidade entre os lados do rosto — geralmente causada pela iluminação da foto.',
};

function buildSuggestions(f: SkinFinding[]): { title: string; detail: string }[] {
  const get = (id: SkinFinding['id']) => f.find((x) => x.id === id)!;
  const out: { title: string; detail: string }[] = [
    { title: 'Fotoproteção diária', detail: 'Base de qualquer estratégia para manchas, tom e envelhecimento da pele.' },
  ];
  const high = (id: SkinFinding['id']) => ['moderado', 'evidente'].includes(get(id).level) && get(id).confidence >= 0.2;
  if (high('pigment') || high('tone'))
    out.push({
      title: 'Avaliação dermatológica das manchas',
      detail:
        'O tratamento depende do tipo (melasma, lentigos solares, hiperpigmentação pós-inflamatória). Tratamentos tópicos, peelings e lasers podem ser opções — laser apenas para indicações apropriadas, pois pode piorar algumas manchas como o melasma.',
    });
  if (high('redness'))
    out.push({ title: 'Investigar a vermelhidão', detail: 'Pode estar ligada a rosácea, sensibilidade ou dermatites. Tecnologias vasculares (ex.: luz intensa pulsada, laser vascular) só após diagnóstico.' });
  if (high('texture') || high('pores'))
    out.push({ title: 'Textura e poros', detail: 'Rotina de cuidados orientada; peelings, microagulhamento ou lasers fracionados podem ser discutidos considerando o fototipo e o risco de manchas.' });
  if (high('lines'))
    out.push({ title: 'Linhas e rugas', detail: 'Retinoides tópicos sob orientação, toxina botulínica para linhas dinâmicas e procedimentos de rejuvenescimento para linhas estáticas — conforme avaliação profissional.' });
  out.push({ title: 'Lesões suspeitas', detail: 'Qualquer pinta ou mancha que mude, sangre, coce ou não cicatrize deve ser avaliada por dermatologista. O Aesthetic não avalia lesões.' });
  return out;
}

/**
 * Métricas de superfície baseadas em luminância (sombras de olheira, sulco nasolabial e definição do
 * contorno mandibular). DEPENDEM DA ILUMINAÇÃO: são sempre 'estimated' e a confiança cai com luz desigual.
 */
import { luminance, maskedStats, polygonMask, sampleBilinear, type ImageDataLike } from '../geometry/raster';
import { clamp, pt } from '../geometry/vec';
import { JAW_L, JAW_R, REGION_POLYGONS_R, mirrorList } from '../landmarks/anatomy';
import type { LandmarkArray } from '../types';
import type { QualityReport } from '../capture/quality';
import type { FaceFrame } from './faceFrame';
import type { Measurement } from './measurements';

const poly = (lm: LandmarkArray, idx: number[]) => idx.map((i) => pt(lm, i));

function ratioBetween(lum: Float32Array, w: number, h: number, lm: LandmarkArray, a: number[], b: number[]) {
  const side = (A: number[], B: number[]) => {
    const ma = maskedStats(lum, polygonMask(w, h, [poly(lm, A)]));
    const mb = maskedStats(lum, polygonMask(w, h, [poly(lm, B)]));
    return ma.mean / mb.mean;
  };
  const r = side(a, b), l = side(mirrorList(a), mirrorList(b));
  return { mean: (r + l) / 2, r, l };
}

export function surfaceMeasurements(
  img: ImageDataLike,
  lm: LandmarkArray,
  frame: FaceFrame,
  quality: Pick<QualityReport, 'lighting' | 'measurable' | 'regionFactor'>,
): Measurement[] {
  const { width: w, height: h } = img;
  const lum = luminance(img);
  const lightConf = clamp((quality.lighting.balance - 0.6) / 0.35, 0, 1) * (quality.lighting.clippedHigh < 0.02 ? 1 : 0.6);
  const base = { view: 'frontal' as const, provenance: 'estimated' as const, mm: null, overlay: { segments: [], points: [] } };
  const out: Measurement[] = [];
  const unavailable = !quality.measurable;

  const io = ratioBetween(lum, w, h, lm, REGION_POLYGONS_R.infraorbital!, REGION_POLYGONS_R.malar!);
  out.push({
    ...base,
    id: 'infraorbitalShadow',
    label: 'Sombra infraorbital aparente',
    group: 'surface',
    region: 'infraorbital',
    unit: 'ratio',
    description:
      'Luminância média da região abaixo dos olhos dividida pela da região malar (1 = sem diferença; valores menores = área mais escura). Depende fortemente da iluminação e da pigmentação; não distingue sombra de volume de pigmentação.',
    value: unavailable ? null : io.mean,
    uncertainty: Math.abs(io.r - io.l) / 2 + 0.02,
    confidence: unavailable ? 0 : 0.55 * lightConf * (quality.regionFactor.infraorbital ?? 1),
    landmarks: REGION_POLYGONS_R.infraorbital!,
  });
  const nl = ratioBetween(lum, w, h, lm, REGION_POLYGONS_R.nasolabial!, REGION_POLYGONS_R.cheek!);
  out.push({
    ...base,
    id: 'nasolabialShadow',
    label: 'Sombra do sulco nasolabial aparente',
    group: 'surface',
    region: 'nasolabial',
    unit: 'ratio',
    description:
      'Luminância da faixa nasolabial dividida pela da bochecha adjacente. Valores menores sugerem sulco mais marcado — mas sorriso e luz lateral alteram muito este valor.',
    value: unavailable ? null : nl.mean,
    uncertainty: Math.abs(nl.r - nl.l) / 2 + 0.02,
    confidence: unavailable ? 0 : 0.5 * lightConf * (quality.regionFactor.nasolabial ?? 1),
    landmarks: REGION_POLYGONS_R.nasolabial!,
  });
  // definição do contorno mandibular: contraste de luminância através da borda
  const off = 0.07 * frame.ipd;
  let acc = 0, n = 0;
  for (const chain of [JAW_R, JAW_L]) {
    for (let k = 3; k < chain.length - 2; k++) {
      const p = pt(lm, chain[k]);
      const a = pt(lm, chain[k - 1]), b = pt(lm, chain[k + 1]);
      let nx = -(b.y - a.y), ny = b.x - a.x;
      const L = Math.hypot(nx, ny) || 1;
      nx /= L;
      ny /= L;
      // normal apontando para fora do rosto: oposta ao centro facial
      if ((p.x - frame.origin.x) * nx + (p.y - frame.origin.y) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const inside = sampleBilinear(lum, w, h, p.x - nx * off, p.y - ny * off);
      const outside = sampleBilinear(lum, w, h, p.x + nx * off, p.y + ny * off);
      acc += Math.abs(inside - outside) / Math.max(30, inside);
      n++;
    }
  }
  out.push({
    ...base,
    id: 'jawlineContrast',
    label: 'Definição aparente do contorno mandibular',
    group: 'surface',
    region: 'jaw',
    unit: 'ratio',
    description:
      'Contraste de luminância através da borda da mandíbula (0 = borda indistinta). Depende de luz, fundo, cabelo e roupa: use apenas como indicador qualitativo.',
    value: unavailable ? null : acc / n,
    uncertainty: 0.05,
    confidence: unavailable ? 0 : 0.35 * lightConf,
    landmarks: [...JAW_R, ...JAW_L],
  });
  // regiões bloqueadas por expressão: sem valor (nunca inventar)
  return out.map((m) => {
    if (m.value !== null && (quality.regionFactor[m.region] ?? 1) === 0) {
      return { ...m, value: null, provenance: 'unavailable' as const, confidence: 0, reason: 'Expressão facial compromete esta região. Repita com expressão neutra.' };
    }
    if (unavailable) return { ...m, provenance: 'unavailable' as const, reason: 'Imagem reprovada no controle de qualidade.' };
    return m;
  });
}

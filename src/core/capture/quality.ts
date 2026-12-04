/**
 * Avaliação de qualidade de captura. Decide se a imagem permite medição confiável e, se não permitir,
 * explica o motivo — o app NÃO mede imagens reprovadas (pede nova captura).
 */
import { polygonMask, luminance, sampleBilinear, maskedStats, type ImageDataLike } from '../geometry/raster';
import { pt } from '../geometry/vec';
import { FACE_OVAL, LM, REGION_POLYGONS_R, mirrorList, type RegionId } from '../landmarks/anatomy';
import type { FaceDetection, HeadPose, ViewId } from '../types';
import { VIEW_LABEL, VIEW_YAW_WINDOWS, classifyView } from './pose';

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface QualityCheck {
  id: 'faceCount' | 'size' | 'framing' | 'pose' | 'lighting' | 'balance' | 'sharpness' | 'expression' | 'perspective';
  label: string;
  status: CheckStatus;
  detail: string;
  value?: number;
}

export interface ExpressionFlag {
  id: string;
  label: string;
  score: number;
  status: CheckStatus;
  /** regiões afetadas e sensibilidade (0..1) de cada uma a esta expressão */
  regions: RegionId[];
  weights: Partial<Record<RegionId, number>>;
}

export interface QualityReport {
  checks: QualityCheck[];
  overall: CheckStatus;
  /** false → não medir; solicitar nova captura */
  measurable: boolean;
  view: ViewId | null;
  expressionFlags: ExpressionFlag[];
  /** fator multiplicativo de confiança por região (0 = região não mensurável nesta imagem) */
  regionFactor: Partial<Record<RegionId, number>>;
  lighting: { meanL: number; clippedHigh: number; clippedLow: number; balance: number };
  sharpness: number;
  ipdPx: number;
  /** estimativa de distância câmera-rosto (cm) a partir da matriz; null se indisponível */
  distanceCm: number | null;
}

interface ExprRule {
  id: string;
  label: string;
  keys: string[];
  warn: number;
  fail: number | null;
  /** sensibilidade de cada região (1 = medida inviável com a expressão forte) */
  weights: Partial<Record<RegionId, number>>;
}

const EXPRESSION_RULES: ExprRule[] = [
  { id: 'smile', label: 'Sorriso', keys: ['mouthSmileLeft', 'mouthSmileRight'], warn: 0.25, fail: 0.5,
    weights: { lips: 1, perioral: 1, nasolabial: 1, cheek: 0.6, infraorbital: 0.6, malar: 0.35, chin: 0.3, nose: 0.3, orbital: 0.25 } },
  { id: 'jawOpen', label: 'Boca aberta', keys: ['jawOpen'], warn: 0.12, fail: 0.25,
    weights: { lips: 1, perioral: 1, chin: 1, jaw: 0.7, face: 0.6, cheek: 0.3 } },
  { id: 'blink', label: 'Olhos fechados/piscando', keys: ['eyeBlinkLeft', 'eyeBlinkRight'], warn: 0.4, fail: 0.6,
    weights: { orbital: 1, infraorbital: 0.6, brows: 0.3 } },
  { id: 'squint', label: 'Olhos semicerrados', keys: ['eyeSquintLeft', 'eyeSquintRight'], warn: 0.7, fail: null,
    weights: { orbital: 0.7, infraorbital: 0.6 } },
  { id: 'browRaise', label: 'Sobrancelhas elevadas', keys: ['browInnerUp', 'browOuterUpLeft', 'browOuterUpRight'], warn: 0.5, fail: 0.8,
    weights: { brows: 1, forehead: 0.9, glabella: 0.8, orbital: 0.4 } },
  { id: 'frown', label: 'Testa franzida', keys: ['browDownLeft', 'browDownRight'], warn: 0.85, fail: null,
    weights: { brows: 0.7, glabella: 0.8, forehead: 0.4 } },
  { id: 'pucker', label: 'Lábios contraídos', keys: ['mouthPucker', 'mouthFunnel'], warn: 0.45, fail: 0.7,
    weights: { lips: 1, perioral: 1, nasolabial: 0.4 } },
  { id: 'cheekPuff', label: 'Bochechas infladas', keys: ['cheekPuff'], warn: 0.35, fail: 0.6,
    weights: { cheek: 1, nasolabial: 1, malar: 0.4, jaw: 0.4 } },
];

/** Fator de confiança de uma região sob uma expressão: forte (fail) remove (1-peso); moderada reduz 40% do peso. */
export function expressionFactor(status: CheckStatus, weight: number): number {
  if (status === 'fail') return 1 - weight;
  if (status === 'warn') return 1 - 0.4 * weight;
  return 1;
}

export function assessExpression(blend: Record<string, number>): ExpressionFlag[] {
  const flags: ExpressionFlag[] = [];
  for (const r of EXPRESSION_RULES) {
    const score = Math.max(0, ...r.keys.map((k) => blend[k] ?? 0));
    let status: CheckStatus = 'ok';
    if (r.fail !== null && score >= r.fail) status = 'fail';
    else if (score >= r.warn) status = 'warn';
    if (status !== 'ok') flags.push({ id: r.id, label: r.label, score, status, regions: Object.keys(r.weights) as RegionId[], weights: r.weights });
  }
  return flags;
}

/** Polígonos em px. */
export function polyPx(lm: Float64Array, idx: readonly number[]) {
  return idx.map((i) => pt(lm, i));
}

/**
 * Nitidez normalizada pela escala do rosto: a região central do rosto é reamostrada para uma escala
 * canônica (DIP = 100 px) e mede-se a variância do laplaciano. Independe da resolução da foto,
 * desde que o rosto tenha resolução suficiente (verificada à parte).
 */
export function faceSharpness(lum: Float32Array, w: number, h: number, lm: Float64Array): number {
  const r = pt(lm, LM.rIris), l = pt(lm, LM.lIris);
  const ipd = Math.hypot(l.x - r.x, l.y - r.y);
  if (ipd < 5) return 0;
  const ux = (l.x - r.x) / ipd, uy = (l.y - r.y) / ipd; // horizontal do rosto
  const vx = -uy, vy = ux; // vertical
  const step = ipd / 100;
  const cx = (r.x + l.x) / 2, cy = (r.y + l.y) / 2;
  // janela: 130 x 120 px canônicos, dos olhos até o lábio superior
  const W = 130, H = 120;
  const g = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const a = (i - W / 2) * step, b = (j - 25) * step;
      g[j * W + i] = sampleBilinear(lum, w, h, cx + ux * a + vx * b, cy + uy * a + vy * b);
    }
  }
  let s = 0, s2 = 0, n = 0;
  for (let j = 1; j < H - 1; j++) {
    for (let i = 1; i < W - 1; i++) {
      const k = j * W + i;
      const lap = 4 * g[k] - g[k - 1] - g[k + 1] - g[k - W] - g[k + W];
      s += lap;
      s2 += lap * lap;
      n++;
    }
  }
  const m = s / n;
  return s2 / n - m * m;
}

export const SHARPNESS_THRESHOLDS = { fail: 12, warn: 30 };

export interface QualityInput {
  detection: FaceDetection;
  pose: HeadPose;
  image: ImageDataLike;
  targetView?: ViewId;
}

export function assessQuality({ detection, pose, image, targetView }: QualityInput): QualityReport {
  const checks: QualityCheck[] = [];
  const lm = detection.landmarks;
  const { width: w, height: h } = image;

  // 1. número de rostos
  checks.push(
    detection.faceCount === 1
      ? { id: 'faceCount', label: 'Um único rosto', status: 'ok', detail: 'Um rosto detectado.' }
      : {
          id: 'faceCount',
          label: 'Um único rosto',
          status: 'fail',
          detail: `${detection.faceCount} rostos detectados. Por privacidade, o Aesthetic analisa apenas fotos com uma única pessoa.`,
        },
  );

  // 2. resolução / distância
  const ipd = Math.hypot(lm[LM.lIris * 3] - lm[LM.rIris * 3], lm[LM.lIris * 3 + 1] - lm[LM.rIris * 3 + 1]);
  const yawAbs = Math.abs(pose.yaw);
  // em vistas giradas a DIP projetada encolhe; corrige pelo cosseno para avaliar resolução
  const ipdFrontalEq = ipd / Math.max(0.25, Math.cos((Math.min(yawAbs, 75) * Math.PI) / 180));
  checks.push({
    id: 'size',
    label: 'Resolução do rosto',
    status: ipdFrontalEq < 45 ? 'fail' : ipdFrontalEq < 75 ? 'warn' : 'ok',
    detail:
      ipdFrontalEq < 45
        ? 'Rosto muito pequeno ou distante para medir com confiabilidade. Aproxime-se ou use uma foto de maior resolução.'
        : ipdFrontalEq < 75
          ? 'Resolução do rosto limitada: as medidas terão menor precisão.'
          : 'Resolução adequada.',
    value: ipdFrontalEq,
  });

  // 3. enquadramento
  let outside = 0;
  const mx = 0.01 * w, my = 0.01 * h;
  for (let i = 0; i < 468; i++) {
    const x = lm[i * 3], y = lm[i * 3 + 1];
    if (x < mx || x > w - mx || y < my || y > h - my) outside++;
  }
  checks.push({
    id: 'framing',
    label: 'Enquadramento',
    status: outside > 10 ? 'fail' : outside > 0 ? 'warn' : 'ok',
    detail: outside > 0 ? 'Parte do rosto está fora ou muito próxima da borda da imagem.' : 'Rosto inteiro dentro do quadro.',
    value: outside,
  });

  // 4. pose
  const detectedView = classifyView(pose);
  const view = targetView ?? detectedView;
  let poseStatus: CheckStatus = 'ok';
  let poseDetail = `Orientação: giro ${pose.yaw.toFixed(0)}°, inclinação ${pose.pitch.toFixed(0)}°, rotação ${pose.roll.toFixed(0)}°.`;
  if (!view) {
    poseStatus = 'fail';
    poseDetail += ' O ângulo não corresponde a nenhuma das vistas padronizadas.';
  } else {
    const win = VIEW_YAW_WINDOWS[view];
    if (pose.yaw < win.min || pose.yaw > win.max) {
      poseStatus = 'fail';
      poseDetail += ` Para a vista ${VIEW_LABEL[view]}, o giro deve ficar entre ${win.min}° e ${win.max}°.`;
    } else if (Math.abs(pose.pitch) > 25) {
      poseStatus = 'fail';
      poseDetail += ' Cabeça muito inclinada para cima/baixo — nivele o queixo.';
    } else if (Math.abs(pose.pitch) > 15 || Math.abs(pose.roll) > 10) {
      poseStatus = 'warn';
      poseDetail += ' Leve inclinação: medidas verticais terão confiança reduzida.';
    }
  }
  checks.push({ id: 'pose', label: 'Orientação da cabeça', status: poseStatus, detail: poseDetail });

  // 5. iluminação (dentro do contorno facial)
  const lum = luminance(image);
  const faceMask = polygonMask(w, h, [polyPx(lm, FACE_OVAL)]);
  const st = maskedStats(lum, faceMask);
  let hi = 0, lo = 0;
  for (let i = 0; i < lum.length; i++) {
    if (!faceMask[i]) continue;
    if (lum[i] >= 250) hi++;
    else if (lum[i] <= 10) lo++;
  }
  const clippedHigh = st.count ? hi / st.count : 0;
  const clippedLow = st.count ? lo / st.count : 0;
  let lightStatus: CheckStatus = 'ok';
  let lightDetail = 'Iluminação adequada.';
  if (st.mean < 55 || st.mean > 225 || clippedHigh > 0.08 || clippedLow > 0.08) {
    lightStatus = 'fail';
    lightDetail = st.mean < 55 ? 'Rosto muito escuro.' : st.mean > 225 ? 'Rosto superexposto.' : 'Áreas estouradas ou sem detalhe no rosto.';
  } else if (st.mean < 80 || st.mean > 205 || clippedHigh > 0.02 || clippedLow > 0.02) {
    lightStatus = 'warn';
    lightDetail = 'Iluminação no limite: análise de pele e de sombras terá confiança reduzida.';
  }
  checks.push({ id: 'lighting', label: 'Iluminação', status: lightStatus, detail: lightDetail, value: st.mean });

  // 6. equilíbrio lateral da luz (relevante sobretudo na vista frontal)
  const cheekR = REGION_POLYGONS_R.malar ?? [];
  const maskR = polygonMask(w, h, [polyPx(lm, cheekR), polyPx(lm, REGION_POLYGONS_R.cheek ?? [])]);
  const maskL = polygonMask(w, h, [polyPx(lm, mirrorList(cheekR)), polyPx(lm, mirrorList(REGION_POLYGONS_R.cheek ?? []))]);
  const sR = maskedStats(lum, maskR), sL = maskedStats(lum, maskL);
  const balance = sR.count && sL.count ? Math.min(sR.mean, sL.mean) / Math.max(sR.mean, sL.mean) : 1;
  const frontalLike = Math.abs(pose.yaw) < 15;
  checks.push({
    id: 'balance',
    label: 'Luz lateral',
    status: frontalLike && balance < 0.86 ? 'warn' : 'ok',
    detail: !frontalLike
      ? 'Não avaliado em vistas laterais.'
      : balance < 0.86
        ? 'Um lado do rosto está mais iluminado. Sombras podem simular assimetria de volume ou sulcos.'
        : 'Iluminação equilibrada entre os lados.',
    value: balance,
  });

  // 7. nitidez
  const sharp = faceSharpness(lum, w, h, lm);
  checks.push({
    id: 'sharpness',
    label: 'Nitidez',
    status: sharp < SHARPNESS_THRESHOLDS.fail ? 'fail' : sharp < SHARPNESS_THRESHOLDS.warn ? 'warn' : 'ok',
    detail:
      sharp < SHARPNESS_THRESHOLDS.fail
        ? 'Imagem desfocada ou tremida. Mantenha o aparelho estável e repita.'
        : sharp < SHARPNESS_THRESHOLDS.warn
          ? 'Nitidez limitada: detalhes finos de pele podem não ser avaliáveis.'
          : 'Imagem nítida.',
    value: sharp,
  });

  // 8. expressão
  const expressionFlags = assessExpression(detection.blendshapes);
  const exprFail = expressionFlags.filter((f) => f.status === 'fail');
  checks.push({
    id: 'expression',
    label: 'Expressão neutra',
    status: exprFail.length ? 'warn' : expressionFlags.length ? 'warn' : 'ok',
    detail: expressionFlags.length
      ? `Expressão detectada: ${expressionFlags.map((f) => f.label.toLowerCase()).join(', ')}. Medidas das regiões afetadas serão rebaixadas ou marcadas como indisponíveis.`
      : 'Expressão neutra.',
  });

  // 9. perspectiva (distância estimada pela matriz do modelo)
  const distanceCm = detection.matrix ? Math.abs(detection.matrix[14]) : null;
  checks.push({
    id: 'perspective',
    label: 'Distância / perspectiva',
    status: distanceCm !== null && distanceCm < 28 ? 'warn' : 'ok',
    detail:
      distanceCm !== null && distanceCm < 28
        ? `Câmera possivelmente muito próxima (≈${distanceCm.toFixed(0)} cm, estimativa). A perspectiva de perto aumenta o nariz e o centro do rosto.`
        : distanceCm !== null
          ? `Distância estimada ≈${distanceCm.toFixed(0)} cm (estimativa do modelo).`
          : 'Distância não estimada.',
    value: distanceCm ?? undefined,
  });

  // fatores por região
  const regionFactor: Partial<Record<RegionId, number>> = {};
  for (const f of expressionFlags) {
    for (const r of f.regions) {
      const k = expressionFactor(f.status, f.weights[r] ?? 0);
      // fatores abaixo de 0,15 tornam a região não mensurável
      regionFactor[r] = Math.min(regionFactor[r] ?? 1, k < 0.15 ? 0 : k);
    }
  }
  const hardFail = checks.some(
    (c) => c.status === 'fail' && ['faceCount', 'size', 'framing', 'pose', 'lighting', 'sharpness'].includes(c.id),
  );
  const overall: CheckStatus = hardFail ? 'fail' : checks.some((c) => c.status === 'warn') ? 'warn' : 'ok';
  return {
    checks,
    overall,
    measurable: !hardFail,
    view,
    expressionFlags,
    regionFactor,
    lighting: { meanL: st.mean, clippedHigh, clippedLow, balance },
    sharpness: sharp,
    ipdPx: ipd,
    distanceCm,
  };
}

/**
 * Pipeline de captura: imagem → detecção (TTA) → análise da vista. Recusa explicitamente imagens sem
 * rosto ou com mais de uma pessoa (sem manter landmarks de terceiros).
 */
import { analyzeView, type ViewAnalysis } from '../core/analysis/analyzeView';
import { classifyView, estimatePose } from '../core/capture/pose';
import { computeFaceFrame } from '../core/analysis/faceFrame';
import { computeMeasurements } from '../core/analysis/measurements';
import type { QualityReport } from '../core/capture/quality';
import { LANDMARK_COUNT } from '../core/types';
import type { ManualPoint } from '../core/analysis/measurements';
import type { FaceDetection, ViewId } from '../core/types';
import { detectImage } from '../core/vision/faceLandmarkerService';
import { imageDataOf } from './imageIO';

export type CaptureSource = 'upload' | 'camera' | 'sweep' | 'video';

export interface CaptureEntry {
  id: string;
  view: ViewId;
  source: CaptureSource;
  canvas: HTMLCanvasElement;
  /** null para perfis marcados apenas manualmente (detector não reconheceu o rosto) */
  detection: FaceDetection | null;
  analysis: ViewAnalysis;
  manualPoints: Partial<Record<string, ManualPoint>>;
  createdAt: number;
}

export type ProcessResult =
  | { ok: true; entry: CaptureEntry; detectedView: ViewId | null }
  | { ok: false; reason: string; kind: 'noFace' | 'multipleFaces' | 'angle' | 'error' };

let seq = 0;
export const newId = () => `cap-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export async function processCanvas(
  canvas: HTMLCanvasElement,
  opts: {
    targetView?: ViewId;
    source: CaptureSource;
    manualPoints?: Partial<Record<string, ManualPoint>>;
    /** landmarks rastreados no MESMO quadro (modo vídeo); usados se a redetecção estática falhar */
    trackedDetection?: FaceDetection | null;
  },
): Promise<ProcessResult> {
  let detection: FaceDetection | null;
  try {
    detection = await detectImage(canvas, { tta: true });
  } catch (e) {
    return { ok: false, kind: 'error', reason: (e as Error).message };
  }
  // Em ângulos acentuados o rastreamento de vídeo segue o rosto onde o detector estático falha.
  // Os pontos rastreados desse mesmo quadro são observações do modelo (1 passagem, sem TTA).
  const tr = opts.trackedDetection;
  if (!detection && tr && tr.faceCount === 1) {
    const k = canvas.width / tr.width;
    detection = { ...tr, landmarks: tr.landmarks.map((v) => v * k), width: canvas.width, height: canvas.height, uncertainty: null, passes: 1 };
  }
  if (!detection) {
    return {
      ok: false,
      kind: 'noFace',
      reason:
        opts.targetView?.startsWith('profile')
          ? 'Nenhum rosto detectado. Perfis puros (90°) muitas vezes não são reconhecidos automaticamente — use a marcação manual de perfil.'
          : 'Nenhum rosto detectado. Verifique enquadramento e iluminação e tente novamente.',
    };
  }
  if (detection.faceCount > 1) {
    return { ok: false, kind: 'multipleFaces', reason: 'Mais de uma pessoa na imagem. Por privacidade, o Aesthetic só analisa fotos com uma única pessoa — nenhum dado do rosto foi mantido.' };
  }
  const image = imageDataOf(canvas);
  const analysis = analyzeView({ detection, image, targetView: opts.targetView, manualPoints: opts.manualPoints });
  const detectedView = classifyView(estimatePose(detection.landmarks, detection.matrix));
  const view = opts.targetView ?? detectedView;
  if (!view) {
    return { ok: false, kind: 'angle', reason: `Ângulo da cabeça (${analysis.pose.yaw.toFixed(0)}°) entre as vistas padronizadas. Escolha manualmente a vista ou capture novamente.` };
  }
  return {
    ok: true,
    detectedView,
    entry: { id: newId(), view, source: opts.source, canvas, detection, analysis, manualPoints: opts.manualPoints ?? {}, createdAt: Date.now() },
  };
}

/** Reanalisa uma captura existente (ex.: após marcar pontos manualmente). */
export function reanalyze(entry: CaptureEntry, manualPoints: Partial<Record<string, ManualPoint>>): CaptureEntry {
  if (!entry.detection) return { ...entry, manualPoints, analysis: manualProfileAnalysis(entry.view, manualPoints) };
  const analysis = analyzeView({ detection: entry.detection, image: imageDataOf(entry.canvas), targetView: entry.view, manualPoints });
  return { ...entry, analysis, manualPoints };
}

/**
 * Análise de um perfil marcado SOMENTE manualmente. Não existem landmarks detectados: os pontos não
 * marcados são NaN e as medidas que dependem deles ficam indisponíveis (nunca preenchidas por suposição).
 */
export function manualProfileAnalysis(view: ViewId, manualPoints: Partial<Record<string, ManualPoint>>): ViewAnalysis {
  const lm = new Float64Array(LANDMARK_COUNT * 3).fill(NaN);
  const pose = { yaw: view === 'profileLeft' ? 90 : -90, pitch: 0, roll: 0, source: 'geometric' as const };
  const quality: QualityReport = {
    checks: [{ id: 'pose', label: 'Orientação da cabeça', status: 'ok', detail: 'Perfil marcado manualmente pelo usuário.' }],
    overall: 'ok',
    measurable: true,
    view,
    expressionFlags: [],
    regionFactor: {},
    lighting: { meanL: NaN, clippedHigh: 0, clippedLow: 0, balance: 1 },
    sharpness: NaN,
    ipdPx: NaN,
    distanceCm: null,
  };
  const frame = computeFaceFrame(lm);
  const measurements = computeMeasurements({ lm, unc: null, frame, view, pose, quality, trichion: null, manual: manualPoints });
  return { view, landmarks: lm, uncertainty: null, manualPoints, pose, quality, frame, rotation: null, hairline: null, trichion: null, measurements, symmetry: null, frontalized: null };
}

export function manualProfileEntry(canvas: HTMLCanvasElement, view: ViewId, source: CaptureSource): CaptureEntry {
  return { id: newId(), view, source, canvas, detection: null, analysis: manualProfileAnalysis(view, {}), manualPoints: {}, createdAt: Date.now() };
}

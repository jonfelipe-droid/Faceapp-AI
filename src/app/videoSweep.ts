/**
 * Processa um vídeo enviado (rotação da cabeça): percorre os quadros, estima a pose e guarda o MELHOR
 * quadro de cada vista (pose mais próxima do alvo × qualidade). Tudo local.
 */
import { classifyView, estimatePose, poseScoreForView } from '../core/capture/pose';
import { assessQuality } from '../core/capture/quality';
import type { ViewId } from '../core/types';
import { detectVideoFrame } from '../core/vision/faceLandmarkerService';
import { fitCanvas } from './imageIO';
import type { CapturedFrame } from '../ui/components/CameraCapture';

let tsBase = 0;

export async function sweepVideoFile(file: File, targets: ViewId[], onProgress?: (p: number) => void): Promise<CapturedFrame[]> {
  if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) throw new Error('Formato de vídeo não suportado (use MP4, WEBM ou MOV).');
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = url;
  try {
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res();
      v.onerror = () => rej(new Error('Não foi possível decodificar o vídeo neste navegador.'));
    });
    const dur = Number.isFinite(v.duration) ? v.duration : 0;
    if (!dur || !v.videoWidth) throw new Error('Vídeo sem duração ou dimensões válidas.');
    const step = Math.max(0.08, Math.min(0.25, dur / 120));
    const best: Partial<Record<ViewId, CapturedFrame>> = {};
    // timestamps estritamente crescentes entre chamadas (exigência do modo VIDEO)
    tsBase += 1e7;
    for (let t = 0; t <= dur; t += step) {
      v.currentTime = Math.min(t, dur - 0.001);
      await new Promise<void>((res) => {
        v.onseeked = () => res();
      });
      onProgress?.(t / dur);
      const det = await detectVideoFrame(v, tsBase + t * 1000);
      if (!det || det.faceCount !== 1) continue;
      const pose = estimatePose(det.landmarks, det.matrix);
      const view = classifyView(pose);
      if (!view || !targets.includes(view)) continue;
      const pscore = poseScoreForView(pose, view);
      if (best[view] && pscore <= best[view]!.score) continue;
      const canvas = fitCanvas(v, v.videoWidth, v.videoHeight);
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      const id = g.getImageData(0, 0, canvas.width, canvas.height);
      const sx = canvas.width / v.videoWidth;
      const lm = det.landmarks.map((x, i) => (i % 3 === 2 ? x * sx : x * sx));
      const q = assessQuality({ detection: { ...det, landmarks: lm, width: canvas.width, height: canvas.height }, pose, image: { width: id.width, height: id.height, data: id.data } });
      const qk = (q.checks.find((c) => c.id === 'sharpness')?.status === 'ok' ? 1 : 0.5) * (q.expressionFlags.some((f) => f.status === 'fail') ? 0.4 : 1);
      const score = pscore * qk;
      if (!best[view] || score > best[view]!.score) best[view] = { view, canvas, score };
    }
    onProgress?.(1);
    return Object.values(best).filter(Boolean) as CapturedFrame[];
  } finally {
    URL.revokeObjectURL(url);
    v.removeAttribute('src');
    v.load();
  }
}

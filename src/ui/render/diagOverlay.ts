/**
 * Camadas visuais do MODO DE DIAGNÓSTICO (?diag=1): mostram o que o motor de deformação realmente usa —
 * landmarks, âncoras, controles, vetores, raios de influência e a malha original × deformada.
 * Coordenadas da imagem; traço constante na tela (dividido pela escala do palco). Somente leitura:
 * nada aqui altera a deformação.
 */
import { FACE_TRIANGLES } from '../../core/landmarks/canonicalMesh';
import type { Deformation2D } from '../../core/simulation/deformation';
import { deformLandmarks2D } from '../../core/simulation/deformation';
import type { LandmarkArray } from '../../core/types';

export const DIAG_LAYERS = [
  { id: 'landmarks', label: 'Landmarks' },
  { id: 'indices', label: 'Índices' },
  { id: 'anchors', label: 'Âncoras' },
  { id: 'controls', label: 'Controles' },
  { id: 'vectors', label: 'Vetores' },
  { id: 'radii', label: 'Raios de influência' },
  { id: 'meshOriginal', label: 'Malha original' },
  { id: 'meshDeformed', label: 'Malha deformada' },
] as const;
export type DiagLayerId = (typeof DIAG_LAYERS)[number]['id'];
export type DiagLayers = Record<DiagLayerId, boolean>;

export const DEFAULT_DIAG_LAYERS: DiagLayers = {
  landmarks: false, indices: false, anchors: true, controls: true, vectors: true, radii: false, meshOriginal: false, meshDeformed: false,
};

/** Amplia o vetor para ficar visível (o deslocamento real é de poucos pixels). */
export const VECTOR_GAIN = 6;

export function diagEnabled(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('diag') === '1';
  } catch {
    return false;
  }
}

function mesh(g: CanvasRenderingContext2D, lm: LandmarkArray, color: string, lw: number) {
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.beginPath();
  for (let t = 0; t < FACE_TRIANGLES.length; t += 3) {
    const a = FACE_TRIANGLES[t], b = FACE_TRIANGLES[t + 1], c = FACE_TRIANGLES[t + 2];
    g.moveTo(lm[a * 3], lm[a * 3 + 1]);
    g.lineTo(lm[b * 3], lm[b * 3 + 1]);
    g.lineTo(lm[c * 3], lm[c * 3 + 1]);
    g.closePath();
  }
  g.stroke();
}

export function drawDiagOverlay(g: CanvasRenderingContext2D, scale: number, lm: LandmarkArray, def: Deformation2D | null, layers: DiagLayers) {
  const px = 1 / Math.max(scale, 1e-6);
  g.save();
  g.lineJoin = 'round';
  if (layers.meshOriginal) mesh(g, lm, 'rgba(120,200,255,0.55)', 0.8 * px);
  if (layers.meshDeformed && def) mesh(g, deformLandmarks2D(lm, def), 'rgba(255,190,80,0.7)', 0.8 * px);
  if (layers.landmarks || layers.indices) {
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.font = `${10 * px}px system-ui, sans-serif`;
    for (let i = 0; i < 468; i++) {
      const x = lm[i * 3], y = lm[i * 3 + 1];
      if (layers.landmarks) {
        g.beginPath();
        g.arc(x, y, 1.4 * px, 0, Math.PI * 2);
        g.fill();
      }
      if (layers.indices && i % 4 === 0) g.fillText(String(i), x + 2 * px, y - 2 * px);
    }
  }
  for (const op of def?.ops ?? []) {
    if (layers.radii) {
      g.strokeStyle = 'rgba(201,169,110,0.35)';
      g.setLineDash([4 * px, 4 * px]);
      g.lineWidth = px;
      for (const c of op.controls) {
        if (Math.hypot(c.dPx[0], c.dPx[1]) < 1e-9) continue;
        g.beginPath();
        g.arc(c.p[0], c.p[1], op.radiusPx, 0, Math.PI * 2);
        g.stroke();
      }
      g.setLineDash([]);
    }
    if (layers.anchors) {
      g.strokeStyle = 'rgba(80,220,140,0.95)';
      g.lineWidth = 1.5 * px;
      for (const a of op.anchors) {
        g.beginPath();
        g.moveTo(a.p[0] - 3.5 * px, a.p[1] - 3.5 * px);
        g.lineTo(a.p[0] + 3.5 * px, a.p[1] + 3.5 * px);
        g.moveTo(a.p[0] + 3.5 * px, a.p[1] - 3.5 * px);
        g.lineTo(a.p[0] - 3.5 * px, a.p[1] + 3.5 * px);
        g.stroke();
      }
    }
    for (const c of op.controls) {
      const active = Math.hypot(c.dPx[0], c.dPx[1]) > 1e-9;
      if (layers.controls) {
        g.fillStyle = active ? 'rgba(255,90,90,0.95)' : 'rgba(255,90,90,0.35)';
        g.beginPath();
        g.arc(c.p[0], c.p[1], 3 * px, 0, Math.PI * 2);
        g.fill();
      }
      if (layers.vectors && active) {
        const ex = c.p[0] + c.dPx[0] * VECTOR_GAIN, ey = c.p[1] + c.dPx[1] * VECTOR_GAIN;
        g.strokeStyle = 'rgba(255,230,90,0.95)';
        g.lineWidth = 1.6 * px;
        g.beginPath();
        g.moveTo(c.p[0], c.p[1]);
        g.lineTo(ex, ey);
        g.stroke();
        g.fillStyle = 'rgba(255,230,90,0.95)';
        g.beginPath();
        g.arc(ex, ey, 1.8 * px, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.restore();
}

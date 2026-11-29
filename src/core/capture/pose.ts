/**
 * Orientação da cabeça.
 * Fonte primária: matriz de transformação facial do MediaPipe (Procrustes da malha canônica).
 * Fonte secundária (verificação/fallback): estimativa geométrica pela posição do nariz entre os contornos.
 *
 * Convenções do FACEFORM (calibradas com vistas sintéticas de rotação conhecida — tests/unit/pose.test.ts):
 *   yaw  > 0  → rosto girado para a DIREITA da pessoa, mostrando o lado ESQUERDO do rosto;
 *   pitch > 0 → queixo para cima;
 *   roll > 0  → rotação horária na imagem.
 * A matriz do MediaPipe usa o sinal oposto nos três eixos (yaw>0 mostra o lado direito).
 */
import { eulerFromRotation, rotationFromMat4, type Mat3 } from '../geometry/matrix';
import { clamp, deg } from '../geometry/vec';
import { LM } from '../landmarks/anatomy';
import type { HeadPose, LandmarkArray, ViewId } from '../types';

export function poseFromMatrix(matrix: ArrayLike<number>): HeadPose {
  const e = eulerFromRotation(rotationFromMat4(matrix));
  return { yaw: -e.yaw, pitch: -e.pitch, roll: -e.roll, source: 'matrix' };
}

/** Rotação 3x3 (convenção GL: x direita, y cima, z para o observador) a partir da matriz MediaPipe. */
export function rotationOf(matrix: ArrayLike<number>): Mat3 {
  return rotationFromMat4(matrix);
}

/**
 * Estimativa geométrica independente do yaw: posição relativa da ponta do nariz entre os contornos
 * zigomáticos. Para profundidade nasal típica (≈0,9 da semi-largura facial) a relação é aproximadamente
 * senoidal. Usada como verificação de consistência e quando a matriz não está disponível.
 */
export function geometricYaw(lm: LandmarkArray): number {
  const xn = lm[LM.pronasale * 3];
  const xr = lm[LM.rZygion * 3];
  const xl = lm[LM.lZygion * 3];
  const w = xl - xr;
  if (Math.abs(w) < 1e-6) return 0;
  const rel = (xn - xr) / w; // 0.5 = frontal
  // nariz deslocado para o lado L da imagem (rel < 0.5) => rosto mostra lado esquerdo => yaw > 0
  return -deg(Math.asin(clamp(((rel - 0.5) * 2) / 1.8, -1, 1)));
}

/** Roll pela linha entre os centros das íris (independe do modelo 3D). */
export function eyeLineRoll(lm: LandmarkArray): number {
  const dx = lm[LM.lIris * 3] - lm[LM.rIris * 3];
  const dy = lm[LM.lIris * 3 + 1] - lm[LM.rIris * 3 + 1];
  return deg(Math.atan2(dy, dx));
}

export function estimatePose(lm: LandmarkArray, matrix: ArrayLike<number> | null): HeadPose {
  if (matrix && matrix.length === 16) return poseFromMatrix(matrix);
  return { yaw: geometricYaw(lm), pitch: 0, roll: eyeLineRoll(lm), source: 'geometric' };
}

/** Faixas de yaw aceitas para cada vista (graus). */
export const VIEW_YAW_WINDOWS: Record<ViewId, { min: number; max: number; target: number }> = {
  frontal: { min: -8, max: 8, target: 0 },
  obliqueLeft: { min: 28, max: 58, target: 45 },
  obliqueRight: { min: -58, max: -28, target: -45 },
  profileLeft: { min: 60, max: 100, target: 90 },
  profileRight: { min: -100, max: -60, target: -90 },
};

export const VIEW_LABEL: Record<ViewId, string> = {
  frontal: 'Frontal',
  obliqueLeft: 'Oblíqua esquerda (~45°)',
  obliqueRight: 'Oblíqua direita (~45°)',
  profileLeft: 'Perfil esquerdo',
  profileRight: 'Perfil direito',
};

export const VIEW_INSTRUCTION: Record<ViewId, string> = {
  frontal: 'Olhe diretamente para a câmera, expressão neutra, boca fechada e relaxada.',
  obliqueLeft: 'Gire o rosto devagar para a SUA direita até cerca de 45°, mostrando o lado esquerdo do rosto.',
  obliqueRight: 'Gire o rosto devagar para a SUA esquerda até cerca de 45°, mostrando o lado direito do rosto.',
  profileLeft: 'Gire até ficar de perfil (90°) mostrando o lado esquerdo do rosto. Mantenha o queixo nivelado.',
  profileRight: 'Gire até ficar de perfil (90°) mostrando o lado direito do rosto. Mantenha o queixo nivelado.',
};

/** Classifica a vista pela orientação. Retorna null se o ângulo estiver entre faixas. */
export function classifyView(pose: HeadPose): ViewId | null {
  for (const v of Object.keys(VIEW_YAW_WINDOWS) as ViewId[]) {
    const w = VIEW_YAW_WINDOWS[v];
    if (pose.yaw >= w.min && pose.yaw <= w.max) return v;
  }
  return null;
}

/** Proximidade (0..1) da pose ao alvo da vista, considerando yaw, pitch e roll. */
export function poseScoreForView(pose: HeadPose, view: ViewId): number {
  const w = VIEW_YAW_WINDOWS[view];
  const yawTol = view === 'frontal' ? 8 : 15;
  const sy = Math.exp(-(((pose.yaw - w.target) / yawTol) ** 2));
  const sp = Math.exp(-((pose.pitch / 14) ** 2));
  const sr = Math.exp(-((pose.roll / 12) ** 2));
  return sy * sp * sr;
}

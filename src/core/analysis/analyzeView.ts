/**
 * Orquestra a análise de uma vista: pose → qualidade → referencial → medidas → simetria → superfície.
 * Também deriva um "perfil estimado" a partir da profundidade inferida na vista frontal (sempre 'estimated').
 */
import { rotationFromEuler, type Mat3 } from '../geometry/matrix';
import type { ImageDataLike } from '../geometry/raster';
import { assessQuality, type QualityReport } from '../capture/quality';
import { estimatePose, rotationOf } from '../capture/pose';
import type { FaceDetection, HeadPose, LandmarkArray, ViewId } from '../types';
import { computeFaceFrame, frontalize, rotateLandmarks, type FaceFrame } from './faceFrame';
import { estimateHairline, type HairlineEstimate } from './hairline';
import { computeMeasurements, type ManualPoint, type Measurement } from './measurements';
import { analyzeSymmetry, type SymmetryReport } from './symmetry';
import { surfaceMeasurements } from './surface';

export interface ViewAnalysis {
  view: ViewId | null;
  /** landmarks da vista (px) e incerteza por ponto */
  landmarks: LandmarkArray;
  uncertainty: Float64Array | null;
  manualPoints?: Partial<Record<string, ManualPoint>>;
  pose: HeadPose;
  quality: QualityReport;
  frame: FaceFrame;
  rotation: Mat3 | null;
  hairline: HairlineEstimate | null;
  trichion: ManualPoint | null;
  measurements: Measurement[];
  symmetry: SymmetryReport | null;
  frontalized: LandmarkArray | null;
}

export interface AnalyzeInput {
  detection: FaceDetection;
  image: ImageDataLike;
  targetView?: ViewId;
  manualPoints?: Partial<Record<string, ManualPoint>>;
}

export function analyzeView({ detection, image, targetView, manualPoints }: AnalyzeInput): ViewAnalysis {
  const pose = estimatePose(detection.landmarks, detection.matrix);
  const quality = assessQuality({ detection, pose, image, targetView });
  const frame = computeFaceFrame(detection.landmarks);
  const rotation = detection.matrix ? rotationOf(detection.matrix) : null;
  const view = quality.view;
  const frontalized = rotation ? frontalize(detection.landmarks, rotation) : null;
  let hairline: HairlineEstimate | null = null;
  let trichion: ManualPoint | null = manualPoints?.trichion ?? null;
  if (view === 'frontal' && quality.measurable) {
    hairline = estimateHairline(image, detection.landmarks, frame);
    if (!trichion && hairline) trichion = { point: hairline.point, provenance: 'estimated', confidence: hairline.confidence };
  }
  const measurements: Measurement[] = [];
  let symmetry: SymmetryReport | null = null;
  if (view) {
    measurements.push(
      ...computeMeasurements({ lm: detection.landmarks, unc: detection.uncertainty, frame, view, pose, quality, trichion, manual: manualPoints }),
    );
  }
  if (view === 'frontal' && quality.measurable) {
    symmetry = analyzeSymmetry(detection.landmarks, detection.uncertainty, detection.blendshapes, quality, frontalized, pose.yaw);
    measurements.push(...surfaceMeasurements(image, detection.landmarks, frame, quality));
    if (frontalized) measurements.push(...estimatedProfileFromFrontal(frontalized, quality));
  }
  return {
    view,
    landmarks: detection.landmarks,
    uncertainty: detection.uncertainty,
    manualPoints,
    pose,
    quality,
    frame,
    rotation,
    hairline,
    trichion,
    measurements,
    symmetry,
    frontalized,
  };
}

/**
 * Perfil ESTIMADO a partir da foto frontal: gira a malha frontalizada 90° usando a profundidade inferida
 * pelo modelo e mede os ângulos de perfil. Confiança baixa por construção; substituído por medidas de
 * uma foto de perfil real quando disponível.
 */
/**
 * Escala da profundidade inferida. Verificado: a profundidade relativa dos landmarks (ex.: ponta nasal →
 * zígio ≈ 1,55–1,72 DIP) é compatível com a malha canônica anatômica (1,57 DIP), logo não há correção.
 */
export const MODEL_DEPTH_SCALE = 1.0;

export function estimatedProfileFromFrontal(frontalized: LandmarkArray, quality: QualityReport): Measurement[] {
  // corrige a compressão de profundidade antes de girar
  const deep = new Float64Array(frontalized);
  let cz = 0;
  for (let i = 0; i < 468; i++) cz += frontalized[i * 3 + 2] / 468;
  for (let i = 0; i < deep.length / 3; i++) deep[i * 3 + 2] = cz + (frontalized[i * 3 + 2] - cz) * MODEL_DEPTH_SCALE;
  // vista de perfil direito sintética (mostra o lado direito): yaw FACEFORM = -90 → rotação GL +90 em Y
  const side = rotateLandmarks(deep, rotationFromEuler(90, 0, 0));
  const frame = computeFaceFrame(frontalized);
  const pose: HeadPose = { yaw: -90, pitch: 0, roll: 0, source: 'matrix' };
  const ms = computeMeasurements({
    lm: side,
    unc: null,
    frame,
    view: 'profileRight',
    pose,
    quality: { ...quality, measurable: quality.measurable },
    trichion: null,
  });
  return ms
    .filter((m) => m.id !== 'cervicomentalAngle' && m.value !== null)
    .map((m) => ({
      ...m,
      id: `${m.id}Est`,
      label: `${m.label} (estimado da foto frontal)`,
      view: 'frontal' as const,
      provenance: 'estimated' as const,
      confidence: Math.min(m.confidence, 0.3),
      derived3d: true,
      overlay: { segments: [], points: [] },
      description: `${m.description} ESTIMATIVA: calculada com a profundidade inferida pelo modelo a partir da foto frontal — capture o perfil para uma medida observada.`,
    }));
}

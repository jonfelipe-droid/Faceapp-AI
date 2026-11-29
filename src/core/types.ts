/** Tipos centrais do domínio FACEFORM AI. */

export interface Vec2 {
  x: number;
  y: number;
}
export interface Vec3 extends Vec2 {
  z: number;
}

/** Vistas de captura. "Esquerda/direita" referem-se ao LADO DO ROSTO DA PESSOA que fica visível. */
export type ViewId = 'frontal' | 'obliqueLeft' | 'obliqueRight' | 'profileLeft' | 'profileRight';
export const VIEW_IDS: readonly ViewId[] = [
  'frontal',
  'obliqueLeft',
  'obliqueRight',
  'profileLeft',
  'profileRight',
];

/** Landmarks em pixels da imagem: [x0,y0,z0, x1,y1,z1, ...]; z na mesma escala de x (profundidade relativa estimada pelo modelo). */
export type LandmarkArray = Float64Array;
export const LANDMARK_COUNT = 478;

export interface HeadPose {
  /** graus; positivo = rosto girado para a direita da pessoa (mostra o lado ESQUERDO do rosto). */
  yaw: number;
  /** graus; positivo = queixo para cima. */
  pitch: number;
  /** graus; positivo = cabeça inclinada no sentido horário na imagem. */
  roll: number;
  source: 'matrix' | 'geometric';
}

export interface FaceDetection {
  /** número de rostos detectados na imagem */
  faceCount: number;
  landmarks: LandmarkArray;
  /** desvio-padrão por landmark (px) entre aumentações de teste; null se TTA não executado */
  uncertainty: Float64Array | null;
  blendshapes: Record<string, number>;
  /** matriz 4x4 coluna-maior (canônico → câmera), se disponível */
  matrix: number[] | null;
  width: number;
  height: number;
  /** número de passagens de inferência combinadas */
  passes: number;
}

/** Origem de uma medida ou ponto — regra central de honestidade do app. */
export type Provenance = 'observed' | 'estimated' | 'manual' | 'unavailable';

export const PROVENANCE_LABEL: Record<Provenance, string> = {
  observed: 'Observado',
  estimated: 'Estimado',
  manual: 'Marcado manualmente',
  unavailable: 'Indisponível',
};

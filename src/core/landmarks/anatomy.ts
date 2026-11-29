/**
 * Mapa anatômico dos landmarks do MediaPipe Face Landmarker (478 pontos).
 * Índices verificados visualmente em imagens de teste (ver docs/METODOLOGIA.md).
 *
 * Convenção de lados: "R" = lado DIREITO DA PESSOA (aparece à esquerda numa foto não espelhada),
 * "L" = lado ESQUERDO DA PESSOA. Os pares são obtidos pelo mapa espelho da malha canônica.
 *
 * Observação honesta: a malha NÃO cobre a linha do cabelo (trichion), as orelhas nem o pescoço.
 * O ponto 10 é o limite superior da malha na testa, não o trichion.
 */
import { MIRROR_MAP } from './canonicalMesh';

export const LM = {
  meshTop: 10,
  foreheadMid: 151,
  glabella: 9,
  nasion: 168,
  dorsumUpper: 6,
  dorsumMid: 197,
  dorsumLower: 195,
  rhinion: 5,
  noseTipUpper: 4,
  pronasale: 1,
  columella: 19,
  subnasale: 2,
  philtrum: 164,
  labraleSuperius: 0,
  stomionSup: 13,
  stomionInf: 14,
  labraleInferius: 17,
  sublabiale: 18,
  mentolabial: 200,
  chin: 199,
  pogonion: 175,
  menton: 152,

  rExocanthion: 33,
  rEndocanthion: 133,
  rUpperLid: 159,
  rLowerLid: 145,
  lExocanthion: 263,
  lEndocanthion: 362,
  lUpperLid: 386,
  lLowerLid: 374,
  rIris: 468,
  lIris: 473,

  rAla: 129,
  lAla: 358,
  rAlarBase: 64,
  lAlarBase: 294,
  rCheilion: 61,
  lCheilion: 291,
  rCupidPeak: 37,
  lCupidPeak: 267,

  rZygion: 234,
  lZygion: 454,
  rTemporal: 21,
  lTemporal: 251,
  rFrontoLateral: 54,
  lFrontoLateral: 284,
  rGonionApprox: 172,
  lGonionApprox: 397,
  rChinLateral: 176,
  lChinLateral: 400,
  rMalar: 117,
  lMalar: 346,
  rBrowHead: 107,
  lBrowHead: 336,
  rBrowTail: 70,
  lBrowTail: 300,
} as const;

/** Linha média (ordem crânio-caudal). */
export const MIDLINE = [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 2, 164, 0, 13, 14, 17, 18, 200, 199, 175, 152];

/** Contorno facial ordenado (sentido horário a partir do ponto 10). */
export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150,
  136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
/** Contorno mandibular lado direito da pessoa: do zígio ao mento. */
export const JAW_R = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152];
export const LIPS_OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
export const LIPS_INNER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
export const EYE_R = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
export const BROW_R = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
export const BROW_R_UPPER = [70, 63, 105, 66, 107];
export const NOSTRILS_R = [129, 64, 98, 97, 2];
export const NOSE_DORSUM = [168, 6, 197, 195, 5, 4, 1];

export const mirrorIndex = (i: number): number => MIRROR_MAP[i];
export const mirrorList = (l: readonly number[]): number[] => l.map((i) => MIRROR_MAP[i]);

/**
 * Constrói um polígono simétrico a partir de uma cadeia do lado direito que começa e termina na
 * linha média: [mid_top, ..., mid_bottom] → percorre o lado direito e volta pelo espelho.
 */
export function symmetricPolygon(rightChain: readonly number[]): number[] {
  const back = mirrorList(rightChain.slice(1, -1)).reverse();
  return [...rightChain, ...back];
}

export const EYE_L = mirrorList(EYE_R);
export const BROW_L = mirrorList(BROW_R);
export const BROW_L_UPPER = mirrorList(BROW_R_UPPER);
export const JAW_L = mirrorList(JAW_R);
export const NOSTRILS_L = mirrorList(NOSTRILS_R);

/** Regiões anatômicas usadas por análise, simulação e pele. */
export type RegionId =
  | 'forehead'
  | 'brows'
  | 'glabella'
  | 'orbital'
  | 'infraorbital'
  | 'malar'
  | 'cheek'
  | 'nasolabial'
  | 'nose'
  | 'lips'
  | 'perioral'
  | 'chin'
  | 'jaw'
  | 'marionette'
  | 'cervical'
  | 'face'
  | 'skin';

export const REGION_LABEL: Record<RegionId, string> = {
  forehead: 'Região frontal (testa)',
  brows: 'Sobrancelhas',
  glabella: 'Glabela',
  orbital: 'Região orbital',
  infraorbital: 'Região infraorbital (olheira)',
  malar: 'Região malar (maçãs do rosto)',
  cheek: 'Bochechas',
  nasolabial: 'Sulco nasolabial',
  nose: 'Nariz',
  lips: 'Lábios',
  perioral: 'Região perioral',
  chin: 'Queixo (mento)',
  jaw: 'Mandíbula',
  marionette: 'Linhas de marionete',
  cervical: 'Contorno cervical e mentoniano',
  face: 'Rosto (conjunto)',
  skin: 'Pele',
};

/** Polígonos (lado direito da pessoa); o lado esquerdo é obtido por espelhamento. */
export const REGION_POLYGONS_R: Partial<Record<RegionId, number[]>> = {
  infraorbital: [243, 112, 26, 22, 23, 24, 110, 25, 130, 226, 31, 111, 117, 118, 119, 120, 121, 128, 245],
  malar: [34, 143, 111, 117, 118, 119, 101, 50, 123, 227],
  cheek: [123, 50, 36, 206, 216, 212, 214, 192, 213, 147, 137],
  nasolabial: [129, 203, 206, 216, 57, 186, 92, 165, 98],
  marionette: [57, 43, 106, 204, 210, 212],
  jaw: [172, 136, 150, 149, 176, 140, 170, 169, 135, 138],
  orbital: [113, 124, 156, 139, 34, 143, 35, 226, 130, 247],
};

/** Polígonos centrais (já simétricos). */
export const REGION_POLYGONS_CENTER: Partial<Record<RegionId, number[]>> = {
  forehead: [21, 54, 103, 67, 109, 10, 338, 297, 332, 284, 251, 300, 293, 334, 296, 336, 9, 107, 66, 105, 63, 70],
  glabella: [107, 9, 336, 285, 8, 55],
  chin: symmetricPolygon([18, 83, 182, 194, 32, 140, 176, 148, 152]),
  perioral: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 287, 410, 322, 391, 393, 164, 167, 165, 92, 186, 57],
  lips: LIPS_OUTER,
  nose: symmetricPolygon([168, 193, 245, 188, 174, 236, 198, 209, 129, 64, 98, 97, 2]),
};

/** Pares bilaterais estáveis usados para o eixo de simetria ótimo (R, L). */
export const SYMMETRY_AXIS_PAIRS_R = [
  33, 133, 159, 145, 468, 70, 105, 107, 46, 55, 129, 64, 98, 234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 127, 162,
  21, 54, 103, 116, 123, 50, 205,
];

/** Pares por região para quantificar assimetria. */
export const SYMMETRY_REGION_PAIRS_R: Record<string, number[]> = {
  olhos: [33, 133, 159, 145, 160, 158, 144, 153, 468],
  sobrancelhas: [70, 63, 105, 66, 107, 46, 53, 52, 65, 55],
  nariz: [129, 64, 98, 48, 115, 220],
  boca: [61, 37, 39, 40, 185, 146, 91, 181, 84],
  'região malar': [116, 117, 118, 123, 50, 101, 111],
  'mandíbula e contorno': [234, 93, 132, 58, 172, 136, 150, 149, 176, 148],
  testa: [21, 54, 103, 67, 109, 162],
};

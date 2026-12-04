/**
 * Simetria facial decomposta. Diferencia (na medida do possível a partir de uma foto):
 *  - assimetria anatômica aparente (após remover a pose);
 *  - componente atribuível à POSIÇÃO DA CABEÇA (diferença entre bruto e frontalizado);
 *  - possível influência de EXPRESSÃO (blendshapes assimétricos);
 *  - possível influência de ILUMINAÇÃO (luz lateral).
 * Assimetrias leves são universais e NÃO são classificadas como problema.
 */
import { dec } from '../format';
import { pt } from '../geometry/vec';
import { LM, SYMMETRY_REGION_PAIRS_R, mirrorIndex } from '../landmarks/anatomy';
import type { LandmarkArray } from '../types';
import type { QualityReport } from '../capture/quality';
import { computeFaceFrame, reflect, toFrame, type FaceFrame } from './faceFrame';

export type AsymVerdict = 'natural' | 'leve' | 'moderada' | 'evidente';

export interface RegionAsymmetry {
  region: string;
  /** deslocamento médio entre pontos refletidos e seus pares, % da DIP (imagem como está) */
  raw: number;
  /** idem após frontalização (remove pose); null sem matriz */
  corrected: number | null;
  /** parcela atribuível à posição da cabeça */
  poseComponent: number;
  /** piso de ruído esperado da detecção, % DIP */
  noiseFloor: number;
  expressionNote: string | null;
  lightingNote: string | null;
  /** regiões de contorno: a silhueta lateral muda com o ângulo da cabeça e não é totalmente corrigível */
  poseNote: string | null;
  verdict: AsymVerdict;
}

export interface SymmetryReport {
  frame: FaceFrame;
  overall: RegionAsymmetry;
  regions: RegionAsymmetry[];
  /** diferenças verticais com sinal (% DIP; positivo = lado ESQUERDO da pessoa mais alto) */
  vertical: { eyes: number; brows: number; mouthCorners: number };
  /** desvio lateral em relação ao eixo (% DIP; positivo = para o lado esquerdo da pessoa) */
  deviation: { noseTip: number; chin: number };
  /** razão entre as semifaces (esquerda/direita) medida do eixo ao contorno zigomático */
  halfFaceRatio: number;
  notes: string[];
}

function verdictOf(v: number): AsymVerdict {
  if (v < 2.5) return 'natural';
  if (v < 4.5) return 'leve';
  if (v < 7) return 'moderada';
  return 'evidente';
}

function regionAsym(lm: LandmarkArray, frame: FaceFrame, pairs: number[]): number {
  let s = 0;
  for (const r of pairs) {
    const a = reflect(pt(lm, r), frame.origin, frame.ey);
    const b = pt(lm, mirrorIndex(r));
    s += Math.hypot(a.x - b.x, a.y - b.y);
  }
  return (100 * s) / pairs.length / frame.ipd;
}

export function analyzeSymmetry(
  lm: LandmarkArray,
  unc: Float64Array | null,
  blend: Record<string, number>,
  quality: Pick<QualityReport, 'lighting'>,
  frontalized: LandmarkArray | null,
  yaw = 0,
): SymmetryReport {
  const frame = computeFaceFrame(lm);
  const frameF = frontalized ? computeFaceFrame(frontalized) : null;
  const diff = (a: string, b: string) => Math.abs((blend[a] ?? 0) - (blend[b] ?? 0));
  const exprByRegion: Record<string, string | null> = {
    olhos: diff('eyeBlinkLeft', 'eyeBlinkRight') > 0.25 || diff('eyeSquintLeft', 'eyeSquintRight') > 0.25 ? 'Piscar/semicerrar assimétrico' : null,
    sobrancelhas: diff('browOuterUpLeft', 'browOuterUpRight') > 0.25 || diff('browDownLeft', 'browDownRight') > 0.25 ? 'Movimento de sobrancelha assimétrico' : null,
    boca: diff('mouthSmileLeft', 'mouthSmileRight') > 0.2 || diff('mouthLeft', 'mouthRight') > 0.2 ? 'Sorriso ou desvio labial assimétrico' : null,
    'região malar': diff('cheekSquintLeft', 'cheekSquintRight') > 0.25 ? 'Contração assimétrica das bochechas' : null,
  };
  const lightingAffected = quality.lighting.balance < 0.86;
  const lightRegions = new Set(['região malar', 'mandíbula e contorno', 'testa']);
  const contourRegions = new Set(['mandíbula e contorno', 'testa']);
  const order: AsymVerdict[] = ['natural', 'leve', 'moderada', 'evidente'];
  const mk = (region: string, pairs: number[]): RegionAsymmetry => {
    const raw = regionAsym(lm, frame, pairs);
    const corrected = frontalized && frameF ? regionAsym(frontalized, frameF, pairs) : null;
    let noise = 0;
    for (const r of pairs) noise += Math.hypot(unc?.[r] ?? 0, unc?.[mirrorIndex(r)] ?? 0, 0.008 * frame.ipd * Math.SQRT2);
    const noiseFloor = (100 * noise) / pairs.length / frame.ipd;
    const anatomical = corrected ?? raw;
    const net = Math.sqrt(Math.max(0, anatomical ** 2 - noiseFloor ** 2));
    let verdict = verdictOf(net);
    let poseNote: string | null = null;
    if (contourRegions.has(region) && Math.abs(yaw) > 3) {
      poseNote = `Com a cabeça girada ${Math.abs(yaw).toFixed(0)}°, a silhueta lateral muda de forma não totalmente corrigível; parte da diferença é de perspectiva.`;
      // escolha conservadora: rebaixa um nível para não rotular perspectiva como assimetria
      verdict = order[Math.max(0, order.indexOf(verdict) - 1)];
    }
    return {
      region,
      raw,
      corrected,
      poseComponent: corrected !== null ? Math.max(0, raw - corrected) : 0,
      noiseFloor,
      expressionNote: exprByRegion[region] ?? null,
      lightingNote: lightingAffected && lightRegions.has(region) ? 'Luz lateral pode alterar a leitura do contorno nesta região' : null,
      poseNote,
      verdict,
    };
  };
  const regions = Object.entries(SYMMETRY_REGION_PAIRS_R).map(([k, v]) => mk(k, v));
  const overall = mk('rosto (geral)', Object.values(SYMMETRY_REGION_PAIRS_R).flat());

  const F = (i: number) => toFrame(pt(lm, i), frame);
  const pct = (v: number) => (100 * v) / frame.ipd;
  const browTop = (chain: number[]) => Math.min(...chain.map((i) => F(i).y));
  const vertical = {
    eyes: pct(F(LM.rIris).y - F(LM.lIris).y),
    brows: pct(browTop([70, 63, 105, 66, 107]) - browTop([300, 293, 334, 296, 336])),
    mouthCorners: pct(F(LM.rCheilion).y - F(LM.lCheilion).y),
  };
  const deviation = { noseTip: pct(F(LM.pronasale).x), chin: pct(F(LM.menton).x) };
  const halfFaceRatio = Math.abs(F(LM.lZygion).x) / Math.abs(F(LM.rZygion).x);
  const notes: string[] = [
    'Todo rosto humano apresenta pequenas assimetrias; elas fazem parte da identidade e, isoladamente, não indicam necessidade de intervenção.',
  ];
  if (overall.poseComponent > 0.8)
    notes.push(`Parte da assimetria medida (≈${dec(overall.poseComponent, 1)}% da DIP) é explicada pela posição da cabeça, não pela anatomia.`);
  if (lightingAffected) notes.push('A iluminação está desigual entre os lados: sombras podem simular diferenças de volume.');
  if (Object.values(exprByRegion).some(Boolean)) notes.push('Há sinais de expressão assimétrica; regiões afetadas devem ser reavaliadas com rosto neutro.');
  return { frame, overall, regions, vertical, deviation, halfFaceRatio, notes };
}

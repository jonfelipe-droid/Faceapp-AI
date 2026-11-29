/**
 * Future Face — modelo ILUSTRATIVO de envelhecimento facial.
 *
 * Representa tendências descritas na literatura (descida e perda de volume do compartimento malar,
 * aprofundamento do sulco lacrimal e nasolabial, formação de "jowls", descida da cauda da sobrancelha,
 * afinamento do vermelhão labial, queda discreta da ponta nasal, perda de definição cervicomandibular,
 * aumento de linhas, irregularidade de textura e de pigmentação). Magnitudes são ilustrativas.
 *
 * NÃO é previsão individual: o envelhecimento varia com genética, saúde, peso, sol, tabagismo e outros
 * fatores. As estratégias são cenários HIPOTÉTICOS e não garantem nenhum resultado futuro.
 */
import { EYE_R, mirrorIndex } from '../landmarks/anatomy';
import type { Control, D3, OpOutput, ShadeSpec, SimParams } from '../simulation/operators';

export type Horizon = 0 | 5 | 10 | 15 | 20;
export const HORIZONS: Horizon[] = [0, 5, 10, 15, 20];

export interface AgingFactors {
  /** idade atual informada pelo usuário (opcional) */
  age: number | null;
  sun: 'baixa' | 'moderada' | 'alta';
  smoking: boolean;
}

export type Strategy = 'none' | 'conservative' | 'alternative';

export const STRATEGY_LABEL: Record<Strategy, string> = {
  none: 'Sem intervenção simulada',
  conservative: 'Estratégia conservadora hipotética',
  alternative: 'Estratégia alternativa (seu cenário do simulador)',
};

export const STRATEGY_NOTE: Record<Strategy, string> = {
  none: 'Envelhecimento natural ilustrativo, sem nenhuma intervenção.',
  conservative:
    'Hipótese: fotoproteção e cuidados de pele consistentes. Estudos populacionais associam fotoproteção a menor fotoenvelhecimento da PELE; aqui isso reduz apenas o componente de pele. Não altera o envelhecimento estrutural.',
  alternative:
    'Hipótese: aplica sobre a projeção o cenário montado no Simulador. Ilustra a combinação visual — não indica durabilidade dos procedimentos nem que eles impedem o envelhecimento.',
};

/** Ritmo relativo por faixa etária (alterações estruturais tendem a acelerar após os 40). */
export function ageRate(age: number | null): number {
  if (age === null) return 1;
  if (age < 30) return 0.6;
  if (age < 40) return 0.85;
  if (age < 50) return 1;
  if (age < 60) return 1.15;
  return 1.25;
}

const bil = (list: [number, D3][], k: number): Control[] => {
  const out: Control[] = [];
  for (const [i, d] of list) {
    const v: D3 = [d[0] * k, d[1] * k, d[2] * k];
    out.push({ i, d: v });
    const m = mirrorIndex(i);
    if (m !== i) out.push({ i: m, d: v });
  }
  return out;
};
const bilShade = (s: ShadeSpec): ShadeSpec[] => [
  s,
  { ...s, at: s.at.map(mirrorIndex), offset: s.offset ? [-s.offset[0], s.offset[1]] : undefined, angle: s.angle !== undefined ? -s.angle : undefined, ref: s.ref?.map(mirrorIndex) },
];
const EYES = [...EYE_R, 468];

/** Operador estrutural por DÉCADA equivalente (k = décadas efetivas). */
export function agingStructure(k: number): OpOutput {
  return {
    controls: bil(
      [
        // compartimento malar: desce, perde projeção
        [117, [-0.004, 0.02, -0.012]], [118, [-0.003, 0.018, -0.012]], [50, [0, 0.016, -0.01]], [101, [0, 0.014, -0.01]], [123, [0, 0.012, -0.006]],
        // jowls / contorno mandibular
        [150, [0.01, 0.014, 0]], [149, [0.008, 0.016, 0]], [176, [0.004, 0.012, 0]], [136, [0.008, 0.008, 0]], [214, [0.006, 0.012, 0]], [212, [0.004, 0.01, 0]],
        // cauda da sobrancelha
        [70, [0, 0.01, 0]], [46, [0, 0.01, 0]], [63, [0, 0.007, 0]],
        // comissuras e vermelhão (afinamento)
        [61, [0, 0.006, 0]], [0, [0, 0.006, -0.004]], [37, [0, 0.005, -0.004]], [17, [0, -0.005, -0.004]], [84, [0, -0.004, -0.003]],
        // ponta nasal e mento
        [1, [0, 0.006, 0]], [19, [0, 0.006, 0]], [152, [0, 0.006, 0]],
      ],
      k,
    ),
    anchors: [...new Set([...EYES, ...EYES.map(mirrorIndex), 9, 168, 2, 164, 234, 454, 10, 151])],
    radius: 0.4,
    shading: [
      // sombras que tendem a se aprofundar
      ...bilShade({ at: [121, 120, 232, 231], r: [0.13, 0.05], angle: 28, kind: 'gain', amount: -0.05 * k }),
      ...bilShade({ at: [203, 206, 216], r: [0.16, 0.05], angle: 60, kind: 'gain', amount: -0.04 * k }),
      ...bilShade({ at: [57, 43, 106], r: [0.1, 0.04], angle: 70, kind: 'gain', amount: -0.035 * k }),
      ...bilShade({ at: [21, 54, 162], r: [0.12, 0.12], kind: 'gain', amount: -0.025 * k }),
      ...bilShade({ at: [187, 147], r: [0.12, 0.1], kind: 'gain', amount: -0.025 * k }),
      ...bilShade({ at: [136, 150], offset: [0, 0.06], r: [0.2, 0.06], angle: 35, kind: 'gain', amount: 0.02 * k }),
    ],
  };
}

/** Parâmetros de pele no shader: negativos = acentuação (envelhecimento). */
export interface SkinShaderParams {
  texture: number;
  spots: number;
  wrinkles: number;
  redness: number;
  tone: number;
}

export interface AgingScenario {
  years: Horizon;
  strategy: Strategy;
  /** décadas efetivas aplicadas à estrutura */
  structural: number;
  skin: SkinShaderParams;
  /** parâmetros do simulador somados (estratégia alternativa) */
  extra: SimParams;
  notes: string[];
}

export function buildAgingScenario(years: Horizon, factors: AgingFactors, strategy: Strategy, simulatorParams: SimParams = {}): AgingScenario {
  const decades = (years / 10) * ageRate(factors.age);
  const sunK = factors.sun === 'alta' ? 1.25 : factors.sun === 'baixa' ? 0.85 : 1;
  const smokeK = factors.smoking ? 1.25 : 1;
  let skinK = decades * sunK * smokeK;
  if (strategy === 'conservative') skinK *= 0.75;
  const skin: SkinShaderParams = {
    texture: -Math.min(1, 0.3 * skinK),
    spots: -Math.min(1, 0.35 * skinK * sunK),
    wrinkles: -Math.min(1, 0.45 * skinK),
    redness: 0,
    tone: -Math.min(1, 0.25 * skinK),
  };
  const notes = [
    'Projeção ilustrativa — não é previsão médica individual.',
    'O envelhecimento varia com genética, saúde, peso, exposição solar, tabagismo e outros fatores.',
    STRATEGY_NOTE[strategy],
  ];
  if (factors.age === null) notes.push('Idade não informada: usado ritmo médio.');
  return { years, strategy, structural: decades, skin, extra: strategy === 'alternative' ? simulatorParams : {}, notes };
}

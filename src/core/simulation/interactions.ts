/**
 * CAMADA EXPLÍCITA DE INTERAÇÕES ANATÔMICAS (briefing, item 9).
 *
 * Princípio: uma alteração só afeta outra região quando existe uma RELAÇÃO ANATÔMICA documentada, com
 * peso e regra; estruturas que devem permanecer independentes NÃO se movem automaticamente — e isso é
 * verificado por testes (tests/unit/operators.test.ts), não só declarado.
 *
 * Tipos de relação:
 *  - 'sombreamento': efeito de luz/sombra na região relacionada (peso = fração do efeito de origem);
 *  - 'metrica': a relação aparece nas MEDIDAS recalculadas (ex.: linha E, ângulo nasolabial), sem mover a
 *    outra estrutura — é percepção/proporção, não deslocamento;
 *  - 'geometria': continuidade geométrica entre estruturas vizinhas (verificada, sem acoplamento extra);
 *  - 'independente': estrutura que deve ficar fixa (tolerância em DIP).
 * Nenhum acoplamento GEOMÉTRICO novo foi criado sem fundamento: os existentes foram formalizados aqui.
 * Os pesos de sombreamento vêm de interactionWeights.ts (fonte única, usada também pelos operadores).
 */
import { BROW_L, BROW_R, EYE_L, EYE_R, JAW_L, JAW_R, LIPS_OUTER, mirrorList, type RegionId } from '../landmarks/anatomy';
import { INTERACTION_WEIGHTS } from './interactionWeights';

export type InteractionKind = 'sombreamento' | 'metrica' | 'geometria';

export interface InteractionRule {
  id: string;
  from: { proc: string; param?: string };
  to: RegionId;
  kind: InteractionKind;
  /** fração do efeito transmitida (apenas quando o acoplamento é numérico); null = relação perceptiva/métrica */
  weight: number | null;
  rationale: string;
  /** como a regra é verificada */
  verifiedBy: string;
}

export const INTERACTIONS: InteractionRule[] = [
  {
    id: 'malar→infraorbital', from: { proc: 'malar', param: 'intensity' }, to: 'infraorbital', kind: 'sombreamento', weight: INTERACTION_WEIGHTS.malarToInfraorbitalShadow,
    rationale: 'Suporte da região malar torna contínua a transição olheira–bochecha: atenua a sombra por depressão (não a pigmentação).',
    verifiedBy: 'operators.test.ts: a luminância infraorbital escurecida aumenta com o volume malar e não muda com malar = 0',
  },
  {
    id: 'malar→nasolabial', from: { proc: 'malar', param: 'intensity' }, to: 'nasolabial', kind: 'sombreamento', weight: INTERACTION_WEIGHTS.malarToNasolabialShadow,
    rationale: 'Suporte do terço médio pode suavizar levemente a sombra do sulco nasolabial.',
    verifiedBy: 'operators.test.ts: acoplamento de superfície do operador = peso declarado',
  },
  {
    id: 'chin→lips (linha E)', from: { proc: 'chin' }, to: 'lips', kind: 'metrica', weight: null,
    rationale: 'Projeção do mento altera a relação lábio inferior–queixo no perfil (linha E de Ricketts) sem mover os lábios.',
    verifiedBy: 'simulation.test.ts (perfil estimado) e operators.test.ts: lábios fixos',
  },
  {
    id: 'chin→nose (perfil)', from: { proc: 'chin' }, to: 'nose', kind: 'metrica', weight: null,
    rationale: 'Mento mais projetado reduz a dominância visual do nariz no perfil (convexidade facial); o nariz não se move.',
    verifiedBy: 'operators.test.ts: nariz fixo; convexidade facial muda',
  },
  {
    id: 'rhinoplasty(rotação)→lips (nasolabial)', from: { proc: 'rhinoplasty', param: 'tipRotation' }, to: 'lips', kind: 'metrica', weight: null,
    rationale: 'Rotação da ponta altera o ângulo nasolabial; o lábio superior permanece independente.',
    verifiedBy: 'simulation.test.ts (ângulo nasolabial) e operators.test.ts: lábios fixos',
  },
  {
    id: 'brow→orbital (abertura do olhar)', from: { proc: 'brow' }, to: 'orbital', kind: 'metrica', weight: null,
    rationale: 'Posição da sobrancelha muda a abertura visual do olhar (distância sobrancelha–pálpebra) sem mover os olhos.',
    verifiedBy: 'operators.test.ts: medida de altura da sobrancelha aumenta; olhos fixos',
  },
  {
    id: 'jaw↔chin (continuidade do contorno)', from: { proc: 'jaw' }, to: 'chin', kind: 'geometria', weight: null,
    rationale: 'Mandíbula e mento formam um contorno inferior contínuo: a combinação não pode criar degrau.',
    verifiedBy: 'operators.test.ts: variação entre pontos consecutivos do contorno < 0,02 DIP com mandíbula + mento juntos',
  },
];

/** Grupos de landmarks de estruturas que podem precisar permanecer independentes. */
export const LANDMARK_GROUPS: Record<string, number[]> = {
  olhos: [...EYE_R, ...EYE_L, 468, 473],
  sobrancelhas: [...BROW_R, ...BROW_L],
  'nariz (ponta/dorso)': [1, 4, 5, 6, 195, 197, 168, 19, 94, 2],
  lábios: [...LIPS_OUTER],
  comissuras: [61, 291],
  mento: [152, 175, 199, 200, 18],
  'mandíbula D': JAW_R,
  'mandíbula E': JAW_L,
  testa: [10, 151, 9, 8, 21, 251, 54, 284],
  'malar D': [117, 118, 123, 116, 50],
  'malar E': mirrorList([117, 118, 123, 116, 50]),
};

export interface IndependenceRule {
  /** grupos que NÃO devem se mover (deslocamento máximo ≤ tolDip em qualquer vista testada) */
  fixed: string[];
  tolDip: number;
  reason: string;
}

/** Tolerância: 0,012 DIP ≈ 1,4 px num rosto de 118 px entre os olhos. */
const TOL = 0.012;

/**
 * LIMITE DO MOTOR 2D em vistas giradas: o campo de deslocamento é definido no plano da imagem, e em vistas
 * oblíquas estruturas de PROFUNDIDADES diferentes se sobrepõem na imagem (o nariz sobre a bochecha, a
 * ponta do nariz junto ao contorno do lado distante). Um ponto nessa situação — landmark do lado distante
 * (âncora removida pela porta de profundidade, ver GATE_*) ou oculto — não pode ser fixado sem prender o
 * campo do lado próximo (dobra a malha); por isso a independência estrita (TOL) é exigida dos pontos
 * visíveis e na mesma profundidade, e dos demais exige-se apenas este limite superior. Medido: ≤ 0,039.
 */
export const DEPTH_OVERLAP_TOL_DIP = 0.045;
const OLHOS_SOBR = ['olhos', 'sobrancelhas'];

export const INDEPENDENT: Record<string, IndependenceRule> = {
  brow: { fixed: ['olhos', 'nariz (ponta/dorso)', 'lábios', 'comissuras', 'mento', 'mandíbula D', 'mandíbula E'], tolDip: TOL, reason: 'a posição da sobrancelha não desloca olhos, nariz, boca nem contorno' },
  chin: { fixed: [...OLHOS_SOBR, 'nariz (ponta/dorso)', 'lábios', 'comissuras'], tolDip: TOL, reason: 'o mento não move nariz nem boca: a relação é métrica (perfil)' },
  jaw: { fixed: [...OLHOS_SOBR, 'nariz (ponta/dorso)', 'lábios', 'comissuras'], tolDip: TOL, reason: 'a mandíbula não move a parte central do rosto' },
  contour: { fixed: [...OLHOS_SOBR, 'nariz (ponta/dorso)', 'lábios', 'comissuras'], tolDip: TOL, reason: 'o afinamento inferior não move a parte central do rosto' },
  malar: { fixed: [...OLHOS_SOBR, 'nariz (ponta/dorso)', 'lábios', 'comissuras', 'mento'], tolDip: TOL, reason: 'o volume malar não move olhos, nariz nem boca' },
  cheek: { fixed: [...OLHOS_SOBR, 'nariz (ponta/dorso)', 'lábios', 'comissuras', 'mento'], tolDip: TOL, reason: 'o volume da bochecha não move olhos, nariz nem boca' },
  lips: { fixed: [...OLHOS_SOBR, 'nariz (ponta/dorso)', 'comissuras', 'mento'], tolDip: TOL, reason: 'o preenchimento labial não move o nariz (relação nasolabial é métrica) nem as comissuras' },
  rhinomodel: { fixed: [...OLHOS_SOBR, 'lábios', 'comissuras', 'mento', 'mandíbula D', 'mandíbula E'], tolDip: TOL, reason: 'o preenchimento nasal só atua no nariz' },
  rhinoplasty: { fixed: [...OLHOS_SOBR, 'lábios', 'comissuras', 'mento', 'mandíbula D', 'mandíbula E'], tolDip: TOL, reason: 'a rinoplastia só atua no nariz; o lábio superior é independente' },
  tearTrough: { fixed: [...OLHOS_SOBR, 'nariz (ponta/dorso)', 'lábios', 'mento'], tolDip: TOL, reason: 'a olheira não move os olhos' },
  lidCheek: { fixed: [...OLHOS_SOBR, 'nariz (ponta/dorso)', 'lábios', 'mento'], tolDip: TOL, reason: 'a transição pálpebra–bochecha não move os olhos' },
};

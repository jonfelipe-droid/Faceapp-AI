/**
 * Operadores de simulação. Cada procedimento é modelado como DESLOCAMENTOS 3D no referencial da face
 * (lateral, vertical, projeção) aplicados a landmarks anatômicos específicos, com ÂNCORAS que mantêm
 * fixas as estruturas de identidade (olhos, comissuras, etc.). O mesmo operador produz efeito coerente
 * em qualquer vista porque o deslocamento 3D é projetado pela rotação da cabeça daquela vista.
 *
 * Magnitudes em unidades de DIP (distância interpupilar ≈ 62 mm em adultos): 0,05 DIP ≈ 3 mm.
 * As magnitudes máximas foram limitadas para manter o campo injetivo (sem dobras) — ver testes.
 * Volume em foto 2D é percebido principalmente por luz/sombra: efeitos de sombreamento são marcados
 * como ILUSTRATIVOS.
 */
import { mirrorIndex, mirrorList, type RegionId } from '../landmarks/anatomy';
import { agingStructure } from '../aging/model';
import { INTERACTION_WEIGHTS } from './interactionWeights';
import { scaleControls, volumeControls } from './volume';

export type SimCategory = 'volume' | 'nose' | 'orbital' | 'skin' | 'aging';

export interface ParamDef {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  hint?: string;
}

/** [lateral(+ = para fora), vertical(+ = para baixo), projeção(+ = para a frente)] em DIP por unidade de parâmetro */
export type D3 = [number, number, number];

export interface Control {
  i: number;
  d: D3;
}

export interface ShadeSpec {
  /** landmarks cujo centróide define o centro (na imagem da vista) */
  at: number[];
  /** deslocamento do centro no referencial facial (DIP) */
  offset?: [number, number];
  /** semi-eixos (DIP) */
  r: [number, number];
  /** rotação da elipse (graus, sentido horário na imagem) */
  angle?: number;
  /** 'fill' clareia sombras em direção à luminância de referência; 'gain' multiplica a luminância */
  kind: 'fill' | 'gain';
  amount: number;
  /** região de referência para 'fill' (polígono de landmarks) */
  ref?: number[];
}

export interface OpOutput {
  controls: Control[];
  anchors: number[];
  /** raio de suporte (DIP) */
  radius: number;
  shading: ShadeSpec[];
  /** efeito previsto sobre métricas de superfície (fração da sombra residual que é atenuada) */
  surface?: Partial<Record<'infraorbitalShadow' | 'nasolabialShadow', number>>;
}

/**
 * Tipo de modelo de uma simulação (briefing, item 8): distingue deslocamento de estruturas, aumento e redução
 * de volume, alteração de contorno e luz/sombra. 'pele' é processamento de imagem restrito às áreas de pele.
 */
export type ProcedureModel = 'deslocamento' | 'aumentoVolume' | 'reducaoVolume' | 'contorno' | 'luzSombra' | 'pele';

export const MODEL_LABEL: Record<ProcedureModel, string> = {
  deslocamento: 'deslocamento de estruturas',
  aumentoVolume: 'aumento de volume (ao longo da normal)',
  reducaoVolume: 'redução de volume',
  contorno: 'alteração de contorno',
  luzSombra: 'luz e sombra (ilustrativo; não é volume real)',
  pele: 'processamento de pele (ilustrativo)',
};

export interface ProcedureSim {
  id: string;
  label: string;
  category: SimCategory;
  region: RegionId;
  kind: 'geometric' | 'skin';
  summary: string;
  params: ParamDef[];
  illustrative: boolean;
  /** tipos de modelo usados na simulação */
  models: ProcedureModel[];
  /** categoria clínica (para o motor de recomendação) */
  clinical: 'naoInvasivo' | 'minimamenteInvasivo' | 'cirurgico' | 'dermatologico';
  limitations: string[];
  secondary: { region: RegionId; effect: string }[];
  build?: (p: Record<string, number>) => OpOutput;
}

const EYE_ANCHORS = [33, 133, 159, 145, 160, 158, 144, 153, 7, 163, 154, 155, 246, 161, 173, 157, 468, 473];
const withMirror = (l: number[]) => [...new Set([...l, ...l.map(mirrorIndex)])];
export const ANCHORS_EYES = withMirror(EYE_ANCHORS);

/** Aplica controles bilaterais: o lado esquerdo recebe o espelho (lateral já é "para fora" nos dois lados). */
function bilateral(list: [number, D3][], k: number): Control[] {
  const out: Control[] = [];
  for (const [i, d] of list) {
    const scaled: D3 = [d[0] * k, d[1] * k, d[2] * k];
    out.push({ i, d: scaled });
    const m = mirrorIndex(i);
    if (m !== i) out.push({ i: m, d: scaled });
  }
  return out;
}
function bilateralShade(s: ShadeSpec): ShadeSpec[] {
  return [s, { ...s, at: s.at.map(mirrorIndex), offset: s.offset ? [-s.offset[0], s.offset[1]] : undefined, angle: s.angle !== undefined ? -s.angle : undefined, ref: s.ref?.map(mirrorIndex) }];
}

const intensity = (label = 'Intensidade'): ParamDef => ({ id: 'intensity', label, min: 0, max: 1, step: 0.01, default: 0 });

const MALAR_REF = [34, 143, 111, 117, 118, 119, 101, 50, 123, 227];
/** centro (landmarks) da eminência malar do lado direito; o esquerdo é o espelho */
const MALAR_CENTER = [117, 118, 123, 50];
/** dorso e lateral do nariz: em vistas oblíquas o nariz se projeta sobre a bochecha próxima e deve ficar fixo */
const NOSE_FLANK = [1, 4, 5, 6, 19, 94, 195, 197];
const MALAR_ANCHORS = withMirror([145, 153, 144, 374, 129, 1, 61, 172, 162, 127, 205, 206, 2, ...NOSE_FLANK, ...EYE_ANCHORS]);
const CHEEK_CENTER = [205, 187, 206, 147];
const CHEEK_ANCHORS = withMirror([117, 123, 61, 203, 129, 172, 234, 93, 152, 2, ...NOSE_FLANK, ...EYE_ANCHORS]);

export const PROCEDURES: ProcedureSim[] = [
  // ======================= VOLUME E CONTORNO =======================
  {
    id: 'chin',
    label: 'Queixo (mento)',
    category: 'volume',
    region: 'chin',
    kind: 'geometric',
    models: ['deslocamento', 'contorno'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula aumento da projeção e/ou do comprimento do mento (ex.: preenchimento ou, para maiores mudanças, mentoplastia).',
    params: [
      { id: 'projection', label: 'Projeção do mento', min: 0, max: 1, step: 0.01, default: 0, hint: 'Avanço para a frente — mais visível no perfil' },
      { id: 'length', label: 'Comprimento vertical', min: 0, max: 1, step: 0.01, default: 0, hint: 'Alongamento do queixo — visível de frente' },
    ],
    illustrative: false,
    limitations: [
      'Modela tecidos moles por deslocamento geométrico; não representa osso nem a espessura real de tecido.',
      'No perfil depende da profundidade inferida pelo modelo, salvo quando há foto de perfil.',
    ],
    secondary: [
      { region: 'face', effect: 'Altera a proporção do terço inferior' },
      { region: 'nose', effect: 'Queixo mais projetado reduz a dominância visual do nariz no perfil' },
      { region: 'lips', effect: 'Modifica a relação lábio inferior–queixo (linha E)' },
      { region: 'jaw', effect: 'Muda a continuidade do contorno mandibular anterior' },
    ],
    build: ({ projection = 0, length = 0 }) => ({
      controls: [
        ...bilateral(
          [
            [175, [0, 0.01, 0.11]], [199, [0, 0.005, 0.09]], [152, [0, 0.015, 0.07]], [200, [0, 0, 0.045]], [18, [0, 0, 0.012]],
            [171, [0, 0.005, 0.07]], [208, [0, 0, 0.065]], [148, [0, 0.008, 0.05]], [176, [0, 0.005, 0.035]],
            [140, [0, 0, 0.04]], [201, [0, 0, 0.045]], [32, [0, 0, 0.03]],
          ],
          projection,
        ),
        ...bilateral(
          [
            [152, [0, 0.07, 0]], [175, [0, 0.06, 0]], [199, [0, 0.04, 0]], [200, [0, 0.018, 0]],
            [148, [0, 0.05, 0]], [176, [0, 0.033, 0]], [171, [0, 0.05, 0]], [208, [0, 0.035, 0]], [140, [0, 0.025, 0]],
          ],
          length,
        ),
      ],
      anchors: withMirror([17, 14, 13, 0, 61, 84, 91, 146, 181, 2, 1, 172, 58, 150, 136, 205, 214, ...EYE_ANCHORS]),
      radius: 0.55,
      shading: [{ at: [175, 199], r: [0.13, 0.08], kind: 'gain', amount: 0.035 * Math.max(projection, length) }],
    }),
  },
  {
    id: 'jaw',
    label: 'Definição mandibular',
    category: 'volume',
    region: 'jaw',
    kind: 'geometric',
    models: ['contorno', 'luzSombra'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula maior definição do contorno e do ângulo mandibular.',
    params: [intensity('Definição do contorno'), { id: 'angle', label: 'Ênfase no ângulo mandibular', min: 0, max: 1, step: 0.01, default: 0 }],
    illustrative: true,
    limitations: ['A definição é parcialmente representada por sombreamento ilustrativo sob a borda mandibular.', 'O ângulo goníaco ósseo não é observável em fotos.'],
    secondary: [
      { region: 'face', effect: 'Aumenta a largura percebida da parte inferior do rosto' },
      { region: 'cervical', effect: 'Melhora a separação visual entre mandíbula e pescoço' },
      { region: 'chin', effect: 'Altera a transição entre corpo mandibular e mento' },
    ],
    build: ({ intensity: t = 0, angle = 0 }) => ({
      controls: [
        ...bilateral(
          [
            [132, [0.012, 0.006, 0]], [58, [0.022, 0.012, 0.008]], [172, [0.024, 0.016, 0.01]], [136, [0.016, 0.014, 0.008]],
            [150, [0.008, 0.012, 0.006]], [149, [0.004, 0.008, 0.004]],
          ],
          t,
        ),
        ...bilateral([[58, [0.028, 0.012, 0]], [172, [0.035, 0.024, 0]], [136, [0.015, 0.016, 0]]], angle),
      ],
      anchors: withMirror([152, 175, 199, 61, 205, 234, 93, 147, 187, 214, 17, ...EYE_ANCHORS]),
      radius: 0.65, // 1,45× o raio original (0,45): estudo de sensibilidade da RBF — a razão de área mínima da silhueta sobe de 0,07 para ≈ 0,5 com vazamento ≤ 1 px
      shading: [
        ...bilateralShade({ at: [136, 150], offset: [0, 0.07], r: [0.2, 0.05], angle: 35, kind: 'gain', amount: -0.08 * Math.max(t, angle) }),
        ...bilateralShade({ at: [172, 136], offset: [0, -0.02], r: [0.14, 0.04], angle: 55, kind: 'gain', amount: 0.03 * Math.max(t, angle) }),
      ],
    }),
  },
  {
    id: 'malar',
    label: 'Volume malar',
    category: 'volume',
    region: 'malar',
    kind: 'geometric',
    models: ['aumentoVolume', 'luzSombra'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula aumento de suporte/projeção da região malar (maçãs do rosto).',
    params: [intensity('Volume malar')],
    illustrative: false,
    limitations: ['No frontal, o volume é percebido sobretudo pela luz: realce ilustrativo sobre a eminência malar.'],
    secondary: [
      { region: 'infraorbital', effect: 'Suaviza a transição olheira–bochecha (menos sombra infraorbital)' },
      { region: 'nasolabial', effect: 'Suporte do terço médio pode suavizar levemente o sulco nasolabial' },
      { region: 'cheek', effect: 'Redistribui o volume percebido da bochecha' },
      { region: 'face', effect: 'Aumenta a largura do terço médio e altera o formato do rosto' },
    ],
    // MODELO DE VOLUME: pico gaussiano ao longo da normal da superfície sobre a eminência malar (ver volume.ts)
    build: ({ intensity: t = 0 }) => ({
      controls: scaleControls(volumeControls({ centers: [MALAR_CENTER, mirrorList(MALAR_CENTER)], sigmaDip: 0.13, amountDip: 0.1, exclude: new Set(MALAR_ANCHORS) }), t),
      anchors: MALAR_ANCHORS,
      radius: 0.45,
      shading: [
        ...bilateralShade({ at: [117, 118, 123, 50], offset: [0, -0.02], r: [0.17, 0.1], angle: -20, kind: 'gain', amount: 0.055 * t }),
        ...bilateralShade({ at: [121, 120, 119, 230, 231], r: [0.15, 0.06], angle: 25, kind: 'fill', amount: INTERACTION_WEIGHTS.malarToInfraorbitalShadow * t, ref: MALAR_REF }),
      ],
      surface: { infraorbitalShadow: INTERACTION_WEIGHTS.malarToInfraorbitalShadow * t, nasolabialShadow: INTERACTION_WEIGHTS.malarToNasolabialShadow * t },
    }),
  },
  {
    id: 'cheek',
    label: 'Volume das bochechas',
    category: 'volume',
    region: 'cheek',
    kind: 'geometric',
    models: ['aumentoVolume', 'reducaoVolume', 'luzSombra'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula bochechas mais cheias (positivo) ou mais afinadas (negativo).',
    params: [{ id: 'volume', label: 'Volume (− afinar / + preencher)', min: -1, max: 1, step: 0.01, default: 0 }],
    illustrative: true,
    limitations: ['Representação ilustrativa: o volume real depende de gordura, músculo e osso, não observáveis na foto.'],
    secondary: [
      { region: 'face', effect: 'Altera a largura do terço médio-inferior' },
      { region: 'malar', effect: 'Afinar a bochecha aumenta o contraste com a região malar' },
    ],
    // MODELO DE VOLUME (aumento e redução): pico gaussiano ao longo da normal sobre a bochecha
    build: ({ volume = 0 }) => ({
      controls: scaleControls(volumeControls({ centers: [CHEEK_CENTER, mirrorList(CHEEK_CENTER)], sigmaDip: 0.16, amountDip: 0.068, exclude: new Set(CHEEK_ANCHORS) }), volume),
      anchors: CHEEK_ANCHORS,
      radius: 0.4,
      shading: bilateralShade({ at: [187, 205, 147], r: [0.14, 0.12], kind: 'gain', amount: volume < 0 ? 0.06 * volume : 0.025 * volume }),
    }),
  },
  {
    id: 'lips',
    label: 'Lábios',
    category: 'volume',
    region: 'lips',
    kind: 'geometric',
    models: ['aumentoVolume'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula preenchimento labial com controle independente do lábio superior e inferior.',
    params: [
      { id: 'upper', label: 'Lábio superior', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'lower', label: 'Lábio inferior', min: 0, max: 1, step: 0.01, default: 0 },
    ],
    illustrative: false,
    limitations: ['Não simula mudança de cor, contorno do arco do cupido nem assimetrias de injeção.'],
    secondary: [
      { region: 'perioral', effect: 'Altera a região perioral e o filtro' },
      { region: 'face', effect: 'Modifica a proporção lábio superior : inferior e o terço inferior' },
      { region: 'chin', effect: 'Lábios mais projetados mudam a relação com o queixo no perfil' },
    ],
    build: ({ upper = 0, lower = 0 }) => ({
      controls: [
        ...bilateral([[0, [0, -0.03, 0.03]], [37, [0, -0.028, 0.025]], [39, [0, -0.02, 0.02]], [40, [0, -0.012, 0.012]], [185, [0, -0.005, 0.006]], [13, [0, -0.003, 0.02]], [82, [0, -0.003, 0.018]], [81, [0, -0.002, 0.014]]], upper),
        ...bilateral([[17, [0, 0.04, 0.03]], [84, [0, 0.036, 0.027]], [181, [0, 0.026, 0.02]], [91, [0, 0.014, 0.012]], [146, [0, 0.005, 0.006]], [14, [0, 0.003, 0.02]], [87, [0, 0.003, 0.018]], [178, [0, 0.002, 0.014]]], lower),
      ],
      anchors: withMirror([61, 78, 2, 164, 98, 18, 200, 199, 1, 57, 43, ...EYE_ANCHORS]),
      radius: 0.24,
      shading: [{ at: [17, 14], offset: [0, 0.01], r: [0.12, 0.03], kind: 'gain', amount: 0.03 * lower }],
    }),
  },
  {
    id: 'contour',
    label: 'Contorno facial (afinamento inferior)',
    category: 'volume',
    region: 'jaw',
    kind: 'geometric',
    models: ['contorno', 'reducaoVolume'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula afinamento visual da parte inferior do rosto (ex.: redução de volume do masseter).',
    params: [intensity('Afinamento')],
    illustrative: false,
    limitations: ['Representa mudança de contorno, não a causa (músculo, gordura ou osso).'],
    secondary: [
      { region: 'face', effect: 'Altera o formato (ex.: quadrado → oval) e a razão mandíbula/zigoma' },
      { region: 'malar', effect: 'Aumenta o destaque relativo das maçãs do rosto' },
    ],
    build: ({ intensity: t = 0 }) => ({
      controls: bilateral(
        [[132, [-0.012, 0, 0]], [58, [-0.03, 0, 0]], [172, [-0.04, 0, 0]], [136, [-0.035, 0, 0]], [150, [-0.022, 0, 0]], [149, [-0.01, 0, 0]], [138, [-0.02, 0, 0]], [135, [-0.022, 0, 0]], [169, [-0.015, 0, 0]]],
        t,
      ),
      anchors: withMirror([234, 93, 152, 175, 148, 176, 61, 205, 187, 123, ...EYE_ANCHORS]),
      radius: 0.4,
      shading: [],
    }),
  },
  // ======================= NARIZ =======================
  {
    id: 'rhinomodel',
    label: 'Rinomodelação (preenchimento)',
    category: 'nose',
    region: 'nose',
    kind: 'geometric',
    models: ['aumentoVolume'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula preenchimento nasal: apenas ACRESCENTA volume (raiz, sustentação da ponta, camuflagem do dorso).',
    params: [
      { id: 'radix', label: 'Raiz nasal (násio)', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'tip', label: 'Sustentação da ponta', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'dorsum', label: 'Camuflagem do dorso', min: 0, max: 1, step: 0.01, default: 0 },
    ],
    illustrative: false,
    limitations: [
      'Preenchimento não reduz giba, largura nem ponta: não substitui a rinoplastia.',
      'O nariz é área de risco vascular para preenchedores (complicação rara, porém grave): exige avaliação de profissional experiente.',
      'Efeito visível sobretudo no perfil e na vista oblíqua.',
    ],
    secondary: [
      { region: 'face', effect: 'Altera a leitura do perfil e o ângulo nasofrontal' },
      { region: 'chin', effect: 'Muda a relação nariz–queixo (linha E)' },
    ],
    build: ({ radix = 0, tip = 0, dorsum = 0 }) => ({
      controls: [
        ...bilateral([[168, [0, 0, 0.035]], [6, [0, 0, 0.025]], [197, [0, 0, 0.01]], [8, [0, 0, 0.012]]], radix),
        ...bilateral([[1, [0, -0.008, 0.022]], [4, [0, -0.004, 0.018]], [19, [0, -0.012, 0.016]]], tip),
        ...bilateral([[6, [0, 0, 0.012]], [197, [0, 0, 0.018]], [195, [0, 0, 0.015]], [5, [0, 0, 0.01]]], dorsum),
      ],
      anchors: withMirror([9, 129, 64, 98, 2, 164, 0, 193, 245, 205, 203, ...EYE_ANCHORS]),
      radius: 0.26,
      shading: [],
    }),
  },
  {
    id: 'rhinoplasty',
    label: 'Rinoplastia (simulação cirúrgica)',
    category: 'nose',
    region: 'nose',
    kind: 'geometric',
    models: ['deslocamento', 'reducaoVolume', 'contorno'],
    clinical: 'cirurgico',
    summary: 'Simula mudanças estruturais possíveis apenas com cirurgia: redução de giba e de largura, projeção e rotação da ponta.',
    params: [
      { id: 'hump', label: 'Redução da giba dorsal', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'tipProjection', label: 'Projeção da ponta (− / +)', min: -1, max: 1, step: 0.01, default: 0 },
      { id: 'tipRotation', label: 'Rotação da ponta (− / +)', min: -1, max: 1, step: 0.01, default: 0 },
      { id: 'alar', label: 'Redução da largura alar', min: 0, max: 1, step: 0.01, default: 0 },
    ],
    illustrative: false,
    limitations: [
      'Simulação geométrica de tecidos moles; o resultado cirúrgico depende de pele, cartilagem, osso e cicatrização.',
      'Não substitui o planejamento por cirurgião.',
    ],
    secondary: [
      { region: 'face', effect: 'Altera o perfil e o ângulo nasolabial' },
      { region: 'lips', effect: 'Rotação da ponta muda o ângulo nasolabial e a leitura do lábio superior' },
      { region: 'chin', effect: 'Nariz menos projetado equilibra a relação com o queixo' },
    ],
    build: ({ hump = 0, tipProjection = 0, tipRotation = 0, alar = 0 }) => ({
      controls: [
        ...bilateral([[6, [0, 0, -0.012]], [197, [0, 0, -0.035]], [195, [0, 0, -0.045]], [5, [0, 0, -0.035]], [4, [0, 0, -0.012]]], hump),
        ...bilateral([[1, [0, 0, 0.04]], [4, [0, 0, 0.03]], [19, [0, 0, 0.03]], [5, [0, 0, 0.01]]], tipProjection),
        // rotação coerente ao longo da columela (magnitudes decrescentes da ponta ao subnasal → sem cruzamento)
        ...bilateral([[1, [0, -0.025, 0]], [4, [0, -0.016, 0]], [19, [0, -0.02, 0]], [94, [0, -0.014, 0]], [2, [0, -0.008, 0]]], tipRotation),
        ...bilateral(
          [[129, [-0.045, 0, 0]], [64, [-0.04, 0, 0]], [98, [-0.03, 0, 0]], [48, [-0.03, 0, 0]], [49, [-0.03, 0, 0]], [102, [-0.035, 0, 0]], [115, [-0.02, 0, 0]], [240, [-0.02, 0, 0]], [75, [-0.02, 0, 0]]],
          alar,
        ),
      ],
      anchors: withMirror([168, 9, 164, 0, 205, 203, 36, 142, 165, ...EYE_ANCHORS]),
      radius: 0.28,
      shading: [],
    }),
  },
  // ======================= REGIÃO ORBITAL =======================
  {
    id: 'tearTrough',
    label: 'Olheiras (sulco lacrimal)',
    category: 'orbital',
    region: 'infraorbital',
    kind: 'geometric',
    models: ['aumentoVolume', 'luzSombra'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula redução visual da depressão/sombra do sulco lacrimal.',
    params: [intensity('Suavização do sulco')],
    illustrative: true,
    limitations: [
      'Representado principalmente por atenuação de sombra (ilustrativo).',
      'Olheira pigmentar ou vascular não responde a preenchimento — requer avaliação dermatológica.',
    ],
    secondary: [
      { region: 'malar', effect: 'A transição com a região malar fica mais contínua' },
      { region: 'orbital', effect: 'Altera a leitura de cansaço do olhar' },
    ],
    build: ({ intensity: t = 0 }) => ({
      controls: bilateral([[128, [0, 0, 0.018]], [121, [0, -0.004, 0.02]], [120, [0, -0.004, 0.02]], [119, [0, -0.003, 0.015]], [47, [0, 0, 0.012]]], t),
      anchors: withMirror([...EYE_ANCHORS, 133, 243, 112, 26, 22, 23, 24, 110, 25, 117, 50, 129]),
      radius: 0.22,
      shading: bilateralShade({ at: [121, 120, 232, 231], r: [0.13, 0.055], angle: 28, kind: 'fill', amount: 0.85 * t, ref: MALAR_REF }),
      surface: { infraorbitalShadow: 0.6 * t },
    }),
  },
  {
    id: 'lidCheek',
    label: 'Transição pálpebra–bochecha',
    category: 'orbital',
    region: 'infraorbital',
    kind: 'geometric',
    models: ['aumentoVolume', 'luzSombra'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula suavização do sulco palpebromalar (porção lateral sob o olho).',
    params: [intensity('Suavização da transição')],
    illustrative: true,
    limitations: ['Representado principalmente por atenuação de sombra (ilustrativo).'],
    secondary: [{ region: 'malar', effect: 'Une visualmente pálpebra inferior e maçã do rosto' }],
    build: ({ intensity: t = 0 }) => ({
      controls: bilateral([[228, [0, 0, 0.012]], [229, [0, 0, 0.012]], [111, [0, -0.004, 0.015]], [31, [0, 0, 0.01]]], t),
      anchors: withMirror([...EYE_ANCHORS, 117, 118, 123, 121]),
      radius: 0.2,
      shading: bilateralShade({ at: [228, 229, 111, 31], r: [0.12, 0.05], angle: -10, kind: 'fill', amount: 0.7 * t, ref: MALAR_REF }),
      surface: { infraorbitalShadow: 0.25 * t },
    }),
  },
  {
    id: 'brow',
    label: 'Posição da cauda da sobrancelha',
    category: 'orbital',
    region: 'brows',
    kind: 'geometric',
    models: ['deslocamento'],
    clinical: 'minimamenteInvasivo',
    summary: 'Simula elevação discreta da porção lateral da sobrancelha (ex.: toxina botulínica ou cirurgia).',
    params: [intensity('Elevação lateral')],
    illustrative: false,
    limitations: ['Elevações maiores exigem cirurgia; a simulação não representa a dinâmica muscular.'],
    secondary: [{ region: 'orbital', effect: 'Abre visualmente a região orbital lateral' }],
    build: ({ intensity: t = 0 }) => ({
      controls: bilateral([[70, [0, -0.035, 0]], [63, [0, -0.03, 0]], [105, [0, -0.018, 0]], [46, [0, -0.03, 0]], [53, [0, -0.024, 0]], [52, [0, -0.014, 0]], [66, [0, -0.006, 0]]], t),
      anchors: withMirror([...EYE_ANCHORS, 107, 55, 9, 151, 225, 224, 223, 222, 221, 247, 30, 29, 27, 28]),
      radius: 0.3,
      shading: [],
    }),
  },
  // ======================= ENVELHECIMENTO (interno ao Future Face) =======================
  {
    id: 'aging',
    label: 'Envelhecimento estrutural (ilustrativo)',
    category: 'aging',
    region: 'face',
    kind: 'geometric',
    models: ['deslocamento', 'luzSombra'],
    clinical: 'naoInvasivo',
    summary: 'Tendências estruturais do envelhecimento facial (ilustrativas).',
    params: [{ id: 'decades', label: 'Décadas efetivas', min: 0, max: 2.6, step: 0.05, default: 0 }],
    illustrative: true,
    limitations: ['Projeção ilustrativa; não é previsão individual.'],
    secondary: [],
    build: ({ decades = 0 }) => agingStructure(decades),
  },
  // ======================= PELE (shader) =======================
  {
    id: 'skin',
    label: 'Pele',
    category: 'skin',
    region: 'skin',
    kind: 'skin',
    models: ['pele'],
    clinical: 'dermatologico',
    summary: 'Simula efeitos de tratamentos de pele restritos às áreas de pele (exclui olhos, sobrancelhas, lábios e narinas).',
    params: [
      { id: 'texture', label: 'Textura e poros', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'spots', label: 'Manchas aparentes', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'wrinkles', label: 'Rugas e linhas finas', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'redness', label: 'Vermelhidão', min: 0, max: 1, step: 0.01, default: 0 },
      { id: 'tone', label: 'Uniformidade e luminosidade', min: 0, max: 1, step: 0.01, default: 0 },
    ],
    illustrative: true,
    limitations: [
      'Simulação ilustrativa por separação de frequências: preserva a estrutura do rosto, mas não prevê a resposta individual a tratamentos.',
      'Não diagnostica lesões. Manchas que mudam de cor, tamanho ou forma exigem avaliação dermatológica.',
    ],
    secondary: [],
  },
];

export const PROCEDURE_BY_ID: Record<string, ProcedureSim> = Object.fromEntries(PROCEDURES.map((p) => [p.id, p]));

export const CATEGORY_LABEL: Record<SimCategory, string> = {
  volume: 'Volume e contorno',
  nose: 'Nariz',
  orbital: 'Região orbital',
  skin: 'Pele',
  aging: 'Envelhecimento',
};

/** Parâmetros ativos de um cenário: { procedimentoId: { paramId: valor } } */
export type SimParams = Record<string, Record<string, number>>;

export function isNeutral(params: SimParams): boolean {
  return Object.values(params).every((p) => Object.values(p).every((v) => Math.abs(v) < 1e-9));
}

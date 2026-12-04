/**
 * Faixas de referência antropométricas. São FAIXAS (não um ideal único) derivadas de literatura clássica
 * de antropometria facial de tecidos moles. Variam com etnia, sexo e idade — o motor as usa com peso
 * moderado e nunca como "padrão de beleza". Medidas descritivas (formato) não têm alvo.
 *
 * Fontes gerais: Farkas LG (Anthropometry of the Head and Face, 1994); Powell & Humphreys (Proportions of
 * the Aesthetic Face, 1984); Naini FB (Facial Aesthetics: Concepts and Clinical Diagnosis, 2011);
 * Legan & Burstone (1980); Ricketts (1968); Goode (in Powell & Humphreys).
 */
export interface ReferenceRange {
  min: number;
  max: number;
  ideal?: number;
  /** se false, a medida é apenas descritiva (sem alvo de harmonização) */
  target: boolean;
  /** peso relativo no equilíbrio global (0..1) */
  weight: number;
  source: string;
  note: string;
}

const ETHNIC_NOTE = 'Faixa varia entre populações, sexos e idades; não é padrão de beleza.';

export const REFERENCES: Record<string, ReferenceRange> = {
  upperThird: { min: 29, max: 37, ideal: 33.3, target: false, weight: 0.3, source: 'Terços faciais (Farkas 1994; Naini 2011)', note: 'Depende da linha do cabelo, que varia naturalmente e com o penteado — não é alvo de intervenção.' },
  middleThird: { min: 29.5, max: 37, ideal: 33.3, target: true, weight: 0.5, source: 'Terços faciais (Farkas 1994; Naini 2011)', note: ETHNIC_NOTE },
  lowerThird: { min: 30, max: 38, ideal: 33.3, target: true, weight: 0.6, source: 'Terços faciais (Farkas 1994; Naini 2011)', note: ETHNIC_NOTE },
  midLowerRatio: { min: 0.86, max: 1.12, ideal: 1.0, target: true, weight: 0.8, source: 'Equivalência dos terços médio e inferior (Powell & Humphreys 1984)', note: ETHNIC_NOTE },
  lowerThirdSplit: { min: 0.42, max: 0.6, ideal: 0.5, target: true, weight: 0.6, source: 'Relação 1:2 no terço inferior (Powell & Humphreys 1984)', note: ETHNIC_NOTE },
  noseHeight: { min: 38, max: 47, target: false, weight: 0.3, source: 'Farkas 1994 (n–sn / n–gn)', note: 'Descritiva.' },
  chinHeight: { min: 36, max: 50, target: true, weight: 0.5, source: 'Naini 2011 (altura do mento no terço inferior)', note: ETHNIC_NOTE },
  lipRatio: { min: 1.2, max: 2.0, ideal: 1.6, target: true, weight: 0.6, source: 'Proporção dos vermelhões (Naini 2011; Popenko et al. 2017)', note: 'Lábios mais cheios ou mais finos são variações naturais; preferências culturais variam.' },
  philtrum: { min: 18, max: 30, target: false, weight: 0.3, source: 'Farkas 1994', note: 'Descritiva.' },
  faceWidth: { min: 190, max: 235, target: false, weight: 0.2, source: 'Farkas 1994', note: 'Descritiva (relativa à distância interpupilar).' },
  facialIndex: { min: 80, max: 95, target: false, weight: 0.3, source: 'Índice facial morfológico (Farkas 1994)', note: 'Classifica o formato: euriprosopo (<85), mesoprosopo (85–90), leptoprosopo (>90). Não é escala de atratividade.' },
  intercanthal: { min: 0.85, max: 1.2, ideal: 1.0, target: false, weight: 0.4, source: 'Distância intercantal ≈ largura da fenda palpebral (Farkas 1994)', note: 'Característica estrutural: não é modificada por procedimentos estéticos comuns.' },
  noseWidth: { min: 0.85, max: 1.4, ideal: 1.05, target: true, weight: 0.5, source: 'Largura alar ≈ distância intercantal (cânone neoclássico, Farkas 1994)', note: 'Larguras alares maiores são normais em muitas populações. ' + ETHNIC_NOTE },
  mouthWidth: { min: 1.3, max: 1.75, ideal: 1.5, target: false, weight: 0.3, source: 'Largura da boca ≈ 1,5× largura nasal (Farkas 1994)', note: ETHNIC_NOTE },
  jawWidthRatio: { min: 0.7, max: 0.88, target: true, weight: 0.5, source: 'Bigonial/bizigomática (Farkas 1994)', note: 'Mandíbulas mais largas ou estreitas são variações; preferências variam com sexo e cultura.' },
  foreheadWidthRatio: { min: 0.85, max: 1.02, target: false, weight: 0.2, source: 'Farkas 1994', note: 'Descritiva.' },
  chinWidthRatio: { min: 0.6, max: 0.95, target: false, weight: 0.3, source: 'Naini 2011', note: 'Descritiva.' },
  fifthsDeviation: { min: 0, max: 3, ideal: 0, target: false, weight: 0.3, source: 'Quintos verticais (cânone neoclássico)', note: 'O cânone dos quintos raramente se cumpre exatamente; desvios pequenos são normais.' },
  canthalTilt: { min: 0, max: 9, target: false, weight: 0.3, source: 'Inclinação intercantal (Rhee et al. 2012)', note: 'Inclinação negativa ou neutra é variação individual; a modificação exige cirurgia e raramente é indicada.' },
  browHeight: { min: 22, max: 40, target: false, weight: 0.2, source: 'Naini 2011', note: 'Descritiva.' },
  jawContourAngle: { min: 140, max: 170, target: false, weight: 0.2, source: '—', note: 'Contorno aparente; preferências variam.' },
  infraorbitalShadow: { min: 0.88, max: 1.1, target: true, weight: 0.5, source: 'Indicador de imagem do Aesthetic', note: 'Depende da iluminação e da pigmentação.' },
  nasolabialShadow: { min: 0.88, max: 1.1, target: true, weight: 0.4, source: 'Indicador de imagem do Aesthetic', note: 'Depende da iluminação e da expressão; sulcos são normais.' },
  jawlineContrast: { min: 0.15, max: 1, target: false, weight: 0.2, source: 'Indicador de imagem do Aesthetic', note: 'Depende de fundo e luz.' },
  nasolabialAngle: { min: 90, max: 115, target: true, weight: 0.6, source: 'Ângulo nasolabial (Naini 2011)', note: 'Mulheres tendem a valores maiores (95–115°), homens menores (90–105°).' },
  nasofrontalAngle: { min: 115, max: 140, target: true, weight: 0.4, source: 'Ângulo nasofrontal (Powell & Humphreys 1984)', note: ETHNIC_NOTE },
  facialConvexity: { min: 160, max: 176, target: true, weight: 0.7, source: 'Convexidade facial G–Sn–Pg (Legan & Burstone 1980)', note: 'Perfis levemente convexos são a norma; ' + ETHNIC_NOTE },
  eLineLower: { min: -14, max: 2, target: true, weight: 0.5, source: 'Linha E de Ricketts (1968), em % do comprimento nasal', note: 'Valores típicos variam bastante entre populações.' },
  nasalProjection: { min: 0.52, max: 0.64, ideal: 0.58, target: true, weight: 0.5, source: 'Razão de Goode', note: ETHNIC_NOTE },
  cervicomentalAngle: { min: 105, max: 125, target: true, weight: 0.5, source: 'Ângulo cervicomentoniano (Naini 2011)', note: 'Depende da postura da cabeça no momento da foto.' },
};

/** Referência para medidas derivadas (sufixo "Est" usa a mesma faixa). */
export function referenceFor(id: string): ReferenceRange | null {
  return REFERENCES[id] ?? REFERENCES[id.replace(/Est$/, '')] ?? null;
}

/** Desvio normalizado: 0 dentro da faixa; 1 = afastado meia-largura da faixa além do limite. */
export function normalizedDeviation(value: number, ref: ReferenceRange): number {
  const hw = (ref.max - ref.min) / 2 || 1;
  if (value < ref.min) return (ref.min - value) / hw;
  if (value > ref.max) return (value - ref.max) / hw;
  return 0;
}

export function referenceStatus(value: number, ref: ReferenceRange): 'abaixo' | 'dentro' | 'acima' {
  return value < ref.min ? 'abaixo' : value > ref.max ? 'acima' : 'dentro';
}

/** Por que cada medida influencia a harmonia (texto explicativo). */
export const WHY: Record<string, string> = {
  middleThird: 'O terço médio (glabela–base do nariz) participa do equilíbrio vertical do rosto junto aos demais terços.',
  lowerThird: 'O terço inferior (base do nariz–queixo) define a sustentação da parte inferior do rosto e a relação boca–queixo.',
  midLowerRatio: 'Quando terço médio e inferior têm alturas próximas, o rosto tende a parecer verticalmente equilibrado. Um terço inferior curto pode fazer o queixo parecer pequeno; um longo, alongar o rosto.',
  lowerThirdSplit: 'A divisão do terço inferior entre lábio superior e lábio inferior+queixo influencia a percepção de queixo curto ou longo.',
  chinHeight: 'A altura do mento sustenta o terço inferior e influencia a relação com os lábios e o nariz.',
  lipRatio: 'A proporção entre os lábios afeta a harmonia da boca: um lábio inferior levemente mais cheio que o superior é o padrão mais comum.',
  noseWidth: 'A largura nasal em relação aos olhos influencia o equilíbrio do terço médio.',
  jawWidthRatio: 'A largura mandibular em relação às maçãs do rosto define o formato da parte inferior do rosto (mais oval, mais quadrado ou mais afinado).',
  infraorbitalShadow: 'Sombras sob os olhos influenciam a percepção de cansaço e a continuidade entre pálpebra e bochecha.',
  nasolabialShadow: 'O sulco nasolabial marca a transição entre bochecha e lábio; sua profundidade aparente é influenciada pelo suporte do terço médio.',
  nasolabialAngle: 'O ângulo nasolabial determina se a ponta nasal parece caída ou elevada no perfil.',
  nasofrontalAngle: 'O ângulo nasofrontal define a transição entre testa e nariz, influenciando a leitura do dorso nasal.',
  facialConvexity: 'A convexidade do perfil resume a relação entre testa, base do nariz e queixo. Perfis muito convexos costumam indicar queixo recuado em relação ao terço médio.',
  eLineLower: 'A posição dos lábios em relação à linha nariz–queixo integra nariz, boca e queixo numa leitura única do perfil.',
  nasalProjection: 'A projeção da ponta nasal influencia o equilíbrio do perfil e a relação com lábios e queixo.',
  cervicomentalAngle: 'O ângulo entre queixo e pescoço define a definição do contorno cervical.',
};

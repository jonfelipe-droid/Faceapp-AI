/**
 * Camada de calibração por procedimento/parâmetro.
 *
 * "100%" NÃO é uma quantidade de milímetros nem uma deformação máxima arbitrária: é o limite superior
 * da FAIXA OPERACIONAL de simulação definida para aquela operação (`target`), na vista em que o efeito
 * é visível. A calibração é INDIVIDUAL por parâmetro — não existe ganho global.
 *
 *   t   = |valor| / máximo do parâmetro            (0 a 1; a interpretação do controle não muda)
 *   s   = t^γ                                       (curva de resposta; γ = 1 é linear)
 *   efetivo = sinal · s · máximo · ganho            (o que o operador recebe)
 *
 * A curva é contínua, monotônica, com s(0)=0 e s(1)=1 (γ>0). O ganho ajusta a amplitude do deslocamento
 * geométrico para cair na faixa-alvo; os testes (tests/unit/calibration.test.ts) MEDEM o campo
 * resultante e falham se algum procedimento sair da faixa — é a métrica de validação reutilizável.
 *
 * Unidades: DIP (distância interpupilar do próprio rosto). É uma escala RELATIVA, não clínica. A
 * justificativa usa a ordem de grandeza (milímetros) descrita para esses procedimentos, assumindo uma
 * DIP adulta típica de ≈ 62 mm apenas para orientar a escala — nunca como medida individual.
 */
import type { OpOutput } from './operators';
import { PROCEDURE_BY_ID } from './operators';

export type RefView = 'frontal' | 'oblique';

export interface ParamCalibration {
  /** expoente da curva de resposta s(t) = t^γ */
  gamma: number;
  /** multiplicador da amplitude do deslocamento geométrico (1 = definição original do operador) */
  gain: number;
  /** faixa operacional do deslocamento MÁXIMO do campo no 100%, na vista de referência (DIP) */
  target: { view: RefView; minDip: number; maxDip: number };
  /**
   * Fração mínima do 100% que a trava de segurança pode preservar na vista-alvo (padrão 0,99 = a trava não
   * pode agir). Valor menor é uma LIMITAÇÃO DOCUMENTADA do motor 2D, nunca uma folga para esconder falha.
   */
  lockAllowance?: number;
  rationale: string;
}

const lin = { gamma: 1, gain: 1 };

/** Nível de validação exibido na interface. Nenhuma simulação possui validação clínica. */
export type ValidationLevel = 'ilustrativa' | 'geometrica';

export const VALIDATION_LABEL: Record<ValidationLevel, string> = {
  ilustrativa: 'Ilustrativa (luz/sombra e pele — sem base geométrica anatômica)',
  geometrica: 'Geometria (deslocamento anatômico — sem validação clínica)',
};

export const CALIBRATION: Record<string, Record<string, ParamCalibration>> = {
  brow: {
    intensity: {
      ...lin,
      gain: 2.0,
      target: { view: 'frontal', minDip: 0.065, maxDip: 0.09 },
      rationale:
        'Elevação lateral da sobrancelha: a ordem de grandeza descrita vai de poucos milímetros (toxina) a cerca de 5–7 mm (elevações cirúrgicas). 100% ≈ 0,072 DIP (≈ 4–5 mm numa DIP típica), no meio dessa faixa; ganho 2,0 é o maior valor testado que mantém jacobiano ≥ 0,49 nas vistas frontal e ±45°. O valor original (0,033 DIP) era imperceptível.',
    },
  },
  chin: {
    projection: { ...lin, target: { view: 'oblique', minDip: 0.06, maxDip: 0.1 }, rationale: 'Avanço do mento: poucos milímetros (preenchimento) até ≈ 6 mm; visível de lado.' },
    length: { ...lin, target: { view: 'frontal', minDip: 0.05, maxDip: 0.09 }, rationale: 'Alongamento vertical do mento, visível de frente.' },
  },
  jaw: {
    intensity: { ...lin, gain: 1.5, target: { view: 'frontal', minDip: 0.035, maxDip: 0.06 }, rationale: 'Definição do contorno mandibular: 2–4 mm de suporte.' },
    angle: { ...lin, target: { view: 'frontal', minDip: 0.035, maxDip: 0.06 }, rationale: 'Ênfase no ângulo mandibular.' },
  },
  malar: { intensity: { ...lin, lockAllowance: 0.75, target: { view: 'oblique', minDip: 0.028, maxDip: 0.06 }, rationale: 'Volume malar: pico gaussiano de 0,10 DIP ao longo da normal (modelo de volume, ≈ 4–6 mm de projeção no limite superior); o campo visível na imagem é menor porque a normal é inclinada (0,049 frontal, 0,038 a 45°). De frente o volume aparece sobretudo como luz. Em +45° o nariz se projeta sobre a bochecha próxima: o dorso/lateral do nariz são âncoras (independência verificada), e o custo é a trava de segurança limitar o 100% a ≈ 77% nessa vista (limitação documentada).' } },
  cheek: { volume: { ...lin, target: { view: 'frontal', minDip: 0.03, maxDip: 0.06 }, rationale: 'Volume das bochechas (±): pico gaussiano de 0,068 DIP ao longo da normal (aumento e redução).' } },
  lips: {
    upper: { ...lin, target: { view: 'frontal', minDip: 0.018, maxDip: 0.05 }, rationale: 'Lábio superior: aumento discreto (≈ 1–2 mm). Ganhos maiores não aumentam o efeito na vista oblíqua +45° (a trava de segurança limita a ≈ 63%); limitação documentada.' },
    lower: { ...lin, target: { view: 'frontal', minDip: 0.04, maxDip: 0.065 }, rationale: 'Lábio inferior costuma ser mais cheio que o superior.' },
  },
  contour: { intensity: { ...lin, target: { view: 'frontal', minDip: 0.035, maxDip: 0.06 }, rationale: 'Afinamento da parte inferior do rosto.' } },
  rhinomodel: {
    radix: { ...lin, gain: 1.5, target: { view: 'oblique', minDip: 0.03, maxDip: 0.06 }, rationale: 'Raiz nasal com preenchimento: 2–3 mm de projeção; só de lado.' },
    tip: { ...lin, gain: 1.6, target: { view: 'oblique', minDip: 0.022, maxDip: 0.05 }, rationale: 'Sustentação da ponta: 1–3 mm; só de lado.' },
    dorsum: { ...lin, gain: 1.8, target: { view: 'oblique', minDip: 0.02, maxDip: 0.04 }, rationale: 'Camuflagem do dorso: 1–2 mm; só de lado.' },
  },
  rhinoplasty: {
    hump: { ...lin, gain: 1.45, target: { view: 'oblique', minDip: 0.045, maxDip: 0.075 }, rationale: 'Redução da giba: 2–4 mm.' },
    tipProjection: { ...lin, gain: 1.1, target: { view: 'oblique', minDip: 0.033, maxDip: 0.065 }, rationale: 'Projeção da ponta (±): 2–3 mm. Ganhos ≥ 1,3 dobram a malha na vista −45° (jacobiano 0,35); 1,1 mantém margem.' },
    tipRotation: { ...lin, gain: 1.3, target: { view: 'oblique', minDip: 0.03, maxDip: 0.06 }, rationale: 'Rotação da ponta (±).' },
    alar: { ...lin, target: { view: 'frontal', minDip: 0.04, maxDip: 0.07 }, rationale: 'Redução da largura alar: 2–3 mm por lado.' },
  },
  tearTrough: { intensity: { ...lin, target: { view: 'oblique', minDip: 0.012, maxDip: 0.04 }, rationale: 'Sulco lacrimal: o efeito principal é a atenuação de sombra (ilustrativo); a geometria é de ≈ 1 mm.' } },
  lidCheek: { intensity: { ...lin, gain: 1.4, target: { view: 'oblique', minDip: 0.012, maxDip: 0.035 }, rationale: 'Transição pálpebra–bochecha: ≈ 1 mm; efeito principal por sombra.' } },
};

export const DEFAULT_CALIBRATION: Pick<ParamCalibration, 'gamma' | 'gain'> = { gamma: 1, gain: 1 };

export function calibrationOf(procId: string, paramId: string): Pick<ParamCalibration, 'gamma' | 'gain'> {
  return CALIBRATION[procId]?.[paramId] ?? DEFAULT_CALIBRATION;
}

/** Curva de resposta s(t) = t^γ, t em [0,1]. Contínua, monotônica, s(0)=0, s(1)=1. */
export function responseCurve(t: number, gamma: number): number {
  const c = Math.min(1, Math.max(0, t));
  return gamma === 1 ? c : Math.pow(c, gamma);
}

/** Valor efetivo recebido pelo operador: sinal · s(t) · máximo · ganho. */
export function effectiveValue(v: number, min: number, max: number, cal: Pick<ParamCalibration, 'gamma' | 'gain'>): number {
  if (v === 0) return 0;
  const vmax = v >= 0 ? max : -min;
  if (!(vmax > 0)) return v;
  const t = Math.abs(v) / vmax;
  return Math.sign(v) * responseCurve(t, cal.gamma) * vmax * cal.gain;
}

export function effectiveParams(procId: string, p: Record<string, number>): Record<string, number> {
  const def = PROCEDURE_BY_ID[procId];
  if (!def) return p;
  const out: Record<string, number> = { ...p };
  for (const q of def.params) {
    if (p[q.id] === undefined) continue;
    out[q.id] = effectiveValue(p[q.id], q.min, q.max, calibrationOf(procId, q.id));
  }
  return out;
}

/** Ponto único de construção de operadores: aplica a calibração ao parâmetro antes do `build`. */
export function buildCalibrated(procId: string, p: Record<string, number>): OpOutput | null {
  const def = PROCEDURE_BY_ID[procId];
  if (!def?.build) return null;
  return def.build(effectiveParams(procId, p));
}

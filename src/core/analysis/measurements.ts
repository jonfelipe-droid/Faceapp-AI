/**
 * Antropometria facial com PROVENIÊNCIA, INCERTEZA e CONFIANÇA explícitas.
 * Regra: nenhuma medida é inventada. Se a vista, a pose, a expressão ou a qualidade não permitem
 * medir com confiabilidade, a medida é retornada como 'unavailable' com o motivo.
 */
import { angleAt, clamp, dist, dot, mid, pt, signedDistToLine, sub } from '../geometry/vec';
import { JAW_R, JAW_L, LM, type RegionId } from '../landmarks/anatomy';
import type { HeadPose, LandmarkArray, Provenance, Vec2, ViewId } from '../types';
import type { QualityReport } from '../capture/quality';
import { toFrame, type FaceFrame } from './faceFrame';

export type MeasurementGroup = 'vertical' | 'horizontal' | 'ratio' | 'angle' | 'contour' | 'profile' | 'surface';
export type Unit = 'ratio' | 'deg' | 'pctIpd' | 'pctFace' | 'index';

export interface OverlayGeom {
  segments: { a: Vec2; b: Vec2 }[];
  points: Vec2[];
}

export interface Measurement {
  id: string;
  label: string;
  group: MeasurementGroup;
  region: RegionId;
  description: string;
  value: number | null;
  unit: Unit;
  uncertainty: number | null;
  /** estimativa em milímetros (escala pela íris) — sempre 'estimated' */
  mm: { value: number; uncertainty: number } | null;
  provenance: Provenance;
  confidence: number;
  view: ViewId;
  landmarks: number[];
  reason?: string;
  overlay: OverlayGeom;
  /** true quando derivada da profundidade inferida pelo modelo (ex.: perfil estimado a partir da foto frontal) */
  derived3d?: boolean;
}

export interface ManualPoint {
  point: Vec2;
  provenance: 'manual' | 'estimated';
  confidence: number;
}

export interface MeasureContext {
  lm: LandmarkArray;
  unc: Float64Array | null;
  frame: FaceFrame;
  view: ViewId;
  pose: HeadPose;
  quality: Pick<QualityReport, 'regionFactor' | 'expressionFlags' | 'checks' | 'measurable'>;
  /** trichion (linha do cabelo): estimado por imagem ou marcado manualmente */
  trichion: ManualPoint | null;
  /** pontos de perfil marcados manualmente (vistas de perfil) */
  manual?: Partial<Record<string, ManualPoint>>;
}

/** Ruído mínimo do modelo por ponto (fração da DIP) quando não há TTA. */
const MODEL_NOISE_IPD = 0.008;
/** Diâmetro horizontal médio da íris visível (HVID) em adultos, mm; variação individual ≈ ±0,5 mm. */
export const HVID_MM = 11.7;
const HVID_REL_SD = 0.045;

const BASE_CONF: Record<Provenance, number> = { observed: 0.92, estimated: 0.6, manual: 0.78, unavailable: 0 };

type PoseSensitivity = 'low' | 'medium' | 'high';
const YAW_TOL: Record<PoseSensitivity, number> = { low: 22, medium: 12, high: 6 };

export class Measurer {
  readonly ctx: MeasureContext;
  readonly mmPerPx: { value: number; rel: number } | null;
  constructor(ctx: MeasureContext) {
    this.ctx = ctx;
    this.mmPerPx = ctx.view === 'frontal' ? this.irisScale() : null;
  }
  P(i: number): Vec2 {
    return pt(this.ctx.lm, i);
  }
  sigma(i: number): number {
    const floor = MODEL_NOISE_IPD * this.ctx.frame.ipd;
    const u = this.ctx.unc ? this.ctx.unc[i] : 0;
    return Math.hypot(floor, u);
  }
  F(i: number): Vec2 {
    return toFrame(this.P(i), this.ctx.frame);
  }
  private irisScale(): { value: number; rel: number } | null {
    const dR = dist(this.P(469), this.P(471));
    const dL = dist(this.P(474), this.P(476));
    const px = (dR + dL) / 2;
    if (px < 6) return null;
    const relPx = Math.hypot(this.sigma(469), this.sigma(471)) / px;
    return { value: HVID_MM / px, rel: Math.hypot(HVID_REL_SD, relPx) };
  }
  /** fator de confiança por pose, relativo ao ângulo-alvo da vista */
  poseFactor(sens: PoseSensitivity, vertical: boolean): number {
    const { yaw, pitch, roll } = this.ctx.pose;
    // vistas de perfil: a confiança pelo giro é tratada nas próprias medidas de perfil
    if (this.ctx.view === 'profileLeft' || this.ctx.view === 'profileRight') return 1;
    const target = this.ctx.view === 'obliqueLeft' ? 45 : this.ctx.view === 'obliqueRight' ? -45 : 0;
    const tol = YAW_TOL[sens];
    let f = Math.exp(-(((yaw - target) / tol) ** 2));
    if (vertical) f *= Math.exp(-((pitch / 22) ** 2));
    f *= Math.exp(-((Math.max(0, Math.abs(roll) - 6) / 20) ** 2));
    return f;
  }
  sharpFactor(): number {
    const c = this.ctx.quality.checks.find((k) => k.id === 'sharpness');
    return c?.status === 'warn' ? 0.85 : 1;
  }
}

interface Spec {
  id: string;
  label: string;
  group: MeasurementGroup;
  region: RegionId;
  description: string;
  unit: Unit;
  views: ViewId[];
  pose: PoseSensitivity;
  vertical?: boolean;
  /** tolerância ABSOLUTA de incerteza (mesma unidade do valor) — para medidas cujo ideal é ~0 ou angulares */
  absTol?: number;
  /** outras regiões cujos pontos a medida usa (herda a sensibilidade a expressões delas) */
  alsoRegions?: RegionId[];
  /** retorna valor, desvio, índices, overlay e proveniência (default observed) — ou motivo de indisponibilidade */
  compute(m: Measurer):
    | { value: number; sd: number; landmarks: number[]; overlay: OverlayGeom; provenance?: Provenance; mmPx?: number; mmSd?: number; confScale?: number }
    | { unavailable: string; landmarks?: number[] };
}

// ---------- utilidades de cálculo ----------

/** distância vertical (ao longo do eixo facial) entre dois pontos, em px, com desvio */
function vdist(m: Measurer, a: number, b: number) {
  const fa = m.F(a), fb = m.F(b);
  return { v: Math.abs(fb.y - fa.y), sd: Math.hypot(m.sigma(a), m.sigma(b)) / Math.SQRT2 };
}
/** distância horizontal (perpendicular ao eixo facial) */
function hdist(m: Measurer, a: number, b: number) {
  const fa = m.F(a), fb = m.F(b);
  return { v: Math.abs(fb.x - fa.x), sd: Math.hypot(m.sigma(a), m.sigma(b)) / Math.SQRT2 };
}
function ratio(n: { v: number; sd: number }, d: { v: number; sd: number }) {
  const r = n.v / d.v;
  return { v: r, sd: r * Math.hypot(n.sd / n.v, d.sd / d.v) };
}
function seg(m: Measurer, a: number, b: number) {
  return { a: m.P(a), b: m.P(b) };
}
function stomion(m: Measurer): Vec2 {
  return mid(m.P(LM.stomionSup), m.P(LM.stomionInf));
}

/** Ponto do contorno mandibular de maior curvatura (gônio aparente) — por lado. */
export function apparentGonion(lm: LandmarkArray, side: 'R' | 'L'): { index: number; angle: number } {
  const chain = side === 'R' ? JAW_R : JAW_L;
  // candidatos: 132, 58, 172, 136 (posições 2..5 da cadeia)
  let best = { index: chain[4], angle: 180 };
  for (let k = 2; k <= 5; k++) {
    const a = pt(lm, chain[k - 2]), b = pt(lm, chain[k]), c = pt(lm, chain[k + 2]);
    const ang = angleAt(a, b, c);
    if (ang < best.angle) best = { index: chain[k], angle: ang };
  }
  return best;
}

function thirdsTop(m: Measurer): { p: Vec2; prov: Provenance; conf: number } | null {
  const t = m.ctx.trichion;
  if (!t) return null;
  return { p: t.point, prov: t.provenance, conf: t.confidence };
}

const FRONTAL: ViewId[] = ['frontal'];

// ---------- catálogo de medidas ----------

export const SPECS: Spec[] = [
  // ===== Proporções verticais =====
  {
    id: 'upperThird',
    label: 'Terço superior',
    group: 'vertical',
    region: 'forehead',
    unit: 'pctFace',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description:
      'Da linha do cabelo (trichion) à glabela, como fração da altura facial total. A malha facial não alcança a linha do cabelo: este valor depende de estimativa por imagem ou marcação manual.',
    compute(m) {
      const top = thirdsTop(m);
      if (!top) return { unavailable: 'Linha do cabelo não identificada. Marque-a manualmente para obter o terço superior.' };
      const ft = toFrame(top.p, m.ctx.frame);
      const g = m.F(LM.glabella), me = m.F(LM.menton);
      const total = me.y - ft.y;
      const up = g.y - ft.y;
      if (total <= 0 || up <= 0) return { unavailable: 'Posição da linha do cabelo inconsistente.' };
      const sdTop = 0.04 * m.ctx.frame.ipd;
      const v = up / total;
      return {
        value: v * 100,
        sd: (100 * Math.hypot(sdTop, m.sigma(LM.glabella))) / total,
        landmarks: [LM.glabella, LM.menton],
        overlay: { segments: [{ a: top.p, b: m.P(LM.glabella) }], points: [top.p] },
        provenance: top.prov === 'manual' ? 'manual' : 'estimated',
        confScale: top.conf / BASE_CONF[top.prov === 'manual' ? 'manual' : 'estimated'],
      };
    },
  },
  {
    id: 'middleThird',
    label: 'Terço médio',
    group: 'vertical',
    region: 'nose',
    unit: 'pctFace',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description: 'Da glabela ao subnasal, como fração da altura facial total (ou relativa ao terço inferior se a linha do cabelo não estiver disponível).',
    compute(m) {
      const top = thirdsTop(m);
      const g = m.F(LM.glabella), sn = m.F(LM.subnasale), me = m.F(LM.menton);
      const midH = sn.y - g.y;
      const sd = Math.hypot(m.sigma(LM.glabella), m.sigma(LM.subnasale));
      if (top) {
        const total = me.y - toFrame(top.p, m.ctx.frame).y;
        return {
          value: (100 * midH) / total,
          sd: (100 * sd) / total,
          landmarks: [LM.glabella, LM.subnasale],
          overlay: { segments: [seg(m, LM.glabella, LM.subnasale)], points: [] },
          provenance: 'estimated',
        };
      }
      // sem trichion: fração de (glabela→mento) — honesto: não é "terço" da face completa
      const total = me.y - g.y;
      return {
        value: (100 * midH) / total,
        sd: (100 * sd) / total,
        landmarks: [LM.glabella, LM.subnasale, LM.menton],
        overlay: { segments: [seg(m, LM.glabella, LM.subnasale)], points: [] },
      };
    },
  },
  {
    id: 'lowerThird',
    label: 'Terço inferior',
    group: 'vertical',
    region: 'chin',
    unit: 'pctFace',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description: 'Do subnasal ao mento (ponto mais baixo do queixo), como fração da altura facial total (ou de glabela→mento sem linha do cabelo).',
    compute(m) {
      const top = thirdsTop(m);
      const g = m.F(LM.glabella), sn = m.F(LM.subnasale), me = m.F(LM.menton);
      const low = me.y - sn.y;
      const sd = Math.hypot(m.sigma(LM.subnasale), m.sigma(LM.menton));
      const total = top ? me.y - toFrame(top.p, m.ctx.frame).y : me.y - g.y;
      return {
        value: (100 * low) / total,
        sd: (100 * sd) / total,
        landmarks: [LM.subnasale, LM.menton],
        overlay: { segments: [seg(m, LM.subnasale, LM.menton)], points: [] },
        provenance: top ? 'estimated' : 'observed',
      };
    },
  },
  {
    id: 'midLowerRatio',
    label: 'Relação terço médio : inferior',
    group: 'ratio',
    region: 'face',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description: 'Altura do terço médio dividida pela do terço inferior. Não depende da linha do cabelo. Valores próximos de 1 indicam terços equivalentes.',
    compute(m) {
      const r = ratio(vdist(m, LM.glabella, LM.subnasale), vdist(m, LM.subnasale, LM.menton));
      return {
        value: r.v,
        sd: r.sd,
        landmarks: [LM.glabella, LM.subnasale, LM.menton],
        overlay: { segments: [seg(m, LM.glabella, LM.subnasale), seg(m, LM.subnasale, LM.menton)], points: [] },
      };
    },
  },
  {
    id: 'lowerThirdSplit',
    label: 'Lábio superior : lábio inferior+mento',
    group: 'ratio',
    region: 'lips',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description:
      'Dentro do terço inferior: (subnasal→estômio) dividido por (estômio→mento). A referência clássica é cerca de 1:2 (0,5).',
    compute(m) {
      const st = toFrame(stomion(m), m.ctx.frame);
      const sn = m.F(LM.subnasale), me = m.F(LM.menton);
      const up = st.y - sn.y, lo = me.y - st.y;
      const sd = Math.hypot(m.sigma(LM.stomionSup), m.sigma(LM.subnasale)) / Math.SQRT2;
      const v = up / lo;
      return {
        value: v,
        sd: v * Math.hypot(sd / up, sd / lo),
        landmarks: [LM.subnasale, LM.stomionSup, LM.stomionInf, LM.menton],
        overlay: { segments: [{ a: m.P(LM.subnasale), b: stomion(m) }, { a: stomion(m), b: m.P(LM.menton) }], points: [] },
      };
    },
  },
  {
    id: 'noseHeight',
    label: 'Altura nasal',
    group: 'vertical',
    region: 'nose',
    unit: 'pctFace',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description: 'Do násio ao subnasal, como fração da altura násio→mento.',
    compute(m) {
      const n = vdist(m, LM.nasion, LM.subnasale), t = vdist(m, LM.nasion, LM.menton);
      const r = ratio(n, t);
      return {
        value: r.v * 100,
        sd: r.sd * 100,
        landmarks: [LM.nasion, LM.subnasale],
        overlay: { segments: [seg(m, LM.nasion, LM.subnasale)], points: [] },
        mmPx: n.v,
        mmSd: n.sd,
      };
    },
  },
  {
    id: 'chinHeight',
    label: 'Altura do mento',
    group: 'vertical',
    region: 'chin',
    unit: 'pctFace',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description: 'Do sulco abaixo do lábio inferior (sublabial) ao mento, como fração do terço inferior.',
    compute(m) {
      const c = vdist(m, LM.sublabiale, LM.menton), t = vdist(m, LM.subnasale, LM.menton);
      const r = ratio(c, t);
      return {
        value: r.v * 100,
        sd: r.sd * 100,
        landmarks: [LM.sublabiale, LM.menton],
        overlay: { segments: [seg(m, LM.sublabiale, LM.menton)], points: [] },
        mmPx: c.v,
        mmSd: c.sd,
      };
    },
  },
  {
    id: 'lipRatio',
    label: 'Proporção lábio inferior : superior',
    group: 'ratio',
    region: 'lips',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description: 'Altura do vermelhão do lábio inferior dividida pela do superior, na linha média.',
    compute(m) {
      const up = vdist(m, LM.labraleSuperius, LM.stomionSup), lo = vdist(m, LM.stomionInf, LM.labraleInferius);
      if (up.v < 1) return { unavailable: 'Lábio superior muito fino na imagem para medir.' };
      const r = ratio(lo, up);
      return {
        value: r.v,
        sd: r.sd,
        landmarks: [LM.labraleSuperius, LM.stomionSup, LM.stomionInf, LM.labraleInferius],
        overlay: { segments: [seg(m, LM.labraleSuperius, LM.stomionSup), seg(m, LM.stomionInf, LM.labraleInferius)], points: [] },
      };
    },
  },
  {
    id: 'philtrum',
    label: 'Comprimento do filtro',
    group: 'vertical',
    region: 'lips',
    unit: 'pctIpd',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description: 'Do subnasal ao topo do lábio superior, relativo à distância interpupilar.',
    compute(m) {
      const d = vdist(m, LM.subnasale, LM.labraleSuperius);
      return {
        value: (100 * d.v) / m.ctx.frame.ipd,
        sd: (100 * d.sd) / m.ctx.frame.ipd,
        landmarks: [LM.subnasale, LM.labraleSuperius],
        overlay: { segments: [seg(m, LM.subnasale, LM.labraleSuperius)], points: [] },
        mmPx: d.v,
        mmSd: d.sd,
      };
    },
  },
  // ===== Proporções horizontais =====
  {
    id: 'faceWidth',
    label: 'Largura facial (bizigomática)',
    group: 'horizontal',
    region: 'face',
    unit: 'pctIpd',
    views: FRONTAL,
    pose: 'medium',
    description: 'Maior largura do contorno facial na altura das maçãs do rosto, relativa à distância interpupilar.',
    compute(m) {
      const d = hdist(m, LM.rZygion, LM.lZygion);
      return {
        value: (100 * d.v) / m.ctx.frame.ipd,
        sd: (100 * d.sd) / m.ctx.frame.ipd,
        landmarks: [LM.rZygion, LM.lZygion],
        overlay: { segments: [seg(m, LM.rZygion, LM.lZygion)], points: [] },
        mmPx: d.v,
        mmSd: d.sd,
      };
    },
  },
  {
    id: 'facialIndex',
    label: 'Índice facial (altura/largura)',
    group: 'ratio',
    region: 'face',
    unit: 'index',
    views: FRONTAL,
    pose: 'medium',
    vertical: true,
    description:
      'Altura násio→mento dividida pela largura bizigomática (×100). Descreve o formato: valores menores = rosto mais largo/curto; maiores = mais longo/estreito. Não é um índice de beleza.',
    compute(m) {
      const r = ratio(vdist(m, LM.nasion, LM.menton), hdist(m, LM.rZygion, LM.lZygion));
      return {
        value: r.v * 100,
        sd: r.sd * 100,
        landmarks: [LM.nasion, LM.menton, LM.rZygion, LM.lZygion],
        overlay: { segments: [seg(m, LM.nasion, LM.menton), seg(m, LM.rZygion, LM.lZygion)], points: [] },
      };
    },
  },
  {
    id: 'intercanthal',
    label: 'Distância intercantal / largura do olho',
    group: 'ratio',
    region: 'orbital',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'medium',
    description: 'Distância entre os cantos internos dos olhos dividida pela largura média de cada olho.',
    compute(m) {
      const ic = hdist(m, LM.rEndocanthion, LM.lEndocanthion);
      const eR = hdist(m, LM.rExocanthion, LM.rEndocanthion), eL = hdist(m, LM.lExocanthion, LM.lEndocanthion);
      const eye = { v: (eR.v + eL.v) / 2, sd: Math.hypot(eR.sd, eL.sd) / 2 };
      const r = ratio(ic, eye);
      return {
        value: r.v,
        sd: r.sd,
        landmarks: [LM.rEndocanthion, LM.lEndocanthion, LM.rExocanthion, LM.lExocanthion],
        overlay: {
          segments: [seg(m, LM.rEndocanthion, LM.lEndocanthion), seg(m, LM.rExocanthion, LM.rEndocanthion), seg(m, LM.lEndocanthion, LM.lExocanthion)],
          points: [],
        },
        mmPx: ic.v,
        mmSd: ic.sd,
      };
    },
  },
  {
    id: 'noseWidth',
    label: 'Largura nasal / distância intercantal',
    group: 'ratio',
    region: 'nose',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'medium',
    description:
      'Largura entre as asas nasais dividida pela distância entre os cantos internos dos olhos. Varia bastante entre populações e etnias.',
    compute(m) {
      const nw = hdist(m, LM.rAla, LM.lAla);
      const r = ratio(nw, hdist(m, LM.rEndocanthion, LM.lEndocanthion));
      return {
        value: r.v,
        sd: r.sd,
        landmarks: [LM.rAla, LM.lAla, LM.rEndocanthion, LM.lEndocanthion],
        overlay: { segments: [seg(m, LM.rAla, LM.lAla), seg(m, LM.rEndocanthion, LM.lEndocanthion)], points: [] },
        mmPx: nw.v,
        mmSd: nw.sd,
      };
    },
  },
  {
    id: 'mouthWidth',
    label: 'Largura da boca / largura nasal',
    group: 'ratio',
    region: 'lips',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'medium',
    description: 'Distância entre as comissuras labiais dividida pela largura nasal.',
    compute(m) {
      const mw = hdist(m, LM.rCheilion, LM.lCheilion);
      const r = ratio(mw, hdist(m, LM.rAla, LM.lAla));
      return {
        value: r.v,
        sd: r.sd,
        landmarks: [LM.rCheilion, LM.lCheilion, LM.rAla, LM.lAla],
        overlay: { segments: [seg(m, LM.rCheilion, LM.lCheilion), seg(m, LM.rAla, LM.lAla)], points: [] },
        mmPx: mw.v,
        mmSd: mw.sd,
      };
    },
  },
  {
    id: 'jawWidthRatio',
    label: 'Largura mandibular / largura facial',
    group: 'ratio',
    region: 'jaw',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'medium',
    description:
      'Distância entre os ângulos mandibulares aparentes dividida pela largura bizigomática. Descreve a distribuição de largura na parte inferior do rosto.',
    compute(m) {
      const gR = apparentGonion(m.ctx.lm, 'R').index, gL = apparentGonion(m.ctx.lm, 'L').index;
      const r = ratio(hdist(m, gR, gL), hdist(m, LM.rZygion, LM.lZygion));
      return {
        value: r.v,
        sd: r.sd,
        landmarks: [gR, gL, LM.rZygion, LM.lZygion],
        overlay: { segments: [seg(m, gR, gL), seg(m, LM.rZygion, LM.lZygion)], points: [m.P(gR), m.P(gL)] },
        provenance: 'estimated',
      };
    },
  },
  {
    id: 'foreheadWidthRatio',
    label: 'Largura frontal / largura facial',
    group: 'ratio',
    region: 'forehead',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'medium',
    description: 'Largura da testa na região temporal dividida pela largura bizigomática.',
    compute(m) {
      const r = ratio(hdist(m, LM.rTemporal, LM.lTemporal), hdist(m, LM.rZygion, LM.lZygion));
      return {
        value: r.v,
        sd: r.sd,
        landmarks: [LM.rTemporal, LM.lTemporal, LM.rZygion, LM.lZygion],
        overlay: { segments: [seg(m, LM.rTemporal, LM.lTemporal), seg(m, LM.rZygion, LM.lZygion)], points: [] },
      };
    },
  },
  {
    id: 'chinWidthRatio',
    label: 'Largura do mento / largura da boca',
    group: 'ratio',
    region: 'chin',
    unit: 'ratio',
    views: FRONTAL,
    pose: 'medium',
    description: 'Largura do queixo (contorno) dividida pela largura da boca.',
    compute(m) {
      const r = ratio(hdist(m, LM.rChinLateral, LM.lChinLateral), hdist(m, LM.rCheilion, LM.lCheilion));
      return {
        value: r.v,
        sd: r.sd,
        landmarks: [LM.rChinLateral, LM.lChinLateral],
        overlay: { segments: [seg(m, LM.rChinLateral, LM.lChinLateral)], points: [] },
      };
    },
  },
  {
    id: 'fifthsDeviation',
    label: 'Quintos horizontais (desvio médio)',
    group: 'horizontal',
    region: 'face',
    unit: 'pctFace',
    views: FRONTAL,
    pose: 'high',
    absTol: 2,
    description:
      'A largura facial dividida em cinco segmentos (lateral direito, olho direito, intercantal, olho esquerdo, lateral esquerdo). Mostra o desvio médio de cada quinto em relação a 20%.',
    compute(m) {
      const xs = [LM.rZygion, LM.rExocanthion, LM.rEndocanthion, LM.lEndocanthion, LM.lExocanthion, LM.lZygion].map((i) => m.F(i).x);
      const total = xs[5] - xs[0];
      let dev = 0;
      for (let k = 0; k < 5; k++) dev += Math.abs((xs[k + 1] - xs[k]) / total - 0.2);
      return {
        value: (100 * dev) / 5,
        sd: (100 * m.sigma(LM.rZygion)) / total,
        landmarks: [LM.rZygion, LM.rExocanthion, LM.rEndocanthion, LM.lEndocanthion, LM.lExocanthion, LM.lZygion],
        overlay: { segments: [], points: [] },
      };
    },
  },
  // ===== Ângulos e contornos =====
  {
    id: 'canthalTilt',
    label: 'Inclinação cantal (média)',
    group: 'angle',
    region: 'orbital',
    unit: 'deg',
    views: FRONTAL,
    pose: 'medium',
    description: 'Ângulo da linha canto interno → canto externo em relação à horizontal facial. Positivo = canto externo mais alto.',
    compute(m) {
      const tilt = (inner: number, outer: number) => {
        const a = m.F(inner), b = m.F(outer);
        return (Math.atan2(a.y - b.y, Math.abs(b.x - a.x)) * 180) / Math.PI;
      };
      const tR = tilt(LM.rEndocanthion, LM.rExocanthion), tL = tilt(LM.lEndocanthion, LM.lExocanthion);
      const eyeW = hdist(m, LM.rExocanthion, LM.rEndocanthion).v;
      return {
        value: (tR + tL) / 2,
        sd: ((Math.hypot(m.sigma(LM.rEndocanthion), m.sigma(LM.rExocanthion)) / eyeW) * 180) / Math.PI / Math.SQRT2,
        landmarks: [LM.rEndocanthion, LM.rExocanthion, LM.lEndocanthion, LM.lExocanthion],
        overlay: { segments: [seg(m, LM.rEndocanthion, LM.rExocanthion), seg(m, LM.lEndocanthion, LM.lExocanthion)], points: [] },
      };
    },
  },
  {
    id: 'browHeight',
    label: 'Altura da sobrancelha (pupila → sobrancelha)',
    group: 'vertical',
    region: 'brows',
    unit: 'pctIpd',
    views: FRONTAL,
    pose: 'low',
    vertical: true,
    description: 'Distância vertical do centro da pupila ao ponto mais alto da sobrancelha, média dos lados, relativa à DIP.',
    compute(m) {
      const peak = (iris: number, chain: number[]) => {
        const ir = m.F(iris);
        let best = Infinity;
        for (const i of chain) best = Math.min(best, m.F(i).y);
        return ir.y - best;
      };
      const r = peak(LM.rIris, [70, 63, 105, 66, 107]), l = peak(LM.lIris, [300, 293, 334, 296, 336]);
      return {
        value: (100 * (r + l)) / 2 / m.ctx.frame.ipd,
        sd: (100 * m.sigma(105)) / m.ctx.frame.ipd,
        landmarks: [LM.rIris, LM.lIris, 105, 334],
        overlay: { segments: [seg(m, LM.rIris, 105), seg(m, LM.lIris, 334)], points: [] },
      };
    },
  },
  {
    id: 'jawContourAngle',
    label: 'Ângulo do contorno mandibular (frontal)',
    group: 'contour',
    region: 'jaw',
    unit: 'deg',
    views: FRONTAL,
    pose: 'medium',
    description:
      'Ângulo do contorno da mandíbula no ponto de maior curvatura, visto de frente (média dos lados). É o contorno APARENTE de tecidos moles — não o ângulo goníaco ósseo, que exige radiografia ou perfil.',
    compute(m) {
      const gR = apparentGonion(m.ctx.lm, 'R'), gL = apparentGonion(m.ctx.lm, 'L');
      return {
        value: (gR.angle + gL.angle) / 2,
        sd: 2.5,
        landmarks: [gR.index, gL.index],
        overlay: {
          segments: [seg(m, LM.rZygion, gR.index), seg(m, gR.index, LM.rChinLateral), seg(m, LM.lZygion, gL.index), seg(m, gL.index, LM.lChinLateral)],
          points: [m.P(gR.index), m.P(gL.index)],
        },
        provenance: 'estimated',
      };
    },
  },
  // ===== Perfil (vista lateral ou estimativa por profundidade) =====
  ...profileSpecs(),
];

function profileSide(view: ViewId): 'R' | 'L' {
  return view === 'profileLeft' || view === 'obliqueLeft' ? 'L' : 'R';
}

/** Pontos de perfil: marcados manualmente têm precedência sobre os detectados. */
function profilePt(m: Measurer, key: string, index: number): { p: Vec2; manual: boolean } {
  const mp = m.ctx.manual?.[key];
  if (mp) return { p: mp.point, manual: true };
  return { p: m.P(index), manual: false };
}

function profileSpecs(): Spec[] {
  const PROFILE: ViewId[] = ['profileLeft', 'profileRight'];
  const conf = (m: Measurer, keys: string[]) => {
    const anyManual = keys.some((k) => m.ctx.manual?.[k]);
    const yaw = Math.abs(m.ctx.pose.yaw);
    // vistas de perfil detectadas automaticamente: confiança cresce com o giro (mais do perfil é observado)
    return { prov: (anyManual ? 'manual' : 'observed') as Provenance, scale: anyManual ? 1 : clamp((yaw - 45) / 35, 0.3, 1) };
  };
  return [
    {
      id: 'nasolabialAngle',
      label: 'Ângulo nasolabial',
      group: 'profile',
      region: 'nose',
      unit: 'deg',
      alsoRegions: ['lips'],
      views: PROFILE,
      pose: 'low',
      description: 'Ângulo entre a columela e o lábio superior, no subnasal. Influencia a leitura da ponta nasal no perfil.',
      compute(m) {
        // tangente da columela: subnasal → ponto columelar (19)
        const c = profilePt(m, 'columella', LM.columella), sn = profilePt(m, 'subnasale', LM.subnasale), ls = profilePt(m, 'labraleSuperius', LM.labraleSuperius);
        const k = conf(m, ['columella', 'subnasale', 'labraleSuperius']);
        const v = angleAt(c.p, sn.p, ls.p);
        return { value: v, sd: 5, landmarks: [LM.columella, LM.subnasale, LM.labraleSuperius], overlay: { segments: [{ a: sn.p, b: c.p }, { a: sn.p, b: ls.p }], points: [sn.p] }, provenance: k.prov, confScale: k.scale };
      },
    },
    {
      id: 'nasofrontalAngle',
      label: 'Ângulo nasofrontal',
      group: 'profile',
      region: 'nose',
      unit: 'deg',
      alsoRegions: ['forehead'],
      views: PROFILE,
      pose: 'low',
      description: 'Ângulo entre a glabela, o násio e o dorso nasal. Descreve a transição entre testa e nariz.',
      compute(m) {
        const g = profilePt(m, 'glabella', LM.glabella), n = profilePt(m, 'nasion', LM.nasion), d = profilePt(m, 'pronasale', LM.pronasale);
        const k = conf(m, ['glabella', 'nasion', 'pronasale']);
        return { value: angleAt(g.p, n.p, d.p), sd: 4, landmarks: [LM.glabella, LM.nasion, LM.pronasale], overlay: { segments: [{ a: n.p, b: g.p }, { a: n.p, b: d.p }], points: [n.p] }, provenance: k.prov, confScale: k.scale };
      },
    },
    {
      id: 'facialConvexity',
      label: 'Ângulo de convexidade facial',
      group: 'profile',
      region: 'chin',
      unit: 'deg',
      alsoRegions: ['nose'],
      views: PROFILE,
      pose: 'low',
      description: 'Ângulo glabela–subnasal–pogônio. Valores menores = perfil mais convexo (queixo mais recuado em relação ao terço médio).',
      compute(m) {
        const g = profilePt(m, 'glabella', LM.glabella), sn = profilePt(m, 'subnasale', LM.subnasale), pg = profilePt(m, 'pogonion', LM.pogonion);
        const k = conf(m, ['glabella', 'subnasale', 'pogonion']);
        return { value: angleAt(g.p, sn.p, pg.p), sd: 3, landmarks: [LM.glabella, LM.subnasale, LM.pogonion], overlay: { segments: [{ a: sn.p, b: g.p }, { a: sn.p, b: pg.p }], points: [sn.p] }, provenance: k.prov, confScale: k.scale };
      },
    },
    {
      id: 'eLineLower',
      label: 'Lábio inferior × linha E (Ricketts)',
      group: 'profile',
      region: 'lips',
      unit: 'pctFace',
      alsoRegions: ['nose', 'chin'],
      views: PROFILE,
      pose: 'low',
      description:
        'Distância do lábio inferior à linha ponta do nariz–pogônio, em % do comprimento nasal (násio→ponta). Negativo = lábio atrás da linha. Relaciona nariz, lábios e queixo.',
      compute(m) {
        const prn = profilePt(m, 'pronasale', LM.pronasale), pg = profilePt(m, 'pogonion', LM.pogonion), li = profilePt(m, 'labraleInferius', LM.labraleInferius);
        const n = profilePt(m, 'nasion', LM.nasion);
        const k = conf(m, ['pronasale', 'pogonion', 'labraleInferius']);
        // sinal: positivo = à frente (do lado da face voltado para fora)
        const sideSign = facingSign(prn.p, n.p, pg.p);
        const d = sideSign * signedDistToLine(li.p, prn.p, pg.p);
        const nasal = dist(n.p, prn.p);
        return { value: (100 * d) / nasal, sd: 3, landmarks: [LM.pronasale, LM.pogonion, LM.labraleInferius], overlay: { segments: [{ a: prn.p, b: pg.p }], points: [li.p] }, provenance: k.prov, confScale: k.scale };
      },
    },
    {
      id: 'nasalProjection',
      label: 'Projeção nasal (razão de Goode)',
      group: 'profile',
      region: 'nose',
      unit: 'ratio',
      views: PROFILE,
      pose: 'low',
      description: 'Distância da ponta nasal à linha násio–sulco alar, dividida pelo comprimento násio→ponta.',
      compute(m) {
        const side = profileSide(m.ctx.view);
        const alaIdx = side === 'L' ? LM.lAla : LM.rAla;
        const n = profilePt(m, 'nasion', LM.nasion), prn = profilePt(m, 'pronasale', LM.pronasale), ac = profilePt(m, 'alarCrease', alaIdx);
        const k = conf(m, ['nasion', 'pronasale', 'alarCrease']);
        const proj = Math.abs(signedDistToLine(prn.p, n.p, ac.p));
        return { value: proj / dist(n.p, prn.p), sd: 0.04, landmarks: [LM.nasion, LM.pronasale, alaIdx], overlay: { segments: [{ a: n.p, b: ac.p }, { a: ac.p, b: prn.p }], points: [] }, provenance: k.prov, confScale: k.scale };
      },
    },
    {
      id: 'cervicomentalAngle',
      label: 'Ângulo cervicomentoniano',
      group: 'profile',
      region: 'cervical',
      unit: 'deg',
      views: PROFILE,
      pose: 'low',
      description: 'Ângulo entre a linha submentoniana e a linha do pescoço. A malha facial não cobre o pescoço: requer marcação manual de 3 pontos.',
      compute(m) {
        const sm = m.ctx.manual?.submental, c = m.ctx.manual?.cervical, nk = m.ctx.manual?.neck;
        if (!sm || !c || !nk) return { unavailable: 'Requer marcação manual do ponto submentoniano, do ponto cervical e de um ponto do pescoço na foto de perfil.' };
        return { value: angleAt(sm.point, c.point, nk.point), sd: 4, landmarks: [], overlay: { segments: [{ a: c.point, b: sm.point }, { a: c.point, b: nk.point }], points: [c.point] }, provenance: 'manual' };
      },
    },
  ];
}

/** +1 se o lado "para fora" do perfil está à esquerda da reta prn→pg (coordenadas de imagem). */
function facingSign(prn: Vec2, n: Vec2, pg: Vec2): number {
  // o násio fica atrás da linha E; o lado oposto ao násio é "para fora"
  return signedDistToLine(n, prn, pg) > 0 ? -1 : 1;
}

/** Executa o catálogo para a vista indicada. */
export function computeMeasurements(ctx: MeasureContext): Measurement[] {
  const m = new Measurer(ctx);
  const out: Measurement[] = [];
  for (const s of SPECS) {
    if (!s.views.includes(ctx.view)) continue;
    const base = {
      id: s.id,
      label: s.label,
      group: s.group,
      region: s.region,
      description: s.description,
      unit: s.unit,
      view: ctx.view,
      overlay: { segments: [], points: [] } as OverlayGeom,
    };
    if (!ctx.quality.measurable) {
      out.push({ ...base, value: null, uncertainty: null, mm: null, provenance: 'unavailable', confidence: 0, landmarks: [], reason: 'Imagem reprovada no controle de qualidade — repita a captura.' });
      continue;
    }
    const regs = [s.region, ...(s.alsoRegions ?? [])];
    const regionFactor = Math.min(...regs.map((r) => ctx.quality.regionFactor[r] ?? 1));
    if (regionFactor === 0) {
      const flags = ctx.quality.expressionFlags.filter((f) => f.status === 'fail' && regs.some((r) => f.regions.includes(r))).map((f) => f.label.toLowerCase());
      out.push({ ...base, value: null, uncertainty: null, mm: null, provenance: 'unavailable', confidence: 0, landmarks: [], reason: `Expressão compromete esta região (${flags.join(', ')}). Repita com expressão neutra.` });
      continue;
    }
    const r = s.compute(m);
    if ('unavailable' in r) {
      out.push({ ...base, value: null, uncertainty: null, mm: null, provenance: 'unavailable', confidence: 0, landmarks: r.landmarks ?? [], reason: r.unavailable });
      continue;
    }
    if (!Number.isFinite(r.value)) {
      out.push({ ...base, value: null, uncertainty: null, mm: null, provenance: 'unavailable', confidence: 0, landmarks: r.landmarks, reason: 'Pontos necessários não disponíveis — marque-os manualmente na foto de perfil.' });
      continue;
    }
    const prov = r.provenance ?? 'observed';
    const rel = r.value !== 0 ? Math.abs(r.sd / r.value) : 1;
    const relFactor = s.absTol !== undefined ? Math.exp(-r.sd / s.absTol) : s.unit === 'deg' ? Math.exp(-r.sd / 8) : Math.exp(-rel / 0.12);
    const confidence = clamp(
      BASE_CONF[prov] * (r.confScale ?? 1) * regionFactor * m.poseFactor(s.pose, !!s.vertical) * m.sharpFactor() * relFactor,
      0,
      1,
    );
    let mm: Measurement['mm'] = null;
    if (r.mmPx !== undefined && m.mmPerPx) {
      const v = r.mmPx * m.mmPerPx.value;
      mm = { value: v, uncertainty: v * Math.hypot(m.mmPerPx.rel, (r.mmSd ?? 0) / r.mmPx) };
    }
    out.push({ ...base, value: r.value, uncertainty: r.sd, mm, provenance: prov, confidence, landmarks: r.landmarks, overlay: r.overlay });
  }
  return out;
}

/** Projeção escalar auxiliar (exportada para testes). */
export function frameY(lm: LandmarkArray, frame: FaceFrame, i: number): number {
  return dot(sub(pt(lm, i), frame.origin), frame.ey);
}

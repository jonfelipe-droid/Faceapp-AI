/**
 * Motor de inteligência de harmonização.
 *
 * Não é uma tabela de regras: cada candidato é AVALIADO POR SIMULAÇÃO sobre o rosto inteiro.
 *  1. Equilíbrio de base B0 = Σ peso·confiança·desvio² das medidas com faixa-alvo (frontais, perfil).
 *  2. Para cada operador/parâmetro e intensidade: deforma a malha 3D, recalcula TODAS as medidas (o que
 *     captura efeitos em regiões dependentes) e o novo equilíbrio B1.
 *  3. Benefício líquido = (B0 − B1) − custo de identidade (deslocamento médio da malha) − invasividade.
 *  4. Viés conservador: escolhe a MENOR intensidade que alcança ≥75% do ganho máximo.
 *  5. Sem ganho líquido ou confiança insuficiente → nenhuma sugestão para aquela característica.
 */
import { dec } from '../format';
import { computeFaceFrame } from '../analysis/faceFrame';
import { computeMeasurements, type Measurement } from '../analysis/measurements';
import { estimatedProfileFromFrontal, type ViewAnalysis } from '../analysis/analyzeView';
import { REGION_LABEL, type RegionId } from '../landmarks/anatomy';
import { deformFrontalized3D, makeViewGeom, toViewOrientation, type ViewGeom } from '../simulation/deformation';
import { buildCalibrated } from '../simulation/calibration';
import { PROCEDURES, type SimParams } from '../simulation/operators';
import { ALTERNATIVES, DEPENDENCIES, type Alternative, type ClinicalCategory } from './catalog';
import { normalizedDeviation, referenceFor, referenceStatus, WHY } from './references';

export interface ObservedFeature {
  measurementId: string;
  label: string;
  value: number;
  unit: string;
  reference: { min: number; max: number };
  status: 'abaixo' | 'dentro' | 'acima';
  provenance: Measurement['provenance'];
  confidence: number;
}

export interface Opportunity {
  id: string;
  procedureId: string;
  title: string;
  region: RegionId;
  primaryCategory: ClinicalCategory;
  observed: ObservedFeature[];
  why: string;
  objective: string;
  alternatives: Alternative[];
  affectedRegions: { region: RegionId; label: string; effect: string; measured: string | null }[];
  benefits: string[];
  limitations: string[];
  confidence: number;
  professional: string;
  /** cenário sugerido para PRÉ-VISUALIZAÇÃO (não é dose nem indicação) */
  previewParams: SimParams;
  score: { deltaBalance: number; identityCost: number; net: number; intensity: number };
}

export interface PreservedFeature {
  label: string;
  detail: string;
  measurementId: string;
  kind: 'dentroDaFaixa' | 'estrutural' | 'semGanho';
}

export interface HarmonyReport {
  opportunities: Opportunity[];
  preserve: PreservedFeature[];
  baseline: { balance: number; considered: number; outOfRange: number };
  notes: string[];
}

interface Ctx {
  frontal: ViewAnalysis;
  geom: ViewGeom;
  profiles: { analysis: ViewAnalysis; geom: ViewGeom }[];
}

const MIN_CONF = 0.25;
const INVASIVE_PENALTY: Record<string, number> = { naoInvasivo: 0, minimamenteInvasivo: 0.01, cirurgico: 0.04, dermatologico: 0 };

/** Coleta as medidas alvo com a melhor fonte disponível (perfil observado > estimado). */
function collect(ms: Measurement[]): Map<string, Measurement> {
  const best = new Map<string, Measurement>();
  for (const m of ms) {
    if (m.value === null || m.confidence < MIN_CONF * 0.6) continue;
    const key = m.id.replace(/Est$/, '');
    const ref = referenceFor(key);
    if (!ref?.target) continue;
    const cur = best.get(key);
    if (!cur || m.confidence > cur.confidence) best.set(key, m);
  }
  return best;
}

function balance(ms: Map<string, Measurement>, confOf: (k: string) => number): number {
  let b = 0;
  for (const [k, m] of ms) {
    const ref = referenceFor(k)!;
    const dev = normalizedDeviation(m.value!, ref);
    b += ref.weight * confOf(k) * dev * dev;
  }
  return b;
}

/** Medidas recalculadas após deformação (frontal + perfil estimado + perfis reais + superfície prevista). */
function evaluate(ctx: Ctx, params: SimParams): Measurement[] {
  const fr = ctx.frontal;
  const deformedF = deformFrontalized3D(params, ctx.geom);
  const lmView = toViewOrientation(deformedF, ctx.geom);
  const out: Measurement[] = computeMeasurements({
    lm: lmView,
    unc: null,
    frame: computeFaceFrame(lmView),
    view: 'frontal',
    pose: fr.pose,
    quality: fr.quality,
    trichion: fr.trichion,
  });
  out.push(...estimatedProfileFromFrontal(deformedF, fr.quality));
  for (const p of ctx.profiles) {
    const lv = toViewOrientation(deformFrontalized3D(params, p.geom), p.geom);
    out.push(...computeMeasurements({ lm: lv, unc: null, frame: computeFaceFrame(lv), view: p.analysis.view!, pose: p.analysis.pose, quality: p.analysis.quality, trichion: null, manual: p.analysis.manualPoints }));
  }
  // métricas de superfície: efeito previsto pelos acoplamentos documentados dos operadores
  for (const s of fr.measurements.filter((m) => m.group === 'surface' && m.value !== null)) {
    let v = s.value!;
    for (const [id, p] of Object.entries(params)) {
      const eff = buildCalibrated(id, p)?.surface?.[s.id as 'infraorbitalShadow' | 'nasolabialShadow'];
      if (eff) v = v + (1 - v) * Math.min(1, eff);
    }
    out.push({ ...s, value: v });
  }
  return out;
}

function identityCost(params: SimParams, g: ViewGeom): number {
  const d = deformFrontalized3D(params, g);
  let s = 0;
  for (let i = 0; i < 468; i++) {
    s += Math.hypot(d[i * 3] - g.frontalized[i * 3], d[i * 3 + 1] - g.frontalized[i * 3 + 1], d[i * 3 + 2] - g.frontalized[i * 3 + 2]);
  }
  return s / 468 / g.ipd3d;
}

const fmt = (v: number, unit: string) =>
  unit === 'deg' ? `${v.toFixed(0)}°` : unit === 'ratio' ? dec(v, 2) : unit === 'index' ? v.toFixed(0) : `${dec(v, 1)}%`;

export function runHarmony(frontal: ViewAnalysis, profileViews: ViewAnalysis[] = []): HarmonyReport {
  const notes: string[] = [
    'As sugestões são possibilidades a discutir com profissionais habilitados — não são diagnóstico, prescrição nem garantia de resultado.',
    'Faixas de referência variam entre populações; características fora da faixa não são defeitos.',
  ];
  if (!frontal.quality.measurable || !frontal.frontalized || !frontal.rotation) {
    return { opportunities: [], preserve: [], baseline: { balance: 0, considered: 0, outOfRange: 0 }, notes: [...notes, 'Sem uma captura frontal válida não é possível avaliar a harmonia.'] };
  }
  const geom = makeViewGeom(frontal.landmarks, frontal.rotation, frontal.frontalized);
  const profiles = profileViews
    .filter((p) => p.view && p.view.startsWith('profile') && p.rotation && p.frontalized && p.quality.measurable)
    .map((p) => ({ analysis: p, geom: makeViewGeom(p.landmarks, p.rotation!, p.frontalized!) }));
  const ctx: Ctx = { frontal, geom, profiles };

  const baseMs = [...frontal.measurements, ...profileViews.flatMap((p) => p.measurements)];
  const base = collect(baseMs);
  const confOf = (k: string) => base.get(k)?.confidence ?? 0;
  // recalcula a base pelo MESMO pipeline da avaliação (evita viés entre caminhos de cálculo)
  const base2 = collect(evaluate(ctx, {}));
  const B0s = balance(base2, confOf);
  const outOfRange = [...base.entries()].filter(([k, m]) => normalizedDeviation(m.value!, referenceFor(k)!) > 0).length;

  const opportunities: Opportunity[] = [];
  for (const proc of PROCEDURES.filter((p) => p.kind === 'geometric' && p.category !== 'aging')) {
    let best: { params: SimParams; delta: number; idc: number; net: number; intensity: number; after: Map<string, Measurement> } | null = null;
    for (const prm of proc.params) {
      const dirs = prm.min < 0 ? [1, -1] : [1];
      for (const dir of dirs) {
        const grid = [0.25, 0.5, 0.75, 1].map((k) => k * dir * (dir > 0 ? prm.max : -prm.min));
        const evals = grid.map((v) => {
          const params: SimParams = { [proc.id]: { [prm.id]: v } };
          const after = collect(evaluate(ctx, params));
          const delta = B0s - balance(after, confOf);
          return { params, delta, v, after };
        });
        const maxDelta = Math.max(...evals.map((e) => e.delta));
        if (maxDelta <= 0) continue;
        const pick = evals.find((e) => e.delta >= 0.75 * maxDelta)!;
        const idc = identityCost(pick.params, geom);
        const net = pick.delta - 3 * idc - (INVASIVE_PENALTY[proc.clinical] ?? 0);
        if (!best || net > best.net) best = { params: pick.params, delta: pick.delta, idc, net, intensity: Math.abs(pick.v), after: pick.after };
      }
    }
    if (!best || best.net < 0.015 || best.delta < 0.02) continue;
    // características que motivam a sugestão: as que mais se aproximaram da faixa
    const drivers = [...base.entries()]
      .map(([k, m]) => {
        const ref = referenceFor(k)!;
        const before = normalizedDeviation(m.value!, ref);
        const a = best!.after.get(k);
        const after = a ? normalizedDeviation(a.value!, ref) : before;
        return { k, m, ref, gain: ref.weight * confOf(k) * (before * before - after * after), before, after, a };
      })
      .filter((d) => d.gain > 0.004 && d.before > 0)
      .sort((x, y) => y.gain - x.gain);
    if (!drivers.length) continue;
    const confidence = Math.min(1, drivers.slice(0, 2).reduce((s, d) => s + d.m.confidence, 0) / Math.min(2, drivers.length));
    if (confidence < MIN_CONF) continue;
    const alts = ALTERNATIVES[proc.id] ?? [];
    const pickCat: ClinicalCategory =
      proc.clinical === 'cirurgico'
        ? 'cirurgico'
        : best.intensity > 0.75 && alts.some((a) => a.category === 'cirurgico')
          ? 'cirurgico'
          : (proc.clinical as ClinicalCategory);
    // regiões afetadas: medidas que mudaram (simulação) + dependências documentadas
    const measuredChanges = [...best.after.entries()]
      .map(([k, a]) => ({ k, a, b: base2.get(k) }))
      .filter((x) => x.b && Math.abs(x.a.value! - x.b.value!) > 0.15 * ((referenceFor(x.k)!.max - referenceFor(x.k)!.min) / 2));
    const affected = new Map<RegionId, { effect: string; measured: string | null }>();
    for (const c of measuredChanges) {
      affected.set(c.a.region, {
        effect: `${c.a.label}: ${fmt(c.b!.value!, c.a.unit)} → ${fmt(c.a.value!, c.a.unit)}`,
        measured: c.a.id,
      });
    }
    for (const d of DEPENDENCIES.filter((e) => e.from === proc.region || (proc.region === 'infraorbital' && e.from === 'infraorbital'))) {
      if (!affected.has(d.to)) affected.set(d.to, { effect: d.relation, measured: null });
    }
    const main = drivers[0];
    opportunities.push({
      id: `opp-${proc.id}`,
      procedureId: proc.id,
      title: proc.label,
      region: proc.region,
      primaryCategory: pickCat,
      observed: drivers.slice(0, 3).map((d) => ({
        measurementId: d.m.id,
        label: d.m.label,
        value: d.m.value!,
        unit: d.m.unit,
        reference: { min: d.ref.min, max: d.ref.max },
        status: referenceStatus(d.m.value!, d.ref),
        provenance: d.m.provenance,
        confidence: d.m.confidence,
      })),
      why: WHY[main.k] ?? 'Esta característica participa do equilíbrio entre as regiões do rosto.',
      objective: proc.summary,
      alternatives: alts,
      affectedRegions: [...affected.entries()].map(([region, v]) => ({ region, label: REGION_LABEL[region], ...v })),
      benefits: drivers.slice(0, 3).map((d) => `Aproxima “${d.m.label}” da faixa de referência (${fmt(d.m.value!, d.m.unit)} → ${fmt(d.a?.value ?? d.m.value!, d.m.unit)}; faixa ${fmt(d.ref.min, d.m.unit)}–${fmt(d.ref.max, d.m.unit)}).`),
      limitations: [
        ...proc.limitations,
        ...(drivers.some((d) => d.m.provenance === 'estimated') ? ['Parte da análise usa estimativas (profundidade inferida ou indicadores de imagem); uma captura de perfil aumenta a confiabilidade.'] : []),
      ],
      confidence,
      professional:
        pickCat === 'cirurgico'
          ? 'Requer consulta com cirurgião plástico ou especialista qualificado.'
          : 'Requer avaliação presencial por médico(a) habilitado(a), que considerará anatomia, saúde, histórico e expectativas.',
      previewParams: best.params,
      score: { deltaBalance: best.delta, identityCost: best.idc, net: best.net, intensity: best.intensity },
    });
  }
  opportunities.sort((a, b) => b.score.net - a.score.net);

  // características a preservar
  const preserve: PreservedFeature[] = [];
  for (const [k, m] of base) {
    if (m.confidence < MIN_CONF) continue;
    const ref = referenceFor(k)!;
    if (normalizedDeviation(m.value!, ref) === 0)
      preserve.push({ label: m.label, detail: `${fmt(m.value!, m.unit)} — dentro da faixa de referência (${fmt(ref.min, m.unit)}–${fmt(ref.max, m.unit)}).`, measurementId: m.id, kind: 'dentroDaFaixa' });
    else if (!opportunities.some((o) => o.observed.some((x) => x.measurementId === m.id)))
      preserve.push({ label: m.label, detail: `${fmt(m.value!, m.unit)} — fora da faixa, mas nenhuma alternativa simulada traz ganho de equilíbrio que justifique alterar esta característica individual.`, measurementId: m.id, kind: 'semGanho' });
  }
  for (const m of frontal.measurements.filter((x) => x.value !== null && x.confidence >= MIN_CONF)) {
    const ref = referenceFor(m.id);
    if (ref && !ref.target) preserve.push({ label: m.label, detail: `${fmt(m.value!, m.unit)} — característica estrutural/descritiva. ${ref.note}`, measurementId: m.id, kind: 'estrutural' });
  }
  if (!opportunities.length) notes.push('Nenhuma alteração simulada trouxe ganho de equilíbrio suficiente frente ao custo para a identidade. Isso é um resultado legítimo: não há indicação estética evidente a partir destas fotos.');
  return { opportunities, preserve, baseline: { balance: B0s, considered: base.size, outOfRange }, notes };
}

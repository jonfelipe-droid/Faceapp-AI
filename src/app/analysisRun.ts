/**
 * Análise consolidada que roda na tela "Analisando seu rosto" — progresso REAL, sem temporizadores
 * fingindo trabalho. Cada etapa chama as mesmas funções do motor (nenhum cálculo novo ou alterado):
 *
 *  1. fotos e pontos  — resultado por vista já calculado na captura (detecção com até 5 passagens/TTA);
 *                       a etapa confere e resume o que existe (marcada como "feita na captura").
 *  2. consistência    — checkConsistency entre as vistas (roda agora).
 *  3. harmonia        — runHarmony: simula as alternativas sobre a malha e recalcula as medidas (roda agora).
 *  4. pele            — analyzeSkin sobre a foto frontal (roda agora).
 *  5. visualização 3D — carrega o módulo 3D local para o diagnóstico (roda agora).
 *
 * As etapas 3 e 4 são as mesmas de store.recompute(); repeti-las aqui produz exatamente o mesmo resultado
 * (determinístico) e é o que a tela mostra acontecendo.
 */
import { dec } from '../core/format';
import { checkConsistency, type ConsistencyItem } from '../core/capture/consistency';
import { runHarmony, type HarmonyReport } from '../core/harmony/engine';
import { analyzeSkin, type SkinReport } from '../core/skin/analysis';
import { VIEW_IDS, type ViewId } from '../core/types';
import { imageDataOf } from './imageIO';
import type { CaptureEntry } from './pipeline';

export type RunStepId = 'views' | 'consistency' | 'harmony' | 'skin' | 'viewer3d';
export type RunStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export interface RunStep {
  id: RunStepId;
  label: string;
  status: RunStatus;
  /** tempo real gasto nesta etapa (ms); null se feita antes (na captura) */
  ms: number | null;
  detail: string;
}

export interface RunResult {
  harmony: HarmonyReport | null;
  skin: SkinReport | null;
  consistency: ConsistencyItem[];
}

const LABEL: Record<RunStepId, string> = {
  views: 'Fotos e pontos de referência',
  consistency: 'Consistência entre as vistas',
  harmony: 'Proporções, simetria e harmonia',
  skin: 'Análise de pele',
  viewer3d: 'Visualização 3D',
};

export function initialSteps(): RunStep[] {
  return (Object.keys(LABEL) as RunStepId[]).map((id) => ({ id, label: LABEL[id], status: 'pending', ms: null, detail: '' }));
}

const frame = () => new Promise<void>((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));

function viewsSummary(captures: Partial<Record<ViewId, CaptureEntry>>): string {
  const parts = VIEW_IDS.filter((v) => captures[v]).map((v) => {
    const c = captures[v]!;
    if (!c.detection) return `${v}: pontos manuais`;
    const unc = c.detection.uncertainty;
    let mean = 0;
    if (unc) {
      for (let i = 0; i < unc.length; i++) mean += unc[i];
      mean /= unc.length;
    }
    return `${c.detection.passes} passagem(ns)${unc ? `, incerteza ±${dec(mean, 1)} px` : ''}`;
  });
  const n = VIEW_IDS.filter((v) => captures[v]).length;
  return `${n} de 5 vistas · ${parts[0] ?? ''} na frontal`;
}

/**
 * Executa a análise consolidada; `onStep` recebe a lista atualizada a cada mudança.
 * Lança erro se não houver captura frontal detectada (a análise precisa dela).
 */
export async function runConsolidatedAnalysis(
  captures: Partial<Record<ViewId, CaptureEntry>>,
  onStep: (steps: RunStep[]) => void,
  load3d: () => Promise<unknown>,
): Promise<RunResult> {
  const steps = initialSteps();
  const set = (id: RunStepId, patch: Partial<RunStep>) => {
    const s = steps.find((x) => x.id === id)!;
    Object.assign(s, patch);
    onStep(steps.map((x) => ({ ...x })));
  };
  const timed = async <T,>(id: RunStepId, fn: () => T | Promise<T>, detail: (r: T) => string): Promise<T | null> => {
    set(id, { status: 'running' });
    await frame();
    const t0 = performance.now();
    try {
      const r = await fn();
      set(id, { status: 'done', ms: performance.now() - t0, detail: detail(r) });
      return r;
    } catch (e) {
      set(id, { status: 'failed', ms: performance.now() - t0, detail: (e as Error).message });
      return null;
    }
  };

  const fr = captures.frontal;
  if (!fr || !fr.detection) throw new Error('A análise precisa de uma foto frontal com rosto detectado.');

  // 1 · resultado por vista (feito durante a captura)
  set('views', { status: 'done', ms: null, detail: `${viewsSummary(captures)} (processadas na captura)` });
  await frame();

  // 2 · consistência entre as vistas
  const consistency =
    (await timed('consistency', () => checkConsistency(Object.fromEntries(Object.entries(captures).map(([v, c]) => [v, c!.analysis]))), (r) =>
      r.length ? `${r.filter((i) => i.status === 'ok').length} de ${r.length} critérios coerentes` : 'só há uma vista — nada a comparar',
    )) ?? [];

  // 3 · harmonia (simulação das alternativas e recálculo das medidas)
  const profiles = (['profileLeft', 'profileRight'] as ViewId[]).map((v) => captures[v]?.analysis).filter((a): a is NonNullable<typeof a> => !!a);
  const harmony = await timed('harmony', () => runHarmony(fr.analysis, profiles), (r) => `${r.baseline.considered} medidas comparadas com faixas de referência · ${r.opportunities.length} possibilidade(s) avaliada(s)`);

  // 4 · pele
  const skin = await timed('skin', () => analyzeSkin(imageDataOf(fr.canvas), fr.detection!.landmarks, fr.analysis.quality), (r) => `${r.findings.filter((f) => f.value !== null).length} indicador(es) calculado(s)`);

  // 5 · módulo 3D local
  await timed('viewer3d', load3d, () => 'malha de 468 pontos pronta para visualização');

  return { harmony, skin, consistency };
}

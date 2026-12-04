/** Estado global do app (em memória por padrão; persistência cifrada só com consentimento). */
import { create } from 'zustand';
import type { ManualPoint } from '../core/analysis/measurements';
import { runHarmony, type HarmonyReport } from '../core/harmony/engine';
import { analyzeSkin, type SkinReport } from '../core/skin/analysis';
import { isNeutral, type SimParams } from '../core/simulation/operators';
import type { AgingFactors } from '../core/aging/model';
import type { ViewId } from '../core/types';
import { imageDataOf } from './imageIO';
import { reanalyze, type CaptureEntry } from './pipeline';
import { readVoice, writeVoice, type Voice } from './voice';

export type LayerId =
  | 'axis' | 'thirds' | 'horizontals' | 'points' | 'distances' | 'symmetry' | 'mesh' | 'jaw' | 'nose' | 'malar' | 'regions' | 'hairline' | 'skinMap';

export interface LayerState {
  on: boolean;
  opacity: number;
}

export const LAYER_META: Record<LayerId, { label: string; color: string; legend: string }> = {
  axis: { label: 'Eixo central', color: '#c9a96e', legend: 'Eixo de simetria ótimo (melhor reflexão dos pares bilaterais).' },
  thirds: { label: 'Terços faciais', color: '#7fc7d9', legend: 'Linhas da glabela, subnasal e mento (e linha do cabelo, se disponível).' },
  horizontals: { label: 'Linhas horizontais', color: '#a99bd6', legend: 'Linha das pupilas, das comissuras e quintos horizontais.' },
  points: { label: 'Pontos anatômicos', color: '#e9e6e1', legend: 'Pontos de referência usados nas medidas (toque para detalhes).' },
  distances: { label: 'Distâncias', color: '#d9b36b', legend: 'Segmentos da medida selecionada na aba Proporções.' },
  symmetry: { label: 'Simetria', color: '#d98c8c', legend: 'Pontos do lado direito refletidos no eixo (anel) e seus pares (ponto); a linha mostra a diferença.' },
  mesh: { label: 'Malha facial', color: '#7fc7d9', legend: 'Malha de 468 pontos estimada pelo modelo.' },
  jaw: { label: 'Contorno mandibular', color: '#9cc5a1', legend: 'Contorno da mandíbula e ângulos mandibulares aparentes.' },
  nose: { label: 'Proporções nasais', color: '#d9b36b', legend: 'Largura alar, distância intercantal e altura nasal.' },
  malar: { label: 'Estrutura malar', color: '#d98c8c', legend: 'Regiões malar, infraorbital e sulco nasolabial.' },
  regions: { label: 'Regiões anatômicas', color: '#a99bd6', legend: 'Áreas usadas na análise e na simulação.' },
  hairline: { label: 'Linha do cabelo', color: '#e9e6e1', legend: 'Estimada por imagem ou marcada manualmente (arraste para ajustar).' },
  skinMap: { label: 'Mapa de pele', color: '#d9b36b', legend: 'Manchas aparentes (círculos) e vermelhidão aparente (pontos).' },
};

const DEFAULT_LAYERS: Record<LayerId, LayerState> = {
  axis: { on: true, opacity: 0.9 },
  thirds: { on: true, opacity: 0.85 },
  horizontals: { on: false, opacity: 0.8 },
  points: { on: false, opacity: 0.9 },
  distances: { on: true, opacity: 0.95 },
  symmetry: { on: false, opacity: 0.85 },
  mesh: { on: false, opacity: 0.35 },
  jaw: { on: false, opacity: 0.85 },
  nose: { on: false, opacity: 0.85 },
  malar: { on: false, opacity: 0.5 },
  regions: { on: false, opacity: 0.35 },
  hairline: { on: true, opacity: 0.9 },
  skinMap: { on: false, opacity: 0.9 },
};

export interface Scenario {
  id: string;
  name: string;
  params: SimParams;
  createdAt: number;
}

export interface Consent {
  /** consentimento para processar as imagens faciais (obrigatório para capturar) */
  processing: boolean;
  /** armazenamento cifrado opcional neste aparelho */
  persistence: boolean;
  acceptedAt: number | null;
  /** declaração de maioridade (registros antigos, anteriores a este campo, já a exigiam) */
  ageConfirmed?: boolean;
  /** versão do texto de consentimento aceito */
  version?: number;
}

interface State {
  consent: Consent;
  /** preferência de comunicação (linguagem e ilustrações apenas; nunca usada em cálculos) */
  voice: Voice | null;
  setVoice(v: Voice): void;
  captures: Partial<Record<ViewId, CaptureEntry>>;
  activeView: ViewId;
  harmony: HarmonyReport | null;
  skin: SkinReport | null;
  busy: string | null;
  toast: { text: string; kind: 'info' | 'error' | 'ok' } | null;
  layers: Record<LayerId, LayerState>;
  selectedMeasurement: string | null;
  sim: { params: SimParams; past: SimParams[]; future: SimParams[]; scenarios: Scenario[] };
  aging: AgingFactors;

  setConsent(c: Partial<Consent>): void;
  setCapture(e: CaptureEntry): void;
  removeCapture(v: ViewId): void;
  clearAll(): void;
  setManualPoints(v: ViewId, pts: Partial<Record<string, ManualPoint>>): void;
  setActiveView(v: ViewId): void;
  setBusy(b: string | null): void;
  notify(text: string, kind?: 'info' | 'error' | 'ok'): void;
  setLayer(id: LayerId, patch: Partial<LayerState>): void;
  selectMeasurement(id: string | null): void;
  /** altera parâmetros do simulador (registra histórico quando commit=true) */
  setSimParam(proc: string, param: string, value: number, commit?: boolean): void;
  commitSim(): void;
  applySimParams(p: SimParams): void;
  undo(): void;
  redo(): void;
  resetSim(): void;
  saveScenario(name: string): void;
  deleteScenario(id: string): void;
  loadScenario(id: string): void;
  setAging(a: Partial<AgingFactors>): void;
  recompute(): void;
}

const clone = (p: SimParams): SimParams => JSON.parse(JSON.stringify(p));
let lastCommitted: SimParams = {};

export const useApp = create<State>((set, get) => ({
  consent: { processing: false, persistence: false, acceptedAt: null },
  voice: readVoice(),
  setVoice: (v) => {
    writeVoice(v);
    set({ voice: v });
  },
  captures: {},
  activeView: 'frontal',
  harmony: null,
  skin: null,
  busy: null,
  toast: null,
  layers: DEFAULT_LAYERS,
  selectedMeasurement: null,
  sim: { params: {}, past: [], future: [], scenarios: [] },
  aging: { age: null, sun: 'moderada', smoking: false },

  setConsent: (c) => set((s) => ({ consent: { ...s.consent, ...c } })),
  setCapture: (e) => {
    set((s) => ({ captures: { ...s.captures, [e.view]: e }, activeView: s.captures.frontal || e.view !== 'frontal' ? s.activeView : 'frontal' }));
    get().recompute();
  },
  removeCapture: (v) => {
    set((s) => {
      const c = { ...s.captures };
      delete c[v];
      return { captures: c };
    });
    get().recompute();
  },
  clearAll: () => {
    lastCommitted = {};
    set({ captures: {}, harmony: null, skin: null, sim: { params: {}, past: [], future: [], scenarios: [] }, selectedMeasurement: null, activeView: 'frontal' });
  },
  setManualPoints: (v, pts) => {
    const e = get().captures[v];
    if (!e) return;
    set((s) => ({ captures: { ...s.captures, [v]: reanalyze(e, pts) } }));
    get().recompute();
  },
  setActiveView: (v) => set({ activeView: v }),
  setBusy: (b) => set({ busy: b }),
  notify: (text, kind = 'info') => {
    set({ toast: { text, kind } });
    window.setTimeout(() => {
      if (get().toast?.text === text) set({ toast: null });
    }, kind === 'error' ? 7000 : 3500);
  },
  setLayer: (id, patch) => set((s) => ({ layers: { ...s.layers, [id]: { ...s.layers[id], ...patch } } })),
  selectMeasurement: (id) => set((s) => ({ selectedMeasurement: id, layers: id ? { ...s.layers, distances: { ...s.layers.distances, on: true } } : s.layers })),

  setSimParam: (proc, param, value, commit = false) => {
    set((s) => {
      const params = clone(s.sim.params);
      params[proc] = { ...(params[proc] ?? {}), [param]: value };
      return { sim: { ...s.sim, params } };
    });
    if (commit) get().commitSim();
  },
  commitSim: () =>
    set((s) => {
      if (JSON.stringify(s.sim.params) === JSON.stringify(lastCommitted)) return s;
      const past = [...s.sim.past, clone(lastCommitted)].slice(-60);
      lastCommitted = clone(s.sim.params);
      return { sim: { ...s.sim, past, future: [] } };
    }),
  applySimParams: (p) => {
    set((s) => ({ sim: { ...s.sim, params: clone(p) } }));
    get().commitSim();
  },
  undo: () =>
    set((s) => {
      if (!s.sim.past.length) return s;
      const prev = s.sim.past[s.sim.past.length - 1];
      const future = [clone(s.sim.params), ...s.sim.future];
      lastCommitted = clone(prev);
      return { sim: { ...s.sim, params: clone(prev), past: s.sim.past.slice(0, -1), future } };
    }),
  redo: () =>
    set((s) => {
      if (!s.sim.future.length) return s;
      const next = s.sim.future[0];
      const past = [...s.sim.past, clone(s.sim.params)];
      lastCommitted = clone(next);
      return { sim: { ...s.sim, params: clone(next), past, future: s.sim.future.slice(1) } };
    }),
  resetSim: () => {
    if (isNeutral(get().sim.params)) return;
    set((s) => ({ sim: { ...s.sim, params: {} } }));
    get().commitSim();
  },
  saveScenario: (name) =>
    set((s) => ({
      sim: { ...s.sim, scenarios: [...s.sim.scenarios, { id: `sc-${Date.now().toString(36)}`, name, params: clone(s.sim.params), createdAt: Date.now() }] },
    })),
  deleteScenario: (id) => set((s) => ({ sim: { ...s.sim, scenarios: s.sim.scenarios.filter((x) => x.id !== id) } })),
  loadScenario: (id) => {
    const sc = get().sim.scenarios.find((x) => x.id === id);
    if (sc) get().applySimParams(sc.params);
  },
  setAging: (a) => set((s) => ({ aging: { ...s.aging, ...a } })),

  recompute: () => {
    const { captures } = get();
    const fr = captures.frontal;
    if (!fr || !fr.detection) {
      set({ harmony: null, skin: null });
      return;
    }
    const profiles = (['profileLeft', 'profileRight'] as ViewId[]).map((v) => captures[v]?.analysis).filter((a): a is NonNullable<typeof a> => !!a);
    const harmony = runHarmony(fr.analysis, profiles);
    const skin = analyzeSkin(imageDataOf(fr.canvas), fr.detection.landmarks, fr.analysis.quality);
    set({ harmony, skin });
  },
}));

/** Para testes E2E e depuração local (não expõe dados a terceiros). */
export function exposeForTests() {
  (window as unknown as { __faceform?: unknown }).__faceform = { get: () => useApp.getState() };
}

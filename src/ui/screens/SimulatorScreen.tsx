import { dec } from '../../core/format';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeFaceFrame } from '../../core/analysis/faceFrame';
import { computeMeasurements, type Measurement } from '../../core/analysis/measurements';
import { VIEW_LABEL } from '../../core/capture/pose';
import { DEPENDENCIES } from '../../core/harmony/catalog';
import { REGION_LABEL } from '../../core/landmarks/anatomy';
import { analyzeSkin } from '../../core/skin/analysis';
import { buildDeformation2D, deformFrontalized3D, deformLandmarks2D, makeViewGeom, type Deformation2D } from '../../core/simulation/deformation';
import { CATEGORY_LABEL, MODEL_LABEL, PROCEDURES, isNeutral, type ProcedureSim, type SimCategory, type SimParams } from '../../core/simulation/operators';
import { VIEW_IDS, type ViewId } from '../../core/types';
import { imageDataOf } from '../../app/imageIO';
import type { CaptureEntry } from '../../app/pipeline';
import { useApp } from '../../app/store';
import { computeSkinMaps } from '../render/skinMaps';
import { SimRenderer } from '../render/simRenderer';
import { ImageStage, type StageHandle } from '../components/ImageStage';
import { Face3D } from '../components/Face3DLazy';
import { RangeControl } from '../components/RangeControl';
import { IconRedo, IconUndo } from '../components/Icons';
import { DiagPanel } from '../components/DiagPanel';
import { DEFAULT_DIAG_LAYERS, diagEnabled, drawDiagOverlay, type DiagLayerId } from '../render/diagOverlay';
import { fmtValue } from './ProportionsScreen';
import { faceFocus } from '../render/focus';
import { NeedFrontal } from './NeedFrontal';

type Compare = 'after' | 'before' | 'split' | 'side' | '3d';

export function skinParamsOf(p: SimParams) {
  const s = p.skin ?? {};
  return { texture: s.texture ?? 0, spots: s.spots ?? 0, wrinkles: s.wrinkles ?? 0, redness: s.redness ?? 0, tone: s.tone ?? 0 };
}

export interface SimSetup {
  renderer: SimRenderer;
  geom: ReturnType<typeof makeViewGeom>;
  maps: ReturnType<typeof computeSkinMaps>;
}

/** Prepara renderizador + mapas para uma captura (reaproveitado pelo Future Face). Cria e libera o
 * contexto WebGL no mesmo efeito (seguro com StrictMode). */
export function useSimSetup(entry: CaptureEntry | undefined): SimSetup | null {
  const skin = useApp((s) => s.skin);
  const [setup, setSetup] = useState<SimSetup | null>(null);
  const skinRef = useRef(skin);
  skinRef.current = skin;
  useEffect(() => {
    if (!entry?.detection) {
      setSetup(null);
      return;
    }
    const r = new SimRenderer();
    const img = imageDataOf(entry.canvas);
    const maps = computeSkinMaps(img, entry.detection.landmarks, entry.analysis.quality.ipdPx, entry.view === 'frontal' ? skinRef.current : null);
    r.setImage(entry.canvas, entry.detection.landmarks, maps);
    const geom = makeViewGeom(entry.detection.landmarks, entry.analysis.rotation, entry.analysis.frontalized ?? undefined);
    setSetup({ renderer: r, geom, maps });
    return () => r.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id]);
  return setup;
}

const fmtPct = (signed: boolean) => (v: number) => `${signed && v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

/** Um controle de procedimento: prévia ao vivo (1 por quadro) e histórico só no fim do gesto. */
const ParamSlider = memo(function ParamSlider({ procId, q, value }: { procId: string; q: ProcedureSim['params'][number]; value: number }) {
  const onLive = useCallback((v: number) => useApp.getState().setSimParam(procId, q.id, v), [procId, q.id]);
  const onCommit = useCallback(() => useApp.getState().commitSim(), []);
  const format = useMemo(() => fmtPct(q.min < 0), [q.min]);
  return (
    <RangeControl id={`${procId}-${q.id}`} label={q.label} value={value} min={q.min} max={q.max} step={q.step} onLive={onLive} onCommit={onCommit} format={format} testId={`slider-${procId}-${q.id}`} hint={q.hint} />
  );
});

function ProcedureCard({ p, params }: { p: ProcedureSim; params: SimParams }) {
  const vals = params[p.id] ?? {};
  const active = Object.values(vals).some((v) => Math.abs(v) > 1e-6);
  const [open, setOpen] = useState(false);
  return (
    <div className="card flat stack" style={{ gap: 8, borderColor: active ? 'rgba(201,169,110,0.35)' : undefined }} data-testid={`proc-${p.id}`}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong className="small">{p.label}</strong>
        <span className="row" style={{ gap: 4 }}>
          {p.illustrative ? (
            <span className="chip warn tiny" title="Representa volume por luz e sombra ou pele; não é deslocamento anatômico validado.">Ilustrativo</span>
          ) : (
            <span className="chip info tiny" title="Deslocamento geométrico do seu próprio rosto, ancorado em pontos anatômicos. Não tem validação clínica.">Geometria</span>
          )}
          {p.clinical === 'cirurgico' && <span className="chip bad tiny">Cirúrgico</span>}
        </span>
      </div>
      <div className="tiny muted">{p.summary}</div>
      {p.params.map((q) => (
        <ParamSlider key={q.id} procId={p.id} q={q} value={vals[q.id] ?? q.default} />
      ))}
      <button className="linkish tiny" style={{ textAlign: 'left' }} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Ocultar limitações e relações' : 'Limitações e relações com outras regiões'}
      </button>
      {open && (
        <div className="tiny muted" style={{ display: 'grid', gap: 4 }}>
          <div data-testid={`models-${p.id}`}><strong>Modelo:</strong> {p.models.map((m) => MODEL_LABEL[m]).join(' · ')}</div>
          {p.limitations.map((l) => <div key={l}>• {l}</div>)}
          {p.secondary.map((s) => <div key={s.effect}>↳ <strong>{REGION_LABEL[s.region]}</strong>: {s.effect}</div>)}
        </div>
      )}
    </div>
  );
}

export function SimulatorScreen() {
  const captures = useApp((s) => s.captures);
  const params = useApp((s) => s.sim.params);
  const past = useApp((s) => s.sim.past);
  const future = useApp((s) => s.sim.future);
  const scenarios = useApp((s) => s.sim.scenarios);
  const { undo, redo, resetSim, saveScenario, loadScenario, deleteScenario, notify } = useApp.getState();
  const skinReport = useApp((s) => s.skin);
  const [view, setView] = useState<ViewId>('frontal');
  const [cat, setCat] = useState<SimCategory>('volume');
  const [compare, setCompare] = useState<Compare>('after');
  const [split, setSplit] = useState(0.5);
  const [scName, setScName] = useState('');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [skinCompare, setSkinCompare] = useState<{ label: string; before: number | null; after: number | null }[] | null>(null);
  const entry = captures[view]?.detection ? captures[view] : captures.frontal;
  const setup = useSimSetup(entry);
  const stage = useRef<StageHandle>(null);
  const out = useRef<HTMLCanvasElement | null>(null);
  const [def, setDef] = useState<Deformation2D | null>(null);
  const [renderMs, setRenderMs] = useState(0);
  // modo de diagnóstico (?diag=1): camadas visuais do motor sobre o palco
  const diagOn = useMemo(diagEnabled, []);
  const [diagLayers, setDiagLayers] = useState(DEFAULT_DIAG_LAYERS);
  useEffect(() => {
    if (diagOn) stage.current?.redraw();
  }, [diagOn, diagLayers]);

  useEffect(() => {
    if (!setup) return;
    const d = isNeutral(params) ? null : buildDeformation2D(params, setup.geom);
    out.current = setup.renderer.render(d, skinParamsOf(params));
    setDef(d);
    setRenderMs(setup.renderer.lastMs);
    stage.current?.redraw();
  }, [params, setup]);

  // Efeitos nas medidas (vista frontal): cálculo PESADO, feito só quando o gesto assenta (160 ms sem
  // mudanças) — durante o arrasto nada aqui se altera, então o layout não se mexe.
  const [settledDef, setSettledDef] = useState<Deformation2D | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => setSettledDef(def), 160);
    return () => window.clearTimeout(t);
  }, [def]);
  const deltas = useMemo(() => {
    if (!entry?.detection || entry.view !== 'frontal' || !settledDef) return [] as { m: Measurement; after: number }[];
    const def = settledDef;
    const a = entry.analysis;
    const lm2 = deformLandmarks2D(entry.detection.landmarks, def);
    const after = computeMeasurements({ lm: lm2, unc: null, frame: computeFaceFrame(lm2), view: 'frontal', pose: a.pose, quality: a.quality, trichion: a.trichion });
    return a.measurements
      .filter((m) => m.value !== null && !m.derived3d && m.group !== 'surface')
      .map((m) => ({ m, after: after.find((x) => x.id === m.id)?.value ?? null }))
      .filter((x): x is { m: Measurement; after: number } => x.after !== null && Math.abs(x.after - x.m.value!) > Math.max(0.004 * Math.abs(x.m.value!), 0.004))
      .sort((p, q) => Math.abs(q.after - q.m.value!) / Math.abs(q.m.value!) - Math.abs(p.after - p.m.value!) / Math.abs(p.m.value!));
  }, [settledDef, entry]);

  const activeProcs = PROCEDURES.filter((p) => p.category !== 'aging' && Object.values(params[p.id] ?? {}).some((v) => Math.abs(v) > 1e-6));
  const geometry3d = useMemo(() => (setup && compare === '3d' ? deformFrontalized3D(params, setup.geom) : null), [setup, params, compare]);

  if (!captures.frontal) return <NeedFrontal what="O simulador" />;
  if (!entry || !setup) return <div className="notice">A captura selecionada não tem detecção facial — simulação indisponível para esta vista.</div>;

  const renderScenarioThumb = (p: SimParams) => {
    const d = isNeutral(p) ? null : buildDeformation2D(p, setup.geom);
    const c = setup.renderer.render(d, skinParamsOf(p));
    const k = Math.min(1, 360 / Math.max(c.width, c.height));
    const t = document.createElement('canvas');
    t.width = Math.round(c.width * k);
    t.height = Math.round(c.height * k);
    t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
    return t.toDataURL('image/jpeg', 0.85);
  };
  const compareScenarios = () => {
    const res: Record<string, string> = { original: renderScenarioThumb({}) };
    for (const s of scenarios) res[s.id] = renderScenarioThumb(s.params);
    out.current = setup.renderer.render(def, skinParamsOf(params));
    setThumbs(res);
  };
  const runSkinCompare = () => {
    if (!entry.detection) return;
    const before = analyzeSkin(imageDataOf(entry.canvas), entry.detection.landmarks, entry.analysis.quality);
    const c = setup.renderer.render(null, skinParamsOf(params)); // só pele (geometria original preserva landmarks)
    const tmp = document.createElement('canvas');
    tmp.width = c.width;
    tmp.height = c.height;
    tmp.getContext('2d')!.drawImage(c, 0, 0);
    const after = analyzeSkin(imageDataOf(tmp), entry.detection.landmarks, entry.analysis.quality);
    out.current = setup.renderer.render(def, skinParamsOf(params));
    stage.current?.redraw();
    setSkinCompare(before.findings.map((f) => ({ label: f.label, before: f.value, after: after.findings.find((x) => x.id === f.id)?.value ?? null })));
  };

  const W = entry.canvas.width, H = entry.canvas.height;
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Simulador</div>
          <h1 className="display">Explore possibilidades</h1>
          <p className="lede">As alterações deformam a geometria do seu próprio rosto a partir dos pontos anatômicos — não são filtros de beleza. Olhos e estruturas de identidade ficam ancorados.</p>
        </div>
      </div>
      <div className="grid-2">
        <div className="stack col-contents">
          <div className="row">
            <div className="seg" aria-label="Modo de comparação">
              {(['after', 'before', 'split', 'side', '3d'] as Compare[]).map((c) => (
                <button key={c} aria-pressed={compare === c} onClick={() => setCompare(c)} data-testid={`cmp-${c}`}>
                  {c === 'after' ? 'Depois' : c === 'before' ? 'Antes' : c === 'split' ? 'Divisão' : c === 'side' ? 'Lado a lado' : '3D'}
                </button>
              ))}
            </div>
            <div className="seg" aria-label="Vista">
              {VIEW_IDS.map((v) => (
                <button key={v} aria-pressed={entry.view === v} disabled={!captures[v]?.detection} onClick={() => setView(v)}>
                  {VIEW_LABEL[v].replace(' (~45°)', '').replace('Oblíqua', 'Obl.')}
                </button>
              ))}
            </div>
          </div>
          <div className="sticky-mobile stack" style={{ gap: 8 }}>
          {compare === '3d' && geometry3d && entry.detection ? (
            <Face3D canvas={entry.canvas} landmarks={entry.detection.landmarks} geometry={geometry3d} />
          ) : (
            <ImageStage
              stageRef={stage}
              imgW={compare === 'side' ? W * 2 + 16 : W}
              imgH={H}
              testId="sim-stage"
              pageScroll={compare !== 'split'}
              focus={faceFocus(entry.detection?.landmarks, null, compare === 'side' ? W + 16 : 0)}
              ariaLabel="Resultado da simulação"
              draw={(g, v) => {
                const res = out.current;
                if (compare === 'before' || !res) g.drawImage(entry.canvas, 0, 0);
                else if (compare === 'after') g.drawImage(res, 0, 0);
                else if (compare === 'side') {
                  g.drawImage(entry.canvas, 0, 0);
                  g.drawImage(res, W + 16, 0);
                } else {
                  g.drawImage(res, 0, 0);
                  g.save();
                  g.beginPath();
                  g.rect(0, 0, W * split, H);
                  g.clip();
                  g.drawImage(entry.canvas, 0, 0);
                  g.restore();
                  g.fillStyle = '#c9a96e';
                  g.fillRect(W * split - 1.5, 0, 3, H);
                }
                if (diagOn && entry.detection) {
                  g.save();
                  if (compare === 'side') g.translate(W + 16, 0);
                  drawDiagOverlay(g, v.scale, entry.detection.landmarks, compare === 'before' ? null : def, diagLayers);
                  g.restore();
                }
              }}
              onDrag={(p, phase) => {
                if (compare !== 'split') return false;
                if (phase === 'start') return Math.abs(p.x - W * split) < W * 0.08;
                setSplit(Math.max(0.02, Math.min(0.98, p.x / W)));
              }}
              onTap={(p) => compare === 'split' && setSplit(Math.max(0.02, Math.min(0.98, p.x / W)))}
            >
              {compare === 'split' && <><span className="split-label" style={{ left: 12 }}>Antes</span><span className="split-label" style={{ right: 60 }}>Depois</span></>}
              {compare === 'side' && <><span className="split-label" style={{ left: 12 }}>Antes</span><span className="split-label" style={{ right: 60 }}>Depois</span></>}
              {def && def.safetyScale < 1 && (
                <span className="stage-badge" role="status" data-testid="safety-notice">
                  Intensidade limitada a {(def.safetyScale * 100).toFixed(0)}% para evitar dobra da malha
                </span>
              )}
            </ImageStage>
          )}
          </div>
          <div className="row">
            <button className="btn sm" onClick={undo} disabled={!past.length} data-testid="undo"><IconUndo /> Desfazer</button>
            <button className="btn sm" onClick={redo} disabled={!future.length} data-testid="redo"><IconRedo /> Refazer</button>
            <button className="btn sm" onClick={resetSim} disabled={isNeutral(params)} data-testid="reset">Restaurar original</button>
            <span className="spacer" />
            <span className="tiny muted num" data-testid="render-info">{setup.renderer.mode === 'webgl2' ? 'WebGL2' : 'Canvas 2D (sem efeitos de pele)'} · {renderMs.toFixed(0)} ms</span>
          </div>
          <div className="sim-active" data-testid="sim-active" aria-live="polite">
            {activeProcs.length === 0 ? (
              <span className="small muted">Imagem original — nenhuma alteração simulada.</span>
            ) : (
              <>
                <span className="tiny muted">Simulando:</span>
                {activeProcs.map((p) => (
                  <span key={p.id} className="chip tiny" data-testid={`sim-active-${p.id}`}>
                    {p.label}: {p.params.filter((q) => Math.abs(params[p.id]?.[q.id] ?? 0) > 1e-6).map((q) => `${q.label.toLowerCase()} ${Math.round((params[p.id]![q.id] ?? 0) * 100)}%`).join(', ')}
                  </span>
                ))}
              </>
            )}
          </div>
          {diagOn && entry.detection && (
            <DiagPanel
              layers={diagLayers}
              onLayer={(id: DiagLayerId, on) => setDiagLayers((l) => ({ ...l, [id]: on }))}
              def={def}
              geom={setup.geom}
              params={params}
              view={entry.view}
              renderMs={renderMs}
              original={() => imageDataOf(entry.canvas)}
              rendered={() => {
                const c = out.current;
                if (!c) return null;
                const t = document.createElement('canvas');
                t.width = c.width;
                t.height = c.height;
                const g2 = t.getContext('2d', { willReadFrequently: true })!;
                g2.drawImage(c, 0, 0);
                return imageDataOf(t);
              }}
              landmarks={entry.detection.landmarks}
            />
          )}
          <div className="notice small">
            <strong>Simulação ilustrativa.</strong> Mostra uma possibilidade geométrica e de pele, não um resultado clínico. Não indica produto, volume, unidades nem garante resultado. Efeitos marcados como “ilustrativo” usam luz e sombra para representar volume.
          </div>
          {deltas.length > 0 && (
            <div className="card order-late" data-testid="sim-effects">
              <h3>Efeitos nas medidas (interações entre regiões)</h3>
              <div className="scroll-x">
              <table className="data num">
                <thead><tr><th>Medida</th><th>Original</th><th>Simulado</th><th>Região</th></tr></thead>
                <tbody>
                  {deltas.slice(0, 10).map(({ m, after }) => (
                    <tr key={m.id}><td>{m.label}</td><td>{fmtValue(m, m.value!)}</td><td>{fmtValue(m, after)}</td><td className="tiny">{REGION_LABEL[m.region]}</td></tr>
                  ))}
                </tbody>
              </table>
              </div>
              {activeProcs.length > 0 && (
                <div className="tiny muted" style={{ marginTop: 8 }}>
                  Relações documentadas: {[...new Set(activeProcs.flatMap((p) => DEPENDENCIES.filter((d) => d.from === p.region).map((d) => `${REGION_LABEL[d.from]} → ${REGION_LABEL[d.to]}: ${d.relation}`)))].join(' · ')}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="stack sticky order-controls">
          <div className="seg" role="tablist" aria-label="Categorias de procedimento">
            {(['volume', 'nose', 'orbital', 'skin'] as SimCategory[]).map((c) => (
              <button key={c} role="tab" aria-pressed={cat === c} onClick={() => setCat(c)} data-testid={`cat-${c}`}>{CATEGORY_LABEL[c]}</button>
            ))}
          </div>
          <div className="tiny muted" data-testid="validation-legend">
            <strong>100% = limite superior da faixa de simulação</strong> definida para cada procedimento — não é quantidade de produto, de milímetros nem previsão de resultado. <strong>Geometria</strong>: deslocamento anatômico do seu rosto. <strong>Ilustrativo</strong>: luz/sombra ou pele. <strong>Nenhuma simulação possui validação clínica.</strong>
          </div>
          {cat === 'nose' && <div className="notice tiny">Rinomodelação (preenchimento) só ACRESCENTA volume e não substitui a rinoplastia; reduções de giba, largura ou ponta exigem cirurgia.</div>}
          {PROCEDURES.filter((p) => p.category === cat).map((p) => <ProcedureCard key={p.id} p={p} params={params} />)}
          {cat === 'skin' && (
            <div className="card flat stack" style={{ gap: 8 }}>
              <button className="btn sm" onClick={runSkinCompare} disabled={!skinReport || isNeutral({ skin: params.skin ?? {} })} data-testid="skin-compare">Comparar indicadores de pele (antes × depois)</button>
              {skinCompare && (
                <table className="data num tiny" data-testid="skin-compare-table">
                  <thead><tr><th>Indicador</th><th>Antes</th><th>Simulado</th></tr></thead>
                  <tbody>{skinCompare.map((r) => <tr key={r.label}><td>{r.label}</td><td>{r.before != null ? dec(r.before, 2) : '—'}</td><td>{r.after != null ? dec(r.after, 2) : '—'}</td></tr>)}</tbody>
                </table>
              )}
            </div>
          )}
          <div className="card stack" style={{ gap: 10 }}>
            <h3>Cenários</h3>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="text" placeholder="Nome do cenário" value={scName} onChange={(e) => setScName(e.target.value)} aria-label="Nome do cenário" data-testid="scenario-name" />
              <button className="btn sm" disabled={isNeutral(params)} onClick={() => { saveScenario(scName.trim() || `Cenário ${scenarios.length + 1}`); setScName(''); notify('Cenário salvo.', 'ok'); }} data-testid="save-scenario">Salvar</button>
            </div>
            {scenarios.map((s) => (
              <div key={s.id} className="row small" style={{ justifyContent: 'space-between' }} data-testid="scenario-item">
                <span>{s.name}</span>
                <span className="row" style={{ gap: 4 }}>
                  <button className="btn sm" onClick={() => loadScenario(s.id)}>Carregar</button>
                  <button className="btn sm danger" onClick={() => deleteScenario(s.id)} aria-label={`Excluir ${s.name}`}>×</button>
                </span>
              </div>
            ))}
            <button className="btn sm" disabled={!scenarios.length} onClick={compareScenarios} data-testid="compare-scenarios">Comparar cenários</button>
            {Object.keys(thumbs).length > 0 && (
              <div className="compare-grid" data-testid="scenario-grid">
                <figure><img src={thumbs.original} alt="Original" /><figcaption>Original</figcaption></figure>
                {scenarios.filter((s) => thumbs[s.id]).map((s) => (
                  <figure key={s.id}><img src={thumbs[s.id]} alt={s.name} /><figcaption>{s.name}</figcaption></figure>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

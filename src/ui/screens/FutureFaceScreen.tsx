import { useEffect, useMemo, useRef, useState } from 'react';
import { buildAgingScenario, HORIZONS, STRATEGY_LABEL, type Horizon, type Strategy } from '../../core/aging/model';
import { buildDeformation2D } from '../../core/simulation/deformation';
import { isNeutral, type SimParams } from '../../core/simulation/operators';
import { useApp } from '../../app/store';
import { ImageStage, type StageHandle } from '../components/ImageStage';
import { skinParamsOf, useSimSetup } from './SimulatorScreen';
import { NeedFrontal } from './NeedFrontal';
import { faceFocus } from '../render/focus';

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

export function FutureFaceScreen() {
  const fr = useApp((s) => s.captures.frontal);
  const aging = useApp((s) => s.aging);
  const setAging = useApp((s) => s.setAging);
  const simParams = useApp((s) => s.sim.params);
  const [years, setYears] = useState<Horizon>(10);
  const [mode, setMode] = useState<'A' | 'B'>('A');
  const [split, setSplit] = useState(false);
  const setup = useSimSetup(fr);
  const stage = useRef<StageHandle>(null);
  const [out, setOut] = useState<HTMLCanvasElement | null>(null);
  const [panels, setPanels] = useState<{ strategy: Strategy; url: string; notes: string[] }[]>([]);

  const renderScenario = (strategy: Strategy, y: Horizon): { canvas: HTMLCanvasElement; notes: string[] } | null => {
    if (!setup) return null;
    const sc = buildAgingScenario(y, aging, strategy, simParams);
    const params: SimParams = { ...sc.extra, aging: { decades: sc.structural } };
    const user = skinParamsOf(sc.extra);
    const skin = { texture: clamp1(sc.skin.texture + user.texture), spots: clamp1(sc.skin.spots + user.spots), wrinkles: clamp1(sc.skin.wrinkles + user.wrinkles), redness: clamp1(sc.skin.redness + user.redness), tone: clamp1(sc.skin.tone + user.tone) };
    const def = isNeutral(params) ? null : buildDeformation2D(params, setup.geom);
    const c = setup.renderer.render(def, skin);
    const copy = document.createElement('canvas');
    copy.width = c.width;
    copy.height = c.height;
    copy.getContext('2d')!.drawImage(c, 0, 0);
    return { canvas: copy, notes: sc.notes };
  };

  const notes = useMemo(() => buildAgingScenario(years, aging, 'none').notes, [years, aging]);

  useEffect(() => {
    if (!setup) return;
    if (mode === 'A') {
      setOut(renderScenario('none', years)?.canvas ?? null);
    } else {
      const strategies: Strategy[] = ['none', 'conservative', ...(isNeutral(simParams) ? [] : (['alternative'] as Strategy[]))];
      setPanels(
        strategies.map((s) => {
          const r = renderScenario(s, years)!;
          const k = Math.min(1, 520 / Math.max(r.canvas.width, r.canvas.height));
          const t = document.createElement('canvas');
          t.width = Math.round(r.canvas.width * k);
          t.height = Math.round(r.canvas.height * k);
          t.getContext('2d')!.drawImage(r.canvas, 0, 0, t.width, t.height);
          return { strategy: s, url: t.toDataURL('image/jpeg', 0.88), notes: r.notes };
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup, years, aging, mode, simParams]);

  useEffect(() => {
    stage.current?.redraw();
  }, [out, split]);

  if (!fr) return <NeedFrontal what="O Future Face" />;
  if (!setup) return <div className="notice">A captura frontal não tem detecção facial.</div>;
  const W = fr.canvas.width, H = fr.canvas.height;
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Future Face</div>
          <h1 className="display">Como o rosto pode mudar com o tempo</h1>
          <p className="lede">Projeção ilustrativa de tendências comuns do envelhecimento facial aplicada à sua geometria. Não é previsão individual.</p>
        </div>
      </div>
      <div className="notice" style={{ marginBottom: 14 }} data-testid="aging-disclaimer">
        <strong>O envelhecimento é variável.</strong> Genética, saúde, peso, exposição solar, tabagismo e muitos outros fatores influenciam. Esta projeção não constitui previsão médica, e nenhuma estratégia simulada garante resultado futuro ou impede o envelhecimento.
      </div>
      <div className="grid-2">
        <div className="stack col-contents">
          <div className="row">
            <div className="seg" aria-label="Horizonte">
              {HORIZONS.map((h) => (
                <button key={h} aria-pressed={years === h} onClick={() => setYears(h)} data-testid={`horizon-${h}`}>{h === 0 ? 'Atual' : `+${h} anos`}</button>
              ))}
            </div>
            <div className="seg" aria-label="Modalidade">
              <button aria-pressed={mode === 'A'} onClick={() => setMode('A')} data-testid="mode-A">A · Natural</button>
              <button aria-pressed={mode === 'B'} onClick={() => setMode('B')} data-testid="mode-B">B · Estratégias</button>
            </div>
          </div>
          {mode === 'A' ? (
            <>
              <div className="sticky-mobile">
              <ImageStage
                stageRef={stage}
                imgW={split ? W * 2 + 16 : W}
                imgH={H}
                testId="aging-stage"
                pageScroll
                focus={faceFocus(fr.detection?.landmarks, null, split ? W + 16 : 0)}
                draw={(g) => {
                  if (split) {
                    g.drawImage(fr.canvas, 0, 0);
                    if (out) g.drawImage(out, W + 16, 0);
                  } else g.drawImage(out ?? fr.canvas, 0, 0);
                }}
              />
              </div>
              <label className="toggle small">
                <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} /> Comparar com o atual (lado a lado)
              </label>
            </>
          ) : (
            <div className="compare-grid" data-testid="strategy-grid">
              {panels.map((p) => (
                <figure key={p.strategy}>
                  <img src={p.url} alt={STRATEGY_LABEL[p.strategy]} />
                  <figcaption>
                    <strong>{STRATEGY_LABEL[p.strategy]}</strong>
                    <div className="tiny muted">{p.notes[2]}</div>
                  </figcaption>
                </figure>
              ))}
              {isNeutral(simParams) && <p className="tiny muted">Para ver a estratégia alternativa, monte um cenário no Simulador.</p>}
            </div>
          )}
        </div>
        <div className="stack sticky">
          <div className="card stack">
            <h3>Fatores (opcionais)</h3>
            <label className="small">Idade atual
              <input type="number" min={18} max={95} value={aging.age ?? ''} placeholder="não informada" onChange={(e) => setAging({ age: e.target.value ? Number(e.target.value) : null })} data-testid="aging-age" />
            </label>
            <label className="small">Exposição solar habitual
              <select value={aging.sun} onChange={(e) => setAging({ sun: e.target.value as 'baixa' | 'moderada' | 'alta' })}>
                <option value="baixa">Baixa / fotoproteção diária</option>
                <option value="moderada">Moderada</option>
                <option value="alta">Alta</option>
              </select>
            </label>
            <label className="toggle small">
              <input type="checkbox" checked={aging.smoking} onChange={(e) => setAging({ smoking: e.target.checked })} /> Tabagismo
            </label>
            <p className="tiny muted" style={{ margin: 0 }}>Esses dados ficam apenas na memória do navegador e só ajustam a velocidade ilustrativa das mudanças.</p>
          </div>
          <div className="card small">
            <h3>O que é representado</h3>
            <ul className="muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 3 }}>
              <li>Descida e perda de volume da região malar</li>
              <li>Aprofundamento das sombras da olheira e do sulco nasolabial</li>
              <li>Formação de “jowls” e perda de definição mandibular</li>
              <li>Descida da cauda da sobrancelha e das comissuras</li>
              <li>Afinamento do vermelhão labial; queda discreta da ponta nasal</li>
              <li>Textura, linhas, manchas e opacidade da pele</li>
            </ul>
            <div className="tiny muted" style={{ marginTop: 8 }}>{notes.slice(0, 2).join(' ')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

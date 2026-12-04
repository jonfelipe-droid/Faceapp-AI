import { useMemo, useState } from 'react';
import { VIEW_LABEL } from '../../core/capture/pose';
import { VIEW_IDS, type ViewId } from '../../core/types';
import { useApp } from '../../app/store';
import { FaceViewer } from '../components/FaceViewer';
import { LayerPanel } from '../components/LayerPanel';
import { Face3D } from '../components/Face3DLazy';
import { SymmetryPanel } from '../components/SymmetryPanel';
import { SkinPanel } from '../components/SkinPanel';
import { NeedFrontal } from './NeedFrontal';
import { DiagnosisSummary } from '../components/DiagnosisSummary';
import { go } from '../../app/router';

type Tab = 'estrutura' | 'simetria' | 'pele' | '3d';

export function AnalysisScreen() {
  const captures = useApp((s) => s.captures);
  const activeView = useApp((s) => s.activeView);
  const setActiveView = useApp((s) => s.setActiveView);
  const skin = useApp((s) => s.skin);
  const [tab, setTab] = useState<Tab>('estrutura');
  const [showAnalysis, setShowAnalysis] = useState(true);
  const [compare, setCompare] = useState(false);
  const [editHair, setEditHair] = useState(false);
  const available = VIEW_IDS.filter((v) => captures[v]);
  const view: ViewId = captures[activeView] ? activeView : 'frontal';
  const entry = captures[view];
  const fr = captures.frontal;
  const geometry = useMemo(() => fr?.analysis.frontalized ?? null, [fr]);
  if (!fr) return <NeedFrontal what="A análise" />;
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Diagnóstico facial</div>
          <h1 className="display">Seu diagnóstico facial</h1>
          <p className="lede">Indicadores técnicos reais, cada um com sua origem e confiança — sem nota de beleza. Abaixo, as camadas sobre a sua foto: ative uma de cada vez e toque em um ponto para ver nome, coordenadas e incerteza.</p>
        </div>
        <button className="btn primary" onClick={() => go('harmonizacao')} data-testid="see-recommendations">Ver possibilidades</button>
      </div>
      <DiagnosisSummary onTab={setTab} />
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="seg" role="tablist" aria-label="Seções da análise">
          {(['estrutura', 'simetria', 'pele', '3d'] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-pressed={tab === t} aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`tab-${t}`}>
              {t === 'estrutura' ? 'Estrutura' : t === 'simetria' ? 'Simetria' : t === 'pele' ? 'Pele' : '3D'}
            </button>
          ))}
        </div>
      </div>

      {tab === '3d' ? (
        <div className="grid-2">
          {geometry && fr.detection ? <Face3D canvas={fr.canvas} landmarks={fr.detection.landmarks} geometry={geometry} /> : <div className="notice">3D indisponível sem matriz de pose.</div>}
          <div className="card small">
            <h3>Sobre a visualização 3D</h3>
            <p className="muted">A malha de 468 pontos é posicionada em 3D pelo modelo de visão com base em uma única foto. A profundidade é <strong>estimada</strong>: serve para entender volumes e comparar ângulos, não substitui escaneamento 3D.</p>
          </div>
        </div>
      ) : (
        <div className="grid-2">
          <div className="stack">
            <div className="row">
              <div className="seg" aria-label="Vista">
                {VIEW_IDS.map((v) => (
                  <button key={v} aria-pressed={view === v} disabled={!captures[v]} onClick={() => setActiveView(v)} data-testid={`view-${v}`}>
                    {VIEW_LABEL[v].replace(' (~45°)', '')}
                  </button>
                ))}
              </div>
            </div>
            {compare && available.length > 1 ? (
              <div className="compare-grid">
                {available.map((v) => (
                  <figure key={v}>
                    <FaceViewer entry={captures[v]!} showAnalysis={showAnalysis} compact testId={`compare-${v}`} />
                    <figcaption>{VIEW_LABEL[v]}</figcaption>
                  </figure>
                ))}
              </div>
            ) : (
              entry && <FaceViewer entry={entry} showAnalysis={showAnalysis} editHairline={editHair && tab === 'estrutura'} />
            )}
            <div className="row">
              <label className="toggle small">
                <input type="checkbox" checked={showAnalysis} onChange={(e) => setShowAnalysis(e.target.checked)} data-testid="toggle-analysis" /> Mostrar análise (desligue para ver a foto original)
              </label>
              <label className="toggle small">
                <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} disabled={available.length < 2} /> Comparar ângulos
              </label>
              {view === 'frontal' && tab === 'estrutura' && (
                <label className="toggle small">
                  <input type="checkbox" checked={editHair} onChange={(e) => setEditHair(e.target.checked)} data-testid="edit-hairline" /> Ajustar linha do cabelo (arraste na foto)
                </label>
              )}
            </div>
            {view === 'frontal' && fr.analysis.trichion && (
              <p className="tiny muted" style={{ margin: 0 }}>
                Linha do cabelo: {fr.analysis.trichion.provenance === 'manual' ? 'marcada manualmente' : `estimada por imagem (confiança ${(fr.analysis.trichion.confidence * 100).toFixed(0)}%)`}. A malha facial não alcança essa região.
              </p>
            )}
            {view === 'frontal' && !fr.analysis.trichion && <p className="tiny muted" style={{ margin: 0 }}>Linha do cabelo não identificada — ative “Ajustar linha do cabelo” e arraste na foto para marcá-la.</p>}
          </div>
          <div className="stack sticky">
            {tab === 'estrutura' && <LayerPanel />}
            {tab === 'simetria' && (fr.analysis.symmetry ? <SymmetryPanel report={fr.analysis.symmetry} /> : <div className="notice">Simetria indisponível: a foto frontal foi reprovada no controle de qualidade.</div>)}
            {tab === 'pele' && <SkinPanel report={skin} />}
          </div>
        </div>
      )}
    </div>
  );
}

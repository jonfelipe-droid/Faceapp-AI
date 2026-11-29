import { LAYER_META, useApp, type LayerId } from '../../app/store';

const GROUPS: { title: string; ids: LayerId[] }[] = [
  { title: 'Estrutura', ids: ['axis', 'thirds', 'horizontals', 'points', 'distances'] },
  { title: 'Contorno e regiões', ids: ['jaw', 'nose', 'malar', 'regions', 'mesh'] },
  { title: 'Outros', ids: ['symmetry', 'hairline', 'skinMap'] },
];

export function LayerPanel() {
  const layers = useApp((s) => s.layers);
  const setLayer = useApp((s) => s.setLayer);
  return (
    <div className="card" data-testid="layer-panel">
      <div className="card-title">
        <h3>Camadas de análise</h3>
        <button className="btn sm ghost" onClick={() => (Object.keys(layers) as LayerId[]).forEach((id) => setLayer(id, { on: false }))}>
          Limpar
        </button>
      </div>
      {GROUPS.map((g) => (
        <div key={g.title} style={{ marginBottom: 8 }}>
          <div className="eyebrow" style={{ margin: '6px 6px 2px', color: 'var(--muted)' }}>{g.title}</div>
          <div className="layer-list">
            {g.ids.map((id) => (
              <div className="layer" key={id}>
                <span className="swatch" style={{ background: LAYER_META[id].color }} />
                <label className="toggle small" style={{ justifyContent: 'space-between' }} title={LAYER_META[id].legend}>
                  <span>{LAYER_META[id].label}</span>
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={layers[id].on} onChange={(e) => setLayer(id, { on: e.target.checked })} aria-label={`Camada ${LAYER_META[id].label}`} data-testid={`layer-${id}`} />
                </label>
                {layers[id].on && (
                  <div className="op">
                    <input type="range" min={0.1} max={1} step={0.05} value={layers[id].opacity} onChange={(e) => setLayer(id, { opacity: Number(e.target.value) })} aria-label={`Transparência de ${LAYER_META[id].label}`} />
                    <div className="tiny muted">{LAYER_META[id].legend}</div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

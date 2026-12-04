/**
 * Painel do MODO DE DIAGNÓSTICO (?diag=1) — ferramenta de desenvolvimento. Tudo local: nenhum dado sai
 * do dispositivo e a exportação JSON NÃO contém fotografias nem coordenadas absolutas do rosto.
 */
import { useEffect, useMemo, useState } from 'react';
import { diagnoseDeformation, diagnosticsToJson, pixelDiff, type PixelDiff } from '../../core/simulation/diagnostics';
import { renderReference } from '../../core/simulation/cpuWarp';
import type { ImageDataLike } from '../../core/geometry/raster';
import type { Deformation2D, ViewGeom } from '../../core/simulation/deformation';
import type { SimParams } from '../../core/simulation/operators';
import type { LandmarkArray } from '../../core/types';
import { DIAG_LAYERS, type DiagLayerId, type DiagLayers } from '../render/diagOverlay';

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const f = (v: number | null | undefined, d = 3) => (v === null || v === undefined ? '—' : v.toFixed(d).replace('.', ','));

interface Props {
  layers: DiagLayers;
  onLayer(id: DiagLayerId, on: boolean): void;
  def: Deformation2D | null;
  geom: ViewGeom;
  params: SimParams;
  view: string;
  renderMs: number;
  /** imagem original e imagem renderizada (RGBA, mesmo tamanho) — para a diferença de pixels */
  original: () => ImageDataLike;
  rendered: () => ImageDataLike | null;
  landmarks: LandmarkArray;
}

export function DiagPanel({ layers, onLayer, def, geom, params, view, renderMs, original, rendered, landmarks }: Props) {
  const [diff, setDiff] = useState<PixelDiff | null>(null);
  const [parity, setParity] = useState<{ ms: number; diff: PixelDiff } | null>(null);
  const diag = useMemo(() => (def ? diagnoseDeformation(def, geom) : null), [def, geom]);
  // medições de pixels valem para a deformação em que foram feitas: ao mudar, são descartadas (nada obsoleto na tela)
  useEffect(() => {
    setDiff(null);
    setParity(null);
  }, [def]);

  const measureDiff = () => {
    const b = rendered();
    if (!b) return;
    const a = original();
    setDiff(pixelDiff(a.data, b.data, a.width, a.height, 6));
  };
  const checkParity = () => {
    const b = rendered();
    if (!def || !b) return;
    const a = original();
    const t0 = performance.now();
    const ref = renderReference({ width: a.width, height: a.height, data: a.data }, def, landmarks, geom.ipd3d);
    setParity({ ms: performance.now() - t0, diff: pixelDiff(ref.image.data, b.data, a.width, a.height, 12) });
  };
  const exportJson = () => {
    if (!diag) return;
    const json = diagnosticsToJson(diag, { view, params, renderMs, pixelDiff: diff, webglVsCpu: parity ? { changedFraction: parity.diff.changedFraction, maxDelta: parity.diff.maxDelta } : null });
    download('aesthetic-diagnostico.json', json, 'application/json');
  };

  return (
    <div className="card stack" data-testid="diag-panel" style={{ gap: 10 }}>
      <div className="card-title">
        <h3>Modo diagnóstico</h3>
        <span className="chip tiny">desenvolvimento</span>
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Dados locais: nada é enviado e a exportação não contém fotografias nem coordenadas absolutas. DIP é a distância interpupilar do próprio rosto — escala relativa, não milímetros.
      </p>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
        {DIAG_LAYERS.map((l) => (
          <label key={l.id} className="row tiny" style={{ gap: 4 }}>
            <input type="checkbox" checked={layers[l.id]} onChange={(e) => onLayer(l.id, e.target.checked)} data-testid={`diag-layer-${l.id}`} />
            {l.label}
          </label>
        ))}
      </div>
      <dl className="kv small">
        <dt>Tempo de render</dt><dd data-testid="diag-render-ms">{f(renderMs, 1)} ms</dd>
        <dt>Pixels alterados</dt><dd data-testid="diag-pixels">{diff ? `${f(diff.changedFraction * 100, 2)}% (máx. Δ ${diff.maxDelta})` : '—'}</dd>
        <dt>WebGL × CPU</dt><dd data-testid="diag-parity">{parity ? `${f(parity.diff.changedFraction * 100, 3)}% de pixels divergem (Δ máx. ${parity.diff.maxDelta}); CPU ${f(parity.ms, 0)} ms` : '—'}</dd>
      </dl>
      {diag ? (
        <>
          <dl className="kv small" data-testid="diag-summary">
            <dt>Fator de segurança</dt><dd data-testid="diag-safety">{f(diag.safetyScale, 2)}</dd>
            <dt>Jacobiano mínimo</dt><dd data-testid="diag-jacobian">{f(diag.minJacobian, 2)}</dd>
            <dt>Controles ativos · âncoras</dt><dd>{diag.totalControls} · {diag.totalAnchors}</dd>
            <dt>Deslocamento máx. dos landmarks</dt><dd>{f(diag.landmarks.maxPx, 1)} px = {f(diag.landmarks.maxDip, 3)} DIP</dd>
          </dl>
          <div className="scroll-x">
            <table className="data num tiny" data-testid="diag-table">
              <thead><tr><th>Operador</th><th>Ctrl</th><th>Âncoras</th><th>Raio (DIP)</th><th>Solic. máx. (px · DIP)</th><th>Campo máx. (px · DIP)</th><th>Fidelidade mín.</th></tr></thead>
              <tbody>
                {diag.operators.map((o) => (
                  <tr key={o.id}>
                    <td>{o.id}</td><td>{o.activeControls}</td><td>{o.anchors}</td><td>{f(o.radiusDip, 2)}</td>
                    <td>{f(o.maxRequestedPx, 1)} · {f(o.maxRequestedDip)}</td><td>{f(o.fieldMaxPx, 1)} · {f(o.fieldMaxDip)}</td><td>{f(o.minFidelity, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {diag.warnings.length > 0 && <ul className="tiny muted" style={{ margin: 0, paddingLeft: 18 }} data-testid="diag-warnings">{diag.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        </>
      ) : (
        <p className="small muted">Nenhuma deformação ativa (estado original).</p>
      )}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn sm" onClick={measureDiff} data-testid="diag-measure">Medir diferença de pixels</button>
        <button className="btn sm" onClick={checkParity} disabled={!def} data-testid="diag-parity-run">Comparar WebGL × CPU</button>
        <button className="btn sm" onClick={exportJson} disabled={!diag} data-testid="diag-export">Exportar JSON</button>
      </div>
    </div>
  );
}

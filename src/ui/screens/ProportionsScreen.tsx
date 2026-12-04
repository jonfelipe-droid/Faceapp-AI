import { dec } from '../../core/format';
import { useState } from 'react';
import type { Measurement, MeasurementGroup } from '../../core/analysis/measurements';
import { VIEW_LABEL } from '../../core/capture/pose';
import { referenceFor, referenceStatus } from '../../core/harmony/references';
import { PROVENANCE_LABEL, VIEW_IDS, type ViewId } from '../../core/types';
import { useApp } from '../../app/store';
import { FaceViewer } from '../components/FaceViewer';
import { NeedFrontal } from './NeedFrontal';

const GROUP_LABEL: Record<MeasurementGroup, string> = {
  vertical: 'Proporções verticais',
  horizontal: 'Proporções horizontais',
  ratio: 'Relações entre estruturas',
  angle: 'Ângulos',
  contour: 'Estrutura e contorno',
  profile: 'Perfil',
  surface: 'Indicadores de superfície (dependem da luz)',
};
const ORDER: MeasurementGroup[] = ['vertical', 'horizontal', 'ratio', 'angle', 'contour', 'profile', 'surface'];

export function fmtValue(m: Pick<Measurement, 'unit'>, v: number): string {
  switch (m.unit) {
    case 'ratio':
      return dec(v, 2);
    case 'deg':
      return `${dec(v, 1)}°`;
    case 'pctFace':
      return `${dec(v, 1)}%`;
    case 'pctIpd':
      return `${v.toFixed(0)}% DIP`;
    case 'index':
      return v.toFixed(0);
  }
}

const PROV_CLASS: Record<string, string> = { observed: 'ok', estimated: 'warn', manual: 'accent', unavailable: '' };

function RangeBar({ m }: { m: Measurement }) {
  const ref = referenceFor(m.id);
  if (!ref || m.value === null) return null;
  const span = ref.max - ref.min || 1;
  const lo = Math.min(ref.min - span * 0.8, m.value - (m.uncertainty ?? 0));
  const hi = Math.max(ref.max + span * 0.8, m.value + (m.uncertainty ?? 0));
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  return (
    <div>
      <div className="rangebar" aria-hidden>
        <div className="track" />
        <div className="band" style={{ left: x(ref.min), width: `calc(${x(ref.max)} - ${x(ref.min)})` }} />
        {m.uncertainty !== null && <div className="unc" style={{ left: x(m.value - m.uncertainty), width: `calc(${x(m.value + m.uncertainty)} - ${x(m.value - m.uncertainty)})` }} />}
        <div className="mark" style={{ left: x(m.value) }} />
      </div>
      <div className="tiny muted">
        Faixa de referência {fmtValue(m, ref.min)}–{fmtValue(m, ref.max)} ({referenceStatus(m.value, ref)}) · {ref.target ? 'participa do equilíbrio' : 'descritiva'}
      </div>
    </div>
  );
}

function MeasurementItem({ m, selected, onSelect }: { m: Measurement; selected: boolean; onSelect: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = referenceFor(m.id);
  return (
    <div className="mitem" data-selected={selected} data-testid={`m-${m.id}`}>
      <button className="mitem-select" aria-pressed={selected} onClick={onSelect} aria-label={`${m.label}: ${selected ? 'ocultar' : 'mostrar'} na foto`}>
      <div className="head">
        <span className="small" style={{ fontWeight: 600 }}>{m.label}</span>
        <span className="val">{m.value === null ? '—' : fmtValue(m, m.value)}</span>
      </div>
      <div className="row tiny" style={{ marginTop: 4, gap: 6 }}>
        <span className={`chip ${PROV_CLASS[m.provenance]}`} data-testid={`prov-${m.id}`}>{PROVENANCE_LABEL[m.provenance]}</span>
        {m.derived3d && <span className="chip">Profundidade inferida</span>}
        {m.value !== null && m.uncertainty !== null && <span className="muted num">± {m.unit === 'deg' ? `${dec(m.uncertainty, 1)}°` : dec(m.uncertainty, m.unit === 'ratio' ? 2 : 1)}</span>}
        {m.mm && <span className="muted num">≈ {m.mm.value.toFixed(0)} ± {m.mm.uncertainty.toFixed(0)} mm (escala pela íris)</span>}
        {m.value !== null && (
          <span className="row" style={{ gap: 6 }}>
            <span className="muted">confiança</span>
            <span className="meter" style={{ width: 70 }}><i style={{ width: `${Math.round(m.confidence * 100)}%` }} /></span>
          </span>
        )}
      </div>
      {m.value === null && m.reason && <div className="tiny" style={{ color: 'var(--warn)', marginTop: 6 }}>{m.reason}</div>}
      {m.value !== null && <RangeBar m={m} />}
      </button>
      <button className="linkish tiny" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Ocultar explicação' : 'O que é esta medida?'}
      </button>
      {open && (
        <div className="tiny" style={{ color: 'var(--text-2)', marginTop: 6, display: 'grid', gap: 4 }}>
          <div>{m.description}</div>
          {ref && <div className="muted">Referência: {ref.source}. {ref.note}</div>}
        </div>
      )}
    </div>
  );
}

export function ProportionsScreen() {
  const captures = useApp((s) => s.captures);
  const selected = useApp((s) => s.selectedMeasurement);
  const select = useApp((s) => s.selectMeasurement);
  const [view, setView] = useState<ViewId>('frontal');
  const [showUnavailable, setShowUnavailable] = useState(true);
  const entry = captures[view] ?? captures.frontal;
  if (!captures.frontal || !entry) return <NeedFrontal what="A análise de proporções" />;
  const ms = entry.analysis.measurements.filter((m) => showUnavailable || m.value !== null);
  const counts = {
    observed: entry.analysis.measurements.filter((m) => m.provenance === 'observed').length,
    estimated: entry.analysis.measurements.filter((m) => m.provenance === 'estimated').length,
    manual: entry.analysis.measurements.filter((m) => m.provenance === 'manual').length,
    unavailable: entry.analysis.measurements.filter((m) => m.provenance === 'unavailable').length,
  };
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Proporções</div>
          <h1 className="display">Medidas e relações</h1>
          <p className="lede">Cada medida informa de onde vem: observada na foto, estimada, marcada por você ou indisponível — nada é inventado. Toque em uma medida para vê-la na foto.</p>
        </div>
      </div>
      <div className="grid-2">
        <div className="stack sticky">
          <div className="seg">
            {VIEW_IDS.map((v) => (
              <button key={v} aria-pressed={entry.view === v} disabled={!captures[v]} onClick={() => setView(v)}>
                {VIEW_LABEL[v].replace(' (~45°)', '')}
              </button>
            ))}
          </div>
          <FaceViewer entry={entry} showAnalysis testId="proportions-viewer" />
          <div className="row tiny">
            <span className="chip ok">{counts.observed} observadas</span>
            <span className="chip warn">{counts.estimated} estimadas</span>
            <span className="chip accent">{counts.manual} manuais</span>
            <span className="chip">{counts.unavailable} indisponíveis</span>
          </div>
          <p className="tiny muted" style={{ margin: 0 }}>
            DIP = distância interpupilar. Valores em mm usam o diâmetro médio da íris (≈11,7 mm) como escala e são sempre estimativas (±5% ou mais). A precisão da detecção é limitada pela resolução do rosto na foto.
          </p>
        </div>
        <div className="stack">
          <label className="toggle small">
            <input type="checkbox" checked={showUnavailable} onChange={(e) => setShowUnavailable(e.target.checked)} /> Mostrar medidas indisponíveis (com o motivo)
          </label>
          {ORDER.map((g) => {
            const list = ms.filter((m) => m.group === g);
            if (!list.length) return null;
            return (
              <section key={g} className="stack" style={{ gap: 8 }}>
                <h3 className="eyebrow" style={{ margin: '8px 0 0' }}>{GROUP_LABEL[g]}</h3>
                <div className="mlist">
                  {list.map((m) => (
                    <MeasurementItem key={m.id} m={m} selected={selected === m.id} onSelect={() => select(selected === m.id ? null : m.id)} />
                  ))}
                </div>
              </section>
            );
          })}
          {entry.view === 'frontal' && !captures.profileLeft && !captures.profileRight && (
            <div className="notice small">As medidas de perfil acima (“estimado da foto frontal”) usam profundidade inferida. Capture um perfil para medidas observadas.</div>
          )}
        </div>
      </div>
    </div>
  );
}

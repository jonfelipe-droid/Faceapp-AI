import type { SkinReport } from '../../core/skin/analysis';
import { useApp } from '../../app/store';

const LEVEL: Record<string, { label: string; cls: string }> = {
  baixo: { label: 'Baixo', cls: 'ok' },
  moderado: { label: 'Moderado', cls: 'warn' },
  evidente: { label: 'Evidente', cls: 'warn' },
  indisponivel: { label: 'Indisponível', cls: '' },
};

export function SkinPanel({ report }: { report: SkinReport | null }) {
  const setLayer = useApp((s) => s.setLayer);
  if (!report) return <div className="notice">Análise de pele indisponível sem uma captura frontal válida.</div>;
  return (
    <div className="card stack" data-testid="skin-panel">
      <div className="card-title">
        <h3>Skin Intelligence</h3>
        <button className="btn sm" onClick={() => setLayer('skinMap', { on: true })}>Mapa na foto</button>
      </div>
      <div className="notice">{report.disclaimers[0]} {report.disclaimers[1]}</div>
      <div className="stack" style={{ gap: 10 }}>
        {report.findings.map((f) => (
          <div key={f.id} className="mitem" style={{ cursor: 'default' }} data-testid={`skin-${f.id}`}>
            <div className="head">
              <strong className="small">{f.label}</strong>
              <span className={`chip ${LEVEL[f.level].cls}`}>{LEVEL[f.level].label}</span>
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>{f.reason ?? f.explanation}</div>
            {f.level !== 'indisponivel' && (
              <div className="row tiny" style={{ marginTop: 6 }}>
                <span className="muted">Confiança</span>
                <div className="meter" style={{ flex: 1, maxWidth: 140 }}><i style={{ width: `${Math.round(f.confidence * 100)}%` }} /></div>
                {f.zones.length > 0 && <span className="muted">· {f.zones.join(', ')}</span>}
              </div>
            )}
          </div>
        ))}
      </div>
      <hr className="divider" />
      <h3>Possibilidades de avaliação profissional</h3>
      <div className="stack" style={{ gap: 8 }}>
        {report.suggestions.map((s) => (
          <div key={s.title} className="alt small">
            <strong>{s.title}.</strong> <span className="muted">{s.detail}</span>
          </div>
        ))}
      </div>
      <div className="notice bad small">{report.disclaimers[2]}</div>
    </div>
  );
}

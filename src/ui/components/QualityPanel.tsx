import { dec } from '../../core/format';
import type { CaptureEntry } from '../../app/pipeline';
import { VIEW_LABEL } from '../../core/capture/pose';

export function QualityPanel({ entry, onAnnotate }: { entry: CaptureEntry; onAnnotate?: () => void }) {
  const a = entry.analysis;
  const q = a.quality;
  const unc = entry.detection?.uncertainty;
  const meanUnc = unc ? Array.from(unc.slice(0, 468)).reduce((s, v) => s + v, 0) / 468 : null;
  return (
    <div className="card" data-testid="quality-panel">
      <div className="card-title">
        <h3>{VIEW_LABEL[entry.view]} — controle de qualidade</h3>
        <span className={`chip ${!entry.detection ? 'accent' : q.measurable ? (q.overall === 'ok' ? 'ok' : 'warn') : 'bad'}`}>
          {!entry.detection ? 'Marcação manual' : q.measurable ? 'Mensurável' : 'Repita a captura'}
        </span>
      </div>
      {!entry.detection ? (
        <p className="small muted">
          O detector automático não reconheceu este perfil. As medidas usam somente os pontos que você marcar (proveniência “manual”); medidas sem os pontos necessários aparecem como indisponíveis.
        </p>
      ) : (
        <>
          <div className="stack" style={{ gap: 6 }}>
            {q.checks.map((c) => (
              <div key={c.id} className="row small" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }} data-testid={`check-${c.id}`}>
                <span className={`chip ${c.status === 'ok' ? 'ok' : c.status === 'warn' ? 'warn' : 'bad'}`} style={{ flex: 'none', minWidth: 92, justifyContent: 'center' }}>
                  {c.status === 'ok' ? 'OK' : c.status === 'warn' ? 'Alerta' : 'Reprovado'}
                </span>
                <span>
                  <strong>{c.label}.</strong> <span style={{ color: 'var(--text-2)' }}>{c.detail}</span>
                </span>
              </div>
            ))}
          </div>
          <hr className="divider" />
          <div className="small muted num">
            Pose: giro {dec(a.pose.yaw, 1)}°, inclinação {dec(a.pose.pitch, 1)}°, rotação {dec(a.pose.roll, 1)}° · {entry.detection.passes} passagens de inferência
            {meanUnc !== null && ` · incerteza média dos pontos ±${dec(meanUnc, 1)} px`}
          </div>
        </>
      )}
      {onAnnotate && (
        <button className="btn sm" style={{ marginTop: 12 }} onClick={onAnnotate} data-testid="annotate-profile">
          Marcar/ajustar pontos do perfil
        </button>
      )}
    </div>
  );
}

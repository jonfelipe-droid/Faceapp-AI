import { dec } from '../../core/format';
import { useMemo, useState } from 'react';
import { VIEW_LABEL } from '../../core/capture/pose';
import { CATEGORY_TITLE } from '../../core/harmony/catalog';
import { REPORT_DISCLAIMERS, reportData, reportHtml, type ReportInput } from '../../core/report/buildReport';
import { PROVENANCE_LABEL, type ViewId } from '../../core/types';
import { useApp } from '../../app/store';
import { fmtValue } from './ProportionsScreen';
import { NeedFrontal } from './NeedFrontal';
import { PdfDialog, type PdfMode } from '../components/PdfDialog';

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReportScreen() {
  const captures = useApp((s) => s.captures);
  const harmony = useApp((s) => s.harmony);
  const skin = useApp((s) => s.skin);
  const [photos, setPhotos] = useState(false);
  const [pdf, setPdf] = useState<PdfMode | null>(null);
  const input = useMemo<ReportInput | null>(() => {
    if (!captures.frontal) return null;
    return {
      generatedAt: new Date(),
      views: Object.fromEntries(Object.entries(captures).map(([v, c]) => [v, c!.analysis])) as ReportInput['views'],
      harmony,
      skin,
    };
  }, [captures, harmony, skin]);
  if (!input) return <NeedFrontal what="O relatório" />;
  const fr = input.views.frontal!;
  const stamp = new Date().toISOString().slice(0, 10);
  const exportHtml = () => {
    const ph = photos
      ? Object.fromEntries(Object.entries(captures).map(([v, c]) => {
          const k = Math.min(1, 640 / Math.max(c!.canvas.width, c!.canvas.height));
          const t = document.createElement('canvas');
          t.width = Math.round(c!.canvas.width * k);
          t.height = Math.round(c!.canvas.height * k);
          t.getContext('2d')!.drawImage(c!.canvas, 0, 0, t.width, t.height);
          return [v, t.toDataURL('image/jpeg', 0.85)];
        })) as Partial<Record<ViewId, string>>
      : undefined;
    download(`aesthetic-relatorio-${stamp}.html`, reportHtml({ ...input, photos: ph }), 'text/html;charset=utf-8');
  };
  const key = fr.measurements.filter((m) => m.value !== null && !m.derived3d).slice(0, 12);
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Relatório</div>
          <h1 className="display">Seu relatório individual</h1>
          <p className="lede">Resumo da análise, das possibilidades e das limitações, em PDF. Você decide se inclui fotos e com quem compartilhar — nada é enviado automaticamente.</p>
        </div>
        <div className="row no-print report-main-actions">
          <button className="btn primary" onClick={() => setPdf('download')} data-testid="export-pdf">Baixar PDF</button>
          <button className="btn" onClick={() => setPdf('share')} data-testid="share-report">Compartilhar</button>
        </div>
      </div>
      <details className="card report-more no-print" data-testid="report-more">
        <summary className="small"><strong>Outros formatos</strong> <span className="muted">— impressão, página HTML e dados estruturados (JSON)</span></summary>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn" onClick={() => window.print()} data-testid="print">Imprimir</button>
          <button className="btn" onClick={exportHtml} data-testid="export-html">Exportar HTML</button>
          <button className="btn" onClick={() => download(`aesthetic-dados-${stamp}.json`, JSON.stringify(reportData(input), null, 2), 'application/json')} data-testid="export-json">Exportar JSON</button>
        </div>
        <label className="toggle small" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} data-testid="report-photos" /> Incluir fotos no HTML exportado (dados sensíveis — compartilhe com cuidado)
        </label>
        <p className="tiny muted" style={{ margin: '8px 0 0' }}>O JSON nunca inclui fotos. O PDF pergunta a cada envio.</p>
      </details>
      {pdf && <PdfDialog mode={pdf} input={input} onClose={() => setPdf(null)} />}
      <div className="stack" data-testid="report">
        <div className="card notice">{REPORT_DISCLAIMERS.map((d) => <p key={d} style={{ margin: '2px 0' }}>{d}</p>)}</div>
        <div className="card">
          <h2 className="display" style={{ fontSize: 24 }}>Capturas</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {(Object.entries(input.views) as [ViewId, NonNullable<ReportInput['views'][ViewId]>][]).map(([v, a]) => (
              <li key={v}>{VIEW_LABEL[v]} — {a.quality.measurable ? 'mensurável' : 'reprovada'}{a.quality.overall === 'warn' ? ' (com alertas)' : ''}</li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h2 className="display" style={{ fontSize: 24 }}>Principais medidas</h2>
          <div className="scroll-x">
            <table className="data num">
              <thead><tr><th>Medida</th><th>Valor</th><th>Origem</th><th>Confiança</th></tr></thead>
              <tbody>{key.map((m) => <tr key={m.id}><td>{m.label}</td><td>{fmtValue(m, m.value!)}</td><td>{PROVENANCE_LABEL[m.provenance]}</td><td>{Math.round(m.confidence * 100)}%</td></tr>)}</tbody>
            </table>
          </div>
        </div>
        {fr.symmetry && (
          <div className="card">
            <h2 className="display" style={{ fontSize: 24 }}>Simetria</h2>
            <p className="small muted">{fr.symmetry.notes.join(' ')}</p>
            <p className="small">Geral: {dec(fr.symmetry.overall.corrected ?? fr.symmetry.overall.raw, 1)}% da DIP (sem pose) — {fr.symmetry.overall.verdict}.</p>
          </div>
        )}
        <div className="card">
          <h2 className="display" style={{ fontSize: 24 }}>Harmonização</h2>
          {harmony?.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
          {(['minimamenteInvasivo', 'naoInvasivo', 'cirurgico'] as const).map((c) => {
            const list = harmony?.opportunities.filter((o) => o.primaryCategory === c) ?? [];
            return (
              <div key={c}>
                <h3 style={{ marginTop: 12 }}>{CATEGORY_TITLE[c]}</h3>
                {list.length ? list.map((o) => <p key={o.id} className="small"><strong>{o.title}</strong> — {o.why} <span className="muted">({o.professional})</span></p>) : <p className="small muted">Nenhuma.</p>}
              </div>
            );
          })}
          <h3 style={{ marginTop: 12 }}>{CATEGORY_TITLE.semIntervencao}</h3>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{harmony?.preserve.slice(0, 12).map((p) => <li key={p.measurementId}>{p.label} — <span className="muted">{p.detail}</span></li>)}</ul>
        </div>
        {skin && (
          <div className="card">
            <h2 className="display" style={{ fontSize: 24 }}>Pele</h2>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{skin.findings.map((f) => <li key={f.id}>{f.label}: {f.level === 'indisponivel' ? 'indisponível' : f.level}</li>)}</ul>
            <h3 style={{ marginTop: 12 }}>{CATEGORY_TITLE.dermatologico}</h3>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{skin.suggestions.map((s) => <li key={s.title}><strong>{s.title}</strong> — <span className="muted">{s.detail}</span></li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Baixar / compartilhar o relatório em PDF. A cada envio a pessoa escolhe se as fotografias entram
 * (padrão: sem fotos). O arquivo é gerado no aparelho; para compartilhar, o próprio sistema mostra os
 * apps disponíveis (WhatsApp, e-mail…) — o Aesthetic não envia nada e não cria links.
 *
 * O envio acontece num segundo toque ("Enviar…"), com o arquivo já pronto: a folha de compartilhamento
 * exige um gesto recente da pessoa, e gerar o PDF leva alguns instantes.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { ReportInput } from '../../core/report/buildReport';
import { useApp } from '../../app/store';
import { BRAND_MARK_SVG } from './brandMarkSvg';
import { buildReportPdf, canShareFile, downloadBlob, newAnalysisId, pdfFileName } from '../report/pdfExport';
import { analysisMapDataUrl, photoDataUrls } from '../render/pdfAssets';

export type PdfMode = 'download' | 'share';
type Phase = 'choose' | 'working' | 'ready' | 'sent' | 'error';

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function PdfDialog({ mode, input, onClose }: { mode: PdfMode; input: ReportInput; onClose: () => void }) {
  const captures = useApp((s) => s.captures);
  const [withPhotos, setWithPhotos] = useState(false);
  const [phase, setPhase] = useState<Phase>('choose');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const titleId = useId();
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const generate = async () => {
    setPhase('working');
    setError('');
    try {
      const now = new Date();
      const assets = withPhotos ? { photos: photoDataUrls(captures), analysisMap: analysisMapDataUrl(captures.frontal), logoSvg: BRAND_MARK_SVG } : { logoSvg: BRAND_MARK_SVG };
      const blob = await buildReportPdf({ ...input, generatedAt: now }, assets, { analysisId: newAnalysisId(now), includePhotos: withPhotos });
      const f = new File([blob], pdfFileName(now), { type: 'application/pdf' });
      setFile(f);
      if (mode === 'download') downloadBlob(f, f.name);
      setPhase('ready');
    } catch (e) {
      setError((e as Error).message || 'Falha ao gerar o PDF.');
      setPhase('error');
    }
  };

  const send = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: 'Relatório Aesthetic', text: 'Relatório individual de análise facial (informativo, não é avaliação médica).' });
      setPhase('sent');
    } catch (e) {
      // a pessoa fechou a folha de compartilhamento: nada a fazer
      if ((e as Error).name !== 'AbortError') {
        setError((e as Error).message || 'O aparelho não concluiu o compartilhamento.');
        setPhase('error');
      }
    }
  };

  const shareable = !!file && mode === 'share' && canShareFile(file);
  const title = mode === 'share' ? 'Compartilhar relatório' : 'Baixar relatório em PDF';

  return (
    <div className="pdf-backdrop no-print" onClick={(e) => e.target === e.currentTarget && phase !== 'working' && onClose()}>
      <div className="pdf-dialog card" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="pdf-dialog" data-mode={mode} data-phase={phase}>
        <div className="eyebrow">Relatório · PDF</div>
        <h2 id={titleId} className="display">{title}</h2>

        {(phase === 'choose' || phase === 'working') && (
          <>
            <fieldset className="pdf-choice" disabled={phase === 'working'}>
              <legend className="small">Fotografias neste arquivo</legend>
              <label className={`pdf-opt ${!withPhotos ? 'on' : ''}`}>
                <input ref={firstRef} type="radio" name="pdf-photos" checked={!withPhotos} onChange={() => setWithPhotos(false)} data-testid="pdf-photos-no" />
                <span>
                  <strong>Sem fotografias</strong>
                  <span className="small muted">Medidas, simetria, pele e possibilidades, em texto e tabelas.</span>
                </span>
              </label>
              <label className={`pdf-opt ${withPhotos ? 'on' : ''}`}>
                <input type="radio" name="pdf-photos" checked={withPhotos} onChange={() => setWithPhotos(true)} data-testid="pdf-photos-yes" />
                <span>
                  <strong>Com fotografias</strong>
                  <span className="small muted">Inclui suas fotos e a foto frontal com o eixo e os terços. Fotos do rosto são dados pessoais sensíveis (LGPD, art. 11).</span>
                </span>
              </label>
            </fieldset>
            <p className="small muted pdf-note">
              {mode === 'share'
                ? 'O arquivo é gerado no seu aparelho. Em seguida, o próprio sistema mostra os apps disponíveis (WhatsApp, e-mail…). Depois de enviado, o arquivo segue as regras do app escolhido e de quem o recebe.'
                : 'O arquivo é gerado no seu aparelho e salvo onde o navegador guarda os downloads. Nada é enviado.'}
            </p>
            <div className="row pdf-actions">
              <button className="btn ghost" onClick={onClose} disabled={phase === 'working'} data-testid="pdf-cancel">Cancelar</button>
              <span className="spacer" />
              <button className="btn primary" onClick={generate} disabled={phase === 'working'} data-testid="pdf-generate" aria-busy={phase === 'working'}>
                {phase === 'working' ? 'Gerando o PDF…' : mode === 'share' ? 'Preparar arquivo' : 'Gerar e baixar'}
              </button>
            </div>
            {phase === 'working' && <div className="pdf-progress" role="status" aria-live="polite"><i /> <span className="small muted">Montando páginas, tabelas{withPhotos ? ' e imagens' : ''} no seu aparelho…</span></div>}
          </>
        )}

        {phase === 'ready' && file && (
          <>
            <div className="pdf-file" data-testid="pdf-ready">
              <span className="pdf-icon" aria-hidden="true">PDF</span>
              <span>
                <strong>{file.name}</strong>
                <span className="small muted" data-testid="pdf-size">{kb(file.size)} · {withPhotos ? 'com fotografias' : 'sem fotografias'}</span>
              </span>
            </div>
            {mode === 'download' && <p className="small">Download iniciado. Se não aparecer, toque em “Baixar de novo”.</p>}
            {mode === 'share' && !shareable && (
              <p className="notice small" data-testid="pdf-share-unsupported">Este navegador não permite enviar arquivos direto para outros apps. Baixe o PDF e envie pelo app que preferir.</p>
            )}
            <div className="row pdf-actions">
              <button className="btn ghost" onClick={onClose} data-testid="pdf-close">Fechar</button>
              <span className="spacer" />
              {shareable ? (
                <button className="btn primary" onClick={send} data-testid="pdf-send">Enviar…</button>
              ) : (
                <button className={`btn ${mode === 'share' ? 'primary' : ''}`} onClick={() => downloadBlob(file, file.name)} data-testid="pdf-download">{mode === 'share' ? 'Baixar PDF' : 'Baixar de novo'}</button>
              )}
            </div>
          </>
        )}

        {phase === 'sent' && (
          <>
            <p className="small" data-testid="pdf-sent">Arquivo entregue ao app escolhido. A partir daqui, ele segue as regras desse app e de quem o recebe.</p>
            <div className="row pdf-actions"><span className="spacer" /><button className="btn primary" onClick={onClose} data-testid="pdf-close">Concluir</button></div>
          </>
        )}

        {phase === 'error' && (
          <>
            <p className="notice bad small" data-testid="pdf-error">{error}</p>
            <div className="row pdf-actions">
              <button className="btn ghost" onClick={onClose} data-testid="pdf-close">Fechar</button>
              <span className="spacer" />
              <button className="btn primary" onClick={() => setPhase(file ? 'ready' : 'choose')}>Tentar de novo</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

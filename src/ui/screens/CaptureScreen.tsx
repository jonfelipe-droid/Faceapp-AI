import { useEffect, useMemo, useRef, useState } from 'react';
import { checkConsistency } from '../../core/capture/consistency';
import { VIEW_INSTRUCTION, VIEW_LABEL } from '../../core/capture/pose';
import { VIEW_IDS, type FaceDetection, type ViewId } from '../../core/types';
import { loadImageFile } from '../../app/imageIO';
import { manualProfileEntry, processCanvas, type CaptureEntry, type CaptureSource } from '../../app/pipeline';
import { go } from '../../app/router';
import { useApp } from '../../app/store';
import { sweepVideoFile } from '../../app/videoSweep';
import { CameraCapture, type CameraMode, type CapturedFrame } from '../components/CameraCapture';
import { FaceScanner, type ScanMode } from '../components/FaceScanner';
import type { ScanLimitation } from '../../core/capture/scanSession';
import { ProfileAnnotator } from '../components/ProfileAnnotator';
import { IconArrowRight, IconCamera, IconPhone, IconRotate, IconShield, IconTrash, IconUpload, IconVideo } from '../components/Icons';
import { CaptureGuideArt } from '../components/captureGuide';
import { QualityPanel } from '../components/QualityPanel';

function thumb(c: HTMLCanvasElement): string {
  const k = Math.min(1, 280 / Math.max(c.width, c.height));
  const t = document.createElement('canvas');
  t.width = Math.round(c.width * k);
  t.height = Math.round(c.height * k);
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.8);
}

/** Ilustração discreta do posicionamento: celular na altura dos olhos, rosto de frente. */
function ScanPrepArt() {
  return (
    <figure className="sp-art" aria-hidden="true">
      <svg viewBox="0 0 200 200">
        <defs>
          <linearGradient id="sp-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--sp-line, #b08d57)" stopOpacity="0.9" /><stop offset="1" stopColor="var(--sp-line, #b08d57)" stopOpacity="0.35" /></linearGradient>
        </defs>
        <circle cx="100" cy="100" r="92" className="sp-halo" />
        <path className="sp-head" d="M70 172c0-15 6-22 16-26v-10c-10-7-16-20-16-36 0-22 13-36 30-36s30 14 30 36c0 16-6 29-16 36v10c10 4 16 11 16 26" />
        <line className="sp-mid" x1="100" y1="54" x2="100" y2="150" />
        <path className="sp-eye" d="M84 96h8M108 96h8" />
        <line className="sp-level" x1="40" y1="96" x2="160" y2="96" />
        <rect className="sp-phone" x="150" y="76" width="22" height="40" rx="5" />
        <circle className="sp-cam" cx="161" cy="81" r="1.6" />
      </svg>
      <figcaption className="tiny muted">Celular na altura dos olhos · rosto de frente · luz de frente</figcaption>
    </figure>
  );
}

const SHORT: Record<ViewId, string> = { frontal: 'Frontal', obliqueLeft: 'Oblíqua E', obliqueRight: 'Oblíqua D', profileLeft: 'Perfil E', profileRight: 'Perfil D' };

/** Orientações comuns a todas as vistas (enquadramento, luz, expressão) + a específica da vista. */
function tipsFor(v: ViewId): string[] {
  return [
    'Enquadramento: rosto inteiro dentro do oval, a cerca de um braço de distância, câmera na altura dos olhos.',
    'Luz frontal e uniforme (de frente para uma janela); evite luz lateral forte e contraluz.',
    'Expressão neutra: boca fechada e relaxada, sem sorrir; olhos abertos.',
    v.startsWith('profile') ? 'Gire o corpo inteiro e mantenha o queixo nivelado; afaste o cabelo da orelha.' : 'Afaste o cabelo da testa e das orelhas; retire os óculos.',
  ];
}

type StepState = 'todo' | 'ok' | 'warn' | 'bad' | 'manual';
function stepState(c: CaptureEntry | undefined): StepState {
  if (!c) return 'todo';
  if (!c.detection) return 'manual';
  const q = c.analysis.quality;
  return q.overall === 'ok' ? 'ok' : q.overall === 'warn' ? 'warn' : 'bad';
}
const STATE_LABEL: Record<Exclude<StepState, 'todo'>, string> = { ok: 'Qualidade boa', warn: 'Com alertas', bad: 'Reprovada', manual: 'Marcação manual' };
const STATE_CHIP: Record<Exclude<StepState, 'todo'>, string> = { ok: 'ok', warn: 'warn', bad: 'bad', manual: 'accent' };

/** Resumo do controle de qualidade da vista: verificações técnicas + detectores de expressão. */
function QualitySummary({ entry }: { entry: CaptureEntry }) {
  const q = entry.analysis.quality;
  if (!entry.detection) return <p className="small muted" style={{ margin: 0 }}>Pontos marcados manualmente — as medidas desta vista têm proveniência “manual”.</p>;
  const ok = q.checks.filter((c) => c.status === 'ok').length;
  const issues = q.checks.filter((c) => c.status !== 'ok');
  return (
    <div className="cs-quality" data-testid="step-quality">
      <span className={`chip ${q.overall === 'ok' ? 'ok' : q.overall === 'warn' ? 'warn' : 'bad'}`}><span className="dot" /> {q.overall === 'ok' ? 'Qualidade boa' : q.overall === 'warn' ? 'Utilizável, com alertas' : 'Reprovada — refaça'}</span>
      <span className="small muted">{ok} de {q.checks.length} verificações sem alerta{q.expressionFlags.length ? ` · expressão: ${q.expressionFlags.map((f) => f.label.toLowerCase()).join(', ')}` : ' · expressão neutra'}</span>
      {issues.length > 0 && <ul className="small cs-issues">{issues.map((c) => <li key={c.id}><strong>{c.label}:</strong> {c.detail}</li>)}</ul>}
    </div>
  );
}

interface Pending {
  canvas: HTMLCanvasElement;
  reason: string;
  kind: string;
  source: CaptureSource;
  name: string;
}

export function CaptureScreen() {
  const captures = useApp((s) => s.captures);
  const voice = useApp((s) => s.voice);
  const { setCapture, removeCapture, setBusy, notify, setManualPoints } = useApp.getState();
  const [camera, setCamera] = useState<{ mode: CameraMode; targets: ViewId[] } | null>(null);
  const [scan, setScan] = useState<ScanMode | null>(null);
  const [scanMode, setScanMode] = useState<ScanMode>('self');
  const [moreOpen, setMoreOpen] = useState(false);
  const [scanLimits, setScanLimits] = useState<ScanLimitation[]>([]);
  const [selected, setSelected] = useState<ViewId>('frontal');
  const [pending, setPending] = useState<Pending[]>([]);
  const [annotate, setAnnotate] = useState<ViewId | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const slotFileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const slotTarget = useRef<ViewId | null>(null);
  const thumbs = useMemo(() => Object.fromEntries(Object.values(captures).map((c) => [c!.id, thumb(c!.canvas)])), [captures]);
  const consistency = useMemo(() => checkConsistency(Object.fromEntries(Object.entries(captures).map(([v, c]) => [v, c!.analysis]))), [captures]);
  const sel = captures[selected];
  const nCaptures = Object.keys(captures).length;
  // com vistas registradas, as ferramentas de ajuste por vista ficam visíveis
  useEffect(() => {
    if (nCaptures > 0) setMoreOpen(true);
  }, [nCaptures]);

  const accept = (e: CaptureEntry, note?: string) => {
    setCapture(e);
    setSelected(e.view);
    const q = e.analysis.quality;
    notify(
      q.measurable ? `${VIEW_LABEL[e.view]}: captura registrada${q.overall === 'warn' ? ' com alertas de qualidade' : ''}.${note ?? ''}` : `${VIEW_LABEL[e.view]}: imagem registrada, mas reprovada no controle de qualidade — repita a captura.`,
      q.measurable ? 'ok' : 'error',
    );
  };

  const handleCanvas = async (canvas: HTMLCanvasElement, source: CaptureSource, targetView: ViewId | undefined, name: string, tracked?: FaceDetection | null) => {
    const r = await processCanvas(canvas, { targetView, source, trackedDetection: tracked });
    if (r.ok) {
      accept(r.entry, r.detectedView && targetView && r.detectedView !== targetView ? ` Atenção: o ângulo detectado parece ser ${VIEW_LABEL[r.detectedView]}.` : '');
      return true;
    }
    if (r.kind === 'multipleFaces') {
      notify(r.reason, 'error');
      return false;
    }
    setPending((p) => [...p, { canvas, reason: r.reason, kind: r.kind, source, name }]);
    return false;
  };

  const onFiles = async (files: FileList | null, targetView?: ViewId) => {
    if (!files?.length) return;
    for (const f of Array.from(files)) {
      try {
        setBusy(`Analisando ${f.name}…`);
        const canvas = await loadImageFile(f);
        await handleCanvas(canvas, 'upload', targetView, f.name);
      } catch (e) {
        notify((e as Error).message, 'error');
      } finally {
        setBusy(null);
      }
    }
  };

  const onCameraFrames = async (frames: CapturedFrame[]) => {
    for (const fr of frames) {
      setBusy(`Analisando ${VIEW_LABEL[fr.view]} (múltiplas passagens)…`);
      try {
        await handleCanvas(fr.canvas, camera?.mode === 'sweep' ? 'sweep' : camera ? 'camera' : 'video', fr.view, VIEW_LABEL[fr.view], fr.detection);
      } finally {
        setBusy(null);
      }
    }
  };

  /** Leitura contínua: as vistas escolhidas seguem pelo mesmo caminho das demais capturas. */
  const onScanComplete = async (frames: CapturedFrame[], limitations: ScanLimitation[]) => {
    setScanLimits(limitations);
    let allOk = frames.length > 0;
    for (const fr of frames) {
      setBusy(`Analisando ${VIEW_LABEL[fr.view]} (múltiplas passagens)…`);
      try {
        if (!(await handleCanvas(fr.canvas, 'camera', fr.view, VIEW_LABEL[fr.view], fr.detection))) allOk = false;
      } finally {
        setBusy(null);
      }
    }
    if (frames.length) setSelected('frontal');
    // "Aceitar e continuar": segue direto para a análise já existente quando todas as vistas entraram no motor;
    // se alguma precisar de decisão, a pessoa fica aqui para resolver.
    if (allOk && useApp.getState().captures.frontal) go('analisando');
  };

  const onVideo = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    try {
      setBusy('Lendo vídeo…');
      const frames = await sweepVideoFile(f, [...VIEW_IDS], (p) => setBusy(`Procurando os melhores quadros… ${(p * 100).toFixed(0)}%`));
      if (!frames.length) notify('Nenhum quadro utilizável encontrado no vídeo (rosto não detectado ou ângulos fora das vistas).', 'error');
      setBusy(null);
      await onCameraFrames(frames);
      if (frames.length) notify(`${frames.length} vista(s) extraída(s) do vídeo.`, 'ok');
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const missing = VIEW_IDS.filter((v) => !captures[v]);

  return (
    <div>
      <section className="scan-prep" data-testid="scan-prep" aria-labelledby="scan-prep-title">
        <ScanPrepArt />
        <div className="sp-body">
          <div className="eyebrow">Leitura facial</div>
          <h1 className="display" id="scan-prep-title">Vamos fazer a leitura do seu rosto.</h1>
          <p className="lede">Em um ambiente bem iluminado, mantenha o celular na altura dos olhos e siga as orientações na tela. Nosso sistema fará as capturas automaticamente.</p>
          <div className="sp-modes" role="radiogroup" aria-label="Modalidade da leitura">
            <button type="button" role="radio" aria-checked={scanMode === 'self'} className="sp-mode" onClick={() => setScanMode('self')} data-testid="scan-mode-self">
              <IconPhone /> <span><strong>Pessoal</strong><small>câmera frontal</small></span>
            </button>
            <button type="button" role="radio" aria-checked={scanMode === 'pro'} className="sp-mode" onClick={() => setScanMode('pro')} data-testid="scan-mode-pro">
              <IconCamera /> <span><strong>Profissional</strong><small>câmera traseira</small></span>
            </button>
          </div>
          <button type="button" className="btn primary lg sp-start" onClick={() => setScan(scanMode)} data-testid="scan-start">Começar leitura facial <IconArrowRight /></button>
          <p className="tiny muted sp-note"><IconShield /> {scanMode === 'pro' ? 'O profissional enquadra o rosto; o paciente faz os movimentos indicados.' : 'A leitura acontece no seu aparelho: nenhuma imagem é enviada.'}</p>
        </div>
      </section>

      {captures.frontal && (
        <div className="card capture-finish" id="capture-finish" data-testid="capture-finish">
          <div>
            <h3 style={{ margin: 0 }}>{Object.keys(captures).length} de 5 vistas registradas</h3>
            <p className="small muted" style={{ margin: '2px 0 0' }}>{VIEW_IDS.filter((x) => !captures[x]).length ? 'Você já pode analisar; as vistas que faltam são opcionais.' : 'Todas as vistas registradas.'}</p>
          </div>
          <div className="row">
            <button className="btn primary" onClick={() => go('analisando')} data-testid="go-analysis">Analisar meu rosto</button>
            <button className="btn" onClick={() => go('proporcoes')}>Proporções</button>
          </div>
        </div>
      )}

      {scanLimits.length > 0 && (
        <div className="notice small scan-limits" data-testid="scan-limits">
          <strong>Limitações registradas na leitura:</strong> {scanLimits.map((l) => `${VIEW_LABEL[l.view]} — ${l.reason}`).join('; ')}. Você pode completar essas vistas em “Outras formas de captura”, com a câmera ou importando fotos.
        </div>
      )}

      <details className="card capture-more" data-testid="capture-more" open={moreOpen} onToggle={(e) => setMoreOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary data-testid="capture-more-toggle"><strong>Outras formas de captura</strong> <span className="small muted">fotos profissionais, vídeo e ajustes por vista</span></summary>
      <h2 className="capture-review-title">Vistas da leitura</h2>

      <ol className="capture-steps" aria-label="Vistas da captura">
        {VIEW_IDS.map((v, i) => {
          const c = captures[v];
          const st = stepState(c);
          return (
            <li key={v} className="cstep" data-testid={`slot-${v}`} data-state={st} aria-current={selected === v ? 'step' : undefined}>
              <button type="button" className="cstep-btn" onClick={() => setSelected(v)} aria-label={`Vista ${i + 1}: ${VIEW_LABEL[v]}${c ? ` — ${STATE_LABEL[st as Exclude<StepState, 'todo'>]}` : ''}`}>
                <span className="cstep-thumb">{c ? <img src={thumbs[c.id]} alt="" /> : <span className="cstep-n">{i + 1}</span>}</span>
                <span className="cstep-name">{SHORT[v]}</span>
                {st !== 'todo' ? (
                  <span className={`chip tiny ${STATE_CHIP[st]}`} data-testid={`slot-status-${v}`}><span className="dot" /> {STATE_LABEL[st]}</span>
                ) : (
                  <span className="chip tiny">{v === 'frontal' ? 'Obrigatória' : 'Opcional'}</span>
                )}
              </button>
            </li>
          );
        })}
      </ol>

      {(() => {
        const v = selected;
        const c = captures[v];
        const i = VIEW_IDS.indexOf(v);
        const nextMissing = VIEW_IDS.slice(i + 1).find((x) => !captures[x]) ?? null;
        const nextAny = i < VIEW_IDS.length - 1 ? VIEW_IDS[i + 1] : null;
        const required = v === 'frontal';
        const advance = () => {
          if (nextMissing) setSelected(nextMissing);
          else document.getElementById('capture-finish')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
        return (
          <section className="card capture-step" data-testid="capture-step" data-view={v} aria-labelledby="cs-title">
            <figure className="cs-visual">
              {c ? <img src={thumbs[c.id]} alt={`Foto registrada: ${VIEW_LABEL[v]}`} className="cs-photo" /> : <CaptureGuideArt view={v} voice={voice} />}
              <figcaption className="tiny muted">{c ? 'Foto registrada — confira e confirme, ou refaça.' : 'Posição esperada (visão espelhada, como na câmera frontal).'}</figcaption>
            </figure>
            <div className="cs-body">
              <div className="eyebrow">Vista {i + 1} de 5 · {required ? 'obrigatória' : 'opcional'}</div>
              <h2 className="display" id="cs-title">{VIEW_LABEL[v]}</h2>
              <p className="cs-instruction">{VIEW_INSTRUCTION[v]}</p>
              {c ? <QualitySummary entry={c} /> : (
                <ul className="cs-tips">{tipsFor(v).map((t) => <li key={t}>{t}</li>)}</ul>
              )}
              <div className="row cs-actions">
                {!c ? (
                  <>
                    <button className="btn primary" onClick={() => setCamera({ mode: 'guided', targets: [v] })} aria-label={`Capturar ${VIEW_LABEL[v]} com a câmera`} data-testid="step-camera"><IconCamera /> Abrir câmera guiada</button>
                    <button className="btn" onClick={() => { slotTarget.current = v; slotFileRef.current?.click(); }} aria-label={`Enviar foto para ${VIEW_LABEL[v]}`} data-testid="step-import"><IconUpload /> Importar foto</button>
                    {!required && nextAny && <button className="btn ghost" onClick={() => setSelected(nextMissing ?? nextAny)} data-testid="step-skip">Pular esta vista</button>}
                  </>
                ) : (
                  <>
                    <button className="btn primary" onClick={advance} data-testid="step-confirm">{nextMissing ? `Confirmar e seguir: ${SHORT[nextMissing]}` : 'Confirmar'}</button>
                    <button className="btn" onClick={() => setCamera({ mode: 'guided', targets: [v] })} aria-label={`Refazer ${VIEW_LABEL[v]} com a câmera`} data-testid="step-retake"><IconCamera /> Refazer</button>
                    <button className="btn" onClick={() => { slotTarget.current = v; slotFileRef.current?.click(); }} aria-label={`Enviar foto para ${VIEW_LABEL[v]}`} data-testid="step-import"><IconUpload /> Trocar foto</button>
                    {v.startsWith('profile') && <button className="btn ghost" onClick={() => setAnnotate(v)} data-testid="step-annotate">Marcar pontos manualmente</button>}
                    <button className="btn sm icon danger" title="Excluir foto" aria-label={`Excluir ${VIEW_LABEL[v]}`} onClick={() => { removeCapture(v); notify(`${VIEW_LABEL[v]} excluída.`); }} data-testid={`delete-${v}`}><IconTrash /></button>
                  </>
                )}
              </div>
            </div>
          </section>
        );
      })()}

      <div className="other-ways">
        <span className="small muted">Outras formas de enviar (ex.: fotos feitas por profissional):</span>
        <div className="row">
          <button className="btn sm" onClick={() => fileRef.current?.click()} data-testid="upload-photos"><IconUpload /> Importar várias fotos</button>
          <button className="btn sm" onClick={() => setCamera({ mode: 'guided', targets: missing.length ? missing : [...VIEW_IDS] })} data-testid="open-camera"><IconCamera /> Câmera guiada (todas as vistas)</button>
          <button className="btn sm" onClick={() => setCamera({ mode: 'sweep', targets: [...VIEW_IDS] })} data-testid="open-sweep"><IconRotate /> Varredura (girar a cabeça)</button>
          <button className="btn sm" onClick={() => videoRef.current?.click()} data-testid="upload-video"><IconVideo /> Enviar vídeo</button>
        </div>
      </div>
      <div className="grid-2" style={{ marginTop: 16 }}>
        <div className="stack">
          {sel && <QualityPanel entry={sel} onAnnotate={sel.view.startsWith('profile') ? () => setAnnotate(sel.view) : undefined} />}
        </div>
        <div className="stack">
          <div className="card">
            <h3>Como obter uma boa captura</h3>
            <ul className="small" style={{ margin: 0, paddingLeft: 18, color: 'var(--text-2)', display: 'grid', gap: 4 }}>
              <li>Luz frontal e uniforme (de frente para uma janela). Evite luz lateral forte.</li>
              <li>Câmera na altura dos olhos, a cerca de um braço de distância — de perto, a perspectiva aumenta o nariz.</li>
              <li>Expressão neutra, boca fechada e relaxada, sem sorrir.</li>
              <li>Afaste o cabelo da testa e das orelhas; retire óculos.</li>
              <li>Para perfis, gire o corpo inteiro e mantenha o queixo nivelado.</li>
            </ul>
          </div>
          {consistency.length > 0 && (
            <div className="card" data-testid="consistency">
              <h3>Consistência entre ângulos</h3>
              <div className="stack" style={{ gap: 6 }}>
                {consistency.map((c) => (
                  <div key={c.id} className="row small" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                    <span className={`chip ${c.status === 'ok' ? 'ok' : 'warn'}`} style={{ flex: 'none' }}><span className="dot" /></span>
                    <span style={{ color: 'var(--text-2)' }}>{c.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      </details>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} data-testid="file-input" />
        <input ref={slotFileRef} type="file" accept="image/*" hidden onChange={(e) => { void onFiles(e.target.files, slotTarget.current ?? undefined); e.target.value = ''; }} data-testid="slot-file-input" />
        <input ref={videoRef} type="file" accept="video/*" hidden onChange={(e) => { void onVideo(e.target.files); e.target.value = ''; }} data-testid="video-input" />

      {pending.length > 0 && (
        <div className="card stack" style={{ marginTop: 16 }} data-testid="pending">
          <h3>Imagens que precisam de decisão</h3>
          {pending.map((p, k) => (
            <div key={k} className="notice" style={{ display: 'grid', gap: 8 }}>
              <div>
                <strong>{p.name}:</strong> {p.reason}
              </div>
              <div className="row">
                <span className="small">Atribuir a:</span>
                {VIEW_IDS.map((v) => (
                  <button key={v} className="btn sm" onClick={async () => {
                    setPending((s) => s.filter((_, i) => i !== k));
                    setBusy('Analisando…');
                    try {
                      if (p.kind === 'noFace' && v.startsWith('profile')) {
                        const e = manualProfileEntry(p.canvas, v, p.source);
                        setCapture(e);
                        setSelected(v);
                        setAnnotate(v);
                      } else await handleCanvas(p.canvas, p.source, v, p.name);
                    } finally {
                      setBusy(null);
                    }
                  }}>
                    {VIEW_LABEL[v].replace(' (~45°)', '')}
                  </button>
                ))}
                <button className="btn sm ghost" onClick={() => setPending((s) => s.filter((_, i) => i !== k))}>Descartar</button>
              </div>
              {p.kind === 'noFace' && <span className="tiny muted">Para perfis não reconhecidos, atribua a um perfil para marcar os pontos manualmente.</span>}
            </div>
          ))}
        </div>
      )}

      {annotate && captures[annotate] && (
        <div style={{ marginTop: 16 }}>
          <ProfileAnnotator
            canvas={captures[annotate]!.canvas}
            initial={captures[annotate]!.manualPoints}
            onCancel={() => setAnnotate(null)}
            onSave={(pts) => {
              setManualPoints(annotate, pts);
              setAnnotate(null);
              notify('Pontos de perfil salvos (proveniência: manual).', 'ok');
            }}
          />
        </div>
      )}

      {scan && <FaceScanner mode={scan} onComplete={onScanComplete} onImport={() => fileRef.current?.click()} onClose={() => setScan(null)} />}
      {camera && <CameraCapture mode={camera.mode} targets={camera.targets} onCapture={onCameraFrames} onClose={() => setCamera(null)} />}
    </div>
  );
}

import { useMemo, useRef, useState } from 'react';
import { checkConsistency } from '../../core/capture/consistency';
import { VIEW_LABEL } from '../../core/capture/pose';
import { VIEW_IDS, type FaceDetection, type ViewId } from '../../core/types';
import { loadImageFile } from '../../app/imageIO';
import { manualProfileEntry, processCanvas, type CaptureEntry, type CaptureSource } from '../../app/pipeline';
import { go } from '../../app/router';
import { useApp } from '../../app/store';
import { sweepVideoFile } from '../../app/videoSweep';
import { CameraCapture, type CameraMode, type CapturedFrame } from '../components/CameraCapture';
import { ProfileAnnotator } from '../components/ProfileAnnotator';
import { IconCamera, IconRotate, IconTrash, IconUpload, IconVideo } from '../components/Icons';
import { QualityPanel } from '../components/QualityPanel';

function thumb(c: HTMLCanvasElement): string {
  const k = Math.min(1, 280 / Math.max(c.width, c.height));
  const t = document.createElement('canvas');
  t.width = Math.round(c.width * k);
  t.height = Math.round(c.height * k);
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.8);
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
  const { setCapture, removeCapture, setBusy, notify, setManualPoints } = useApp.getState();
  const [camera, setCamera] = useState<{ mode: CameraMode; targets: ViewId[] } | null>(null);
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
      <div className="page-head">
        <div>
          <div className="eyebrow">Meu rosto</div>
          <h1 className="display">Estúdio de captura</h1>
          <p className="lede">Cinco vistas padronizadas permitem medir proporções frontais e de perfil. Comece pela frontal — é a única obrigatória.</p>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 16 }}>
        <button className="btn primary" onClick={() => fileRef.current?.click()} data-testid="upload-photos">
          <IconUpload /> Enviar fotos
        </button>
        <button className="btn" onClick={() => setCamera({ mode: 'guided', targets: missing.length ? missing : [...VIEW_IDS] })} data-testid="open-camera">
          <IconCamera /> Câmera guiada
        </button>
        <button className="btn" onClick={() => setCamera({ mode: 'sweep', targets: [...VIEW_IDS] })} data-testid="open-sweep">
          <IconRotate /> Varredura (girar a cabeça)
        </button>
        <button className="btn" onClick={() => videoRef.current?.click()} data-testid="upload-video">
          <IconVideo /> Enviar vídeo
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} data-testid="file-input" />
        <input ref={slotFileRef} type="file" accept="image/*" hidden onChange={(e) => { void onFiles(e.target.files, slotTarget.current ?? undefined); e.target.value = ''; }} data-testid="slot-file-input" />
        <input ref={videoRef} type="file" accept="video/*" hidden onChange={(e) => { void onVideo(e.target.files); e.target.value = ''; }} data-testid="video-input" />
      </div>

      <div className="views" role="list" aria-label="Vistas capturadas">
        {VIEW_IDS.map((v) => {
          const c = captures[v];
          const q = c?.analysis.quality;
          return (
            <div key={v} role="listitem" className={`vslot ${c ? 'filled' : ''}`} data-testid={`slot-${v}`} style={selected === v ? { borderColor: 'rgba(var(--accent-rgb), 0.6)' } : undefined}>
              <button className="thumb" style={{ border: 0, padding: 0, cursor: 'pointer' }} onClick={() => setSelected(v)} aria-label={`Selecionar ${VIEW_LABEL[v]}`}>
                {c ? <img src={thumbs[c.id]} alt={`Captura ${VIEW_LABEL[v]}`} /> : <span>Sem captura</span>}
              </button>
              <div className="name">{VIEW_LABEL[v]}</div>
              {c ? (
                <span className={`chip ${!c.detection ? 'accent' : q!.overall === 'ok' ? 'ok' : q!.overall === 'warn' ? 'warn' : 'bad'}`} data-testid={`slot-status-${v}`}>
                  <span className="dot" /> {!c.detection ? 'Marcação manual' : q!.overall === 'ok' ? 'Qualidade boa' : q!.overall === 'warn' ? 'Com alertas' : 'Reprovada'}
                </span>
              ) : (
                <span className="chip tiny">{v === 'frontal' ? 'Obrigatória' : 'Opcional'}</span>
              )}
              <div className="row" style={{ gap: 4 }}>
                <button className="btn sm icon" title="Capturar com a câmera" aria-label={`Capturar ${VIEW_LABEL[v]} com a câmera`} onClick={() => setCamera({ mode: 'guided', targets: [v] })}>
                  <IconCamera />
                </button>
                <button className="btn sm icon" title="Enviar foto para esta vista" aria-label={`Enviar foto para ${VIEW_LABEL[v]}`} onClick={() => { slotTarget.current = v; slotFileRef.current?.click(); }}>
                  <IconUpload />
                </button>
                {c && (
                  <button className="btn sm icon danger" title="Excluir foto" aria-label={`Excluir ${VIEW_LABEL[v]}`} onClick={() => { removeCapture(v); notify(`${VIEW_LABEL[v]} excluída.`); }} data-testid={`delete-${v}`}>
                    <IconTrash />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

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

      <div className="grid-2" style={{ marginTop: 16 }}>
        <div className="stack">
          {sel ? (
            <QualityPanel entry={sel} onAnnotate={sel.view.startsWith('profile') ? () => setAnnotate(sel.view) : undefined} />
          ) : (
            <div className="card">
              <h3>{VIEW_LABEL[selected]}</h3>
              <p className="small muted">Ainda sem captura. {selected === 'frontal' ? 'Use uma foto de frente, com luz uniforme, cabelo afastado da testa, sem óculos e expressão neutra.' : 'Opcional — melhora a análise do perfil e do contorno.'}</p>
            </div>
          )}
          {captures.frontal && (
            <div className="row">
              <button className="btn primary" onClick={() => go('analise')} data-testid="go-analysis">Ver análise</button>
              <button className="btn" onClick={() => go('proporcoes')}>Proporções</button>
            </div>
          )}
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

      {camera && <CameraCapture mode={camera.mode} targets={camera.targets} onCapture={onCameraFrames} onClose={() => setCamera(null)} />}
    </div>
  );
}

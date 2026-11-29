/**
 * Captura guiada pela câmera frontal.
 *  - modo "guiado": uma vista por vez, com captura automática quando pose e qualidade ficam estáveis;
 *  - modo "varredura": a pessoa gira a cabeça devagar e o app guarda o MELHOR quadro de cada vista.
 * A prévia é espelhada (mais natural); a imagem capturada NÃO é espelhada (anatomia correta).
 */
import { useEffect, useRef, useState } from 'react';
import { classifyView, estimatePose, poseScoreForView, VIEW_INSTRUCTION, VIEW_LABEL, VIEW_YAW_WINDOWS } from '../../core/capture/pose';
import { assessQuality, type QualityReport } from '../../core/capture/quality';
import { FACE_OVAL } from '../../core/landmarks/anatomy';
import { VIEW_IDS, type FaceDetection, type HeadPose, type ViewId } from '../../core/types';
import { detectVideoFrame } from '../../core/vision/faceLandmarkerService';
import { fitCanvas } from '../../app/imageIO';
import { IconX } from './Icons';

export type CameraMode = 'guided' | 'sweep';

export interface CapturedFrame {
  view: ViewId;
  canvas: HTMLCanvasElement;
  score: number;
  /** detecção rastreada no MESMO quadro (consistência entre análise e foto) */
  detection?: FaceDetection | null;
}

interface Props {
  mode: CameraMode;
  targets: ViewId[];
  onCapture: (frames: CapturedFrame[]) => Promise<void> | void;
  onClose: () => void;
}

export function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  if (typeof window !== 'undefined' && !window.isSecureContext) return 'A câmera exige conexão segura (HTTPS) ou localhost.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Permissão de câmera negada. Libere o acesso à câmera nas configurações do navegador e tente novamente — ou envie fotos.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'Nenhuma câmera encontrada neste dispositivo. Envie fotos em vez disso.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'A câmera está em uso por outro aplicativo. Feche-o e tente novamente.';
  if (name === 'AbortError') return 'A câmera foi interrompida. Tente novamente.';
  return `Não foi possível abrir a câmera (${(e as Error)?.message ?? name}).`;
}

function copyCanvas(c: HTMLCanvasElement): HTMLCanvasElement {
  return fitCanvas(c, c.width, c.height);
}

interface Live {
  det: FaceDetection | null;
  pose: HeadPose | null;
  quality: QualityReport | null;
  stable: number;
}

export function CameraCapture({ mode, targets, onCapture, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const guide = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [idx, setIdx] = useState(0);
  const [live, setLive] = useState<Live>({ det: null, pose: null, quality: null, stable: 0 });
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(true);
  const best = useRef<Partial<Record<ViewId, CapturedFrame>>>({});
  const [bestViews, setBestViews] = useState<ViewId[]>([]);
  const target = targets[Math.min(idx, targets.length - 1)];
  const state = useRef({ stable: 0, lastQ: 0, quality: null as QualityReport | null, busy: false, idx: 0 });
  /** quadro congelado: detecção, qualidade e foto usam exatamente a mesma imagem */
  const frame = useRef<{ canvas: HTMLCanvasElement; det: FaceDetection | null } | null>(null);
  state.current.idx = idx;
  state.current.busy = busy;

  // abre a câmera
  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('getUserMedia indisponível'), { name: window.isSecureContext ? 'NotFoundError' : 'SecurityError' });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (cancelled) return;
        const v = video.current!;
        v.srcObject = stream;
        v.muted = true;
        v.playsInline = true;
        await v.play();
        setReady(true);
      } catch (e) {
        setError(cameraErrorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // laço de detecção ao vivo
  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    let last = 0;
    let stop = false;
    const loop = async (t: number) => {
      if (stop) return;
      const v = video.current;
      if (v && v.readyState >= 2 && t - last > 66 && !state.current.busy) {
        last = t;
        try {
          // congela o quadro ANTES de detectar (o vídeo continua andando durante a inferência)
          const c = document.createElement('canvas');
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const g = c.getContext('2d', { willReadFrequently: true })!;
          g.drawImage(v, 0, 0);
          const det = await detectVideoFrame(c, t);
          frame.current = { canvas: c, det };
          const pose = det ? estimatePose(det.landmarks, det.matrix) : null;
          // qualidade completa a cada ~350 ms (custo maior)
          if (det && pose && t - state.current.lastQ > 350) {
            state.current.lastQ = t;
            const id = g.getImageData(0, 0, c.width, c.height);
            state.current.quality = assessQuality({ detection: det, pose, image: { width: id.width, height: id.height, data: id.data } });
          }
          const q = state.current.quality;
          const tv = targets[Math.min(state.current.idx, targets.length - 1)];
          if (mode === 'guided') {
            const w = VIEW_YAW_WINDOWS[tv];
            const inPose = !!pose && pose.yaw >= w.min && pose.yaw <= w.max && Math.abs(pose.pitch) < 18;
            const qOk = !!q && !q.checks.some((c) => c.status === 'fail' && ['faceCount', 'size', 'framing', 'lighting', 'sharpness'].includes(c.id)) && !q.expressionFlags.some((f) => f.status === 'fail');
            state.current.stable = det && det.faceCount === 1 && inPose && qOk ? state.current.stable + 1 : 0;
          } else if (det && pose && det.faceCount === 1) {
            const view = classifyView(pose);
            if (view && targets.includes(view)) {
              const qk = q ? (q.checks.find((c) => c.id === 'sharpness')?.status === 'ok' ? 1 : 0.5) * (q.checks.find((c) => c.id === 'lighting')?.status === 'fail' ? 0.3 : 1) * (q.expressionFlags.some((f) => f.status === 'fail') ? 0.4 : 1) : 0.5;
              const score = poseScoreForView(pose, view) * qk;
              if (!best.current[view] || score > best.current[view]!.score) {
                best.current[view] = { view, canvas: copyCanvas(c), score, detection: det };
                setBestViews(Object.keys(best.current) as ViewId[]);
              }
            }
          }
          setLive({ det, pose, quality: q, stable: state.current.stable });
          drawGuide(det, pose);
        } catch {
          /* quadro ignorado */
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, mode]);

  const drawGuide = (det: FaceDetection | null, pose: HeadPose | null) => {
    const c = guide.current, v = video.current;
    if (!c || !v) return;
    const r = c.getBoundingClientRect();
    c.width = r.width;
    c.height = r.height;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    // mapeamento object-fit: cover
    const s = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
    const ox = (c.width - v.videoWidth * s) / 2, oy = (c.height - v.videoHeight * s) / 2;
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 2;
    g.setLineDash([8, 8]);
    g.beginPath();
    g.ellipse(c.width / 2, c.height * 0.46, Math.min(c.width, c.height) * 0.26, Math.min(c.width, c.height) * 0.34, 0, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    if (det) {
      const okPose = pose && mode === 'guided' ? pose.yaw >= VIEW_YAW_WINDOWS[target].min && pose.yaw <= VIEW_YAW_WINDOWS[target].max : true;
      g.strokeStyle = okPose ? 'rgba(156,197,161,0.9)' : 'rgba(217,179,107,0.9)';
      g.lineWidth = 2;
      g.beginPath();
      FACE_OVAL.forEach((i, k) => {
        const x = ox + det.landmarks[i * 3] * s, y = oy + det.landmarks[i * 3 + 1] * s;
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.closePath();
      g.stroke();
    }
  };

  // captura automática no modo guiado
  useEffect(() => {
    if (mode !== 'guided' || !auto || busy || live.stable < 10) return;
    void shoot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.stable, auto, busy, mode]);

  const shoot = async () => {
    const v = video.current;
    if (!v || busy) return;
    setBusy(true);
    state.current.stable = 0;
    try {
      // usa o último quadro analisado (a pose e a qualidade validadas são desta imagem)
      const fr = frame.current;
      const canvas = fr ? copyCanvas(fr.canvas) : fitCanvas(v, v.videoWidth, v.videoHeight);
      await onCapture([{ view: target, canvas, score: 1, detection: fr?.det ?? null }]);
      if (idx + 1 >= targets.length) onClose();
      else setIdx(idx + 1);
    } finally {
      setBusy(false);
    }
  };

  const finishSweep = async () => {
    setBusy(true);
    try {
      await onCapture(Object.values(best.current).filter(Boolean) as CapturedFrame[]);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const q = live.quality;
  const chip = (label: string, status: 'ok' | 'warn' | 'bad' | 'off') => (
    <span className={`chip ${status === 'off' ? '' : status}`} key={label}>
      <span className="dot" /> {label}
    </span>
  );
  const st = (id: string) => {
    const c = q?.checks.find((k) => k.id === id);
    return !c ? 'off' : c.status === 'ok' ? 'ok' : c.status === 'warn' ? 'warn' : 'bad';
  };
  const yaw = live.pose?.yaw ?? 0;
  const w = VIEW_YAW_WINDOWS[target];

  return (
    <div className="camera" role="dialog" aria-modal="true" aria-label="Captura pela câmera" data-testid="camera">
      <video ref={video} muted playsInline autoPlay data-testid="camera-video" />
      <canvas ref={guide} className="guide" style={{ transform: 'scaleX(-1)', width: '100%', height: '100%' }} />
      <div className="top">
        <button className="btn icon sm" onClick={onClose} aria-label="Fechar câmera">
          <IconX />
        </button>
        <strong style={{ color: '#fff' }}>{mode === 'guided' ? `${VIEW_LABEL[target]} · ${Math.min(idx + 1, targets.length)}/${targets.length}` : 'Varredura em vídeo'}</strong>
        <span className="spacer" />
        {mode === 'guided' && (
          <label className="toggle tiny" style={{ color: '#fff' }}>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Automática
          </label>
        )}
      </div>
      <div className="bottom">
        {error ? (
          <div className="notice bad" role="alert" data-testid="camera-error">
            {error}
          </div>
        ) : !ready ? (
          <div className="instr">Abrindo a câmera…</div>
        ) : (
          <>
            <div className="instr" data-testid="camera-instruction">
              {mode === 'guided'
                ? VIEW_INSTRUCTION[target]
                : 'Olhe para a câmera e gire a cabeça DEVAGAR para um lado até ficar de perfil, volte ao centro e repita para o outro lado.'}
            </div>
            <div className="indicators" aria-live="polite">
              {chip(live.det ? (live.det.faceCount > 1 ? 'Mais de um rosto' : 'Rosto detectado') : 'Sem rosto', live.det ? (live.det.faceCount > 1 ? 'bad' : 'ok') : 'bad')}
              {chip(`Giro ${yaw.toFixed(0)}°${mode === 'guided' ? ` (alvo ${w.min}° a ${w.max}°)` : ''}`, live.pose ? (mode === 'sweep' || (yaw >= w.min && yaw <= w.max) ? 'ok' : 'warn') : 'off')}
              {chip('Luz', st('lighting') as 'ok')}
              {chip('Nitidez', st('sharpness') as 'ok')}
              {chip('Distância', st('size') as 'ok')}
              {chip(q?.expressionFlags.length ? `Expressão: ${q.expressionFlags[0].label.toLowerCase()}` : 'Expressão neutra', !q ? 'off' : q.expressionFlags.some((f) => f.status === 'fail') ? 'bad' : q.expressionFlags.length ? 'warn' : 'ok')}
            </div>
            {mode === 'sweep' && (
              <div className="indicators" data-testid="sweep-progress">
                {VIEW_IDS.filter((v) => targets.includes(v)).map((v) => chip(VIEW_LABEL[v].replace(' (~45°)', ''), bestViews.includes(v) ? 'ok' : 'off'))}
              </div>
            )}
            <div className="row" style={{ justifyContent: 'center', gap: 18 }}>
              {mode === 'guided' ? (
                <>
                  <button className="shutter" onClick={shoot} disabled={busy} aria-label="Capturar agora" data-testid="shutter" />
                  {mode === 'guided' && idx < targets.length - 1 && (
                    <button className="btn sm ghost" style={{ color: '#fff' }} onClick={() => setIdx(idx + 1)} disabled={busy}>
                      Pular vista
                    </button>
                  )}
                </>
              ) : (
                <button className="btn primary" onClick={finishSweep} disabled={busy || !bestViews.length} data-testid="sweep-finish">
                  {busy ? 'Processando…' : `Concluir (${bestViews.length} vistas)`}
                </button>
              )}
            </div>
            {mode === 'guided' && auto && <div className="tiny" style={{ color: '#ddd', textAlign: 'center' }}>A foto é feita automaticamente quando posição, luz e nitidez ficam estáveis.</div>}
          </>
        )}
      </div>
    </div>
  );
}

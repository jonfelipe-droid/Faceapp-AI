/**
 * Leitura facial contínua (scanner). A câmera fica aberta do início ao fim; a pessoa só segue as orientações.
 *  - modo "self" (análise individual): câmera FRONTAL, prévia espelhada (como um espelho);
 *  - modo "pro"  (análise profissional): câmera TRASEIRA, prévia sem espelho, orientações para quem opera.
 *
 * Cada quadro passa pelo detector de vídeo (MediaPipe, local) e pela máquina de estados ScanSession
 * (core/capture/scanSession), que valida pose, enquadramento, estabilidade, luz, nitidez e expressão e escolhe
 * o melhor quadro de cada vista. Ao final, as vistas seguem pelo MESMO caminho das outras capturas
 * (onComplete → processCanvas → analyzeView), no mesmo formato (CapturedFrame).
 *
 * Privacidade: quadros ficam só na memória desta tela; os descartados são liberados a cada quadro; nada é
 * gravado nem enviado. A câmera é desligada ao concluir, ao fechar e quando a página fica em segundo plano.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { estimatePose, VIEW_LABEL } from '../../core/capture/pose';
import { assessQuality } from '../../core/capture/quality';
import { ScanSession, type GateStatus, type HintCode, type ScanConfig, type ScanFeedback, type ScanLimitation } from '../../core/capture/scanSession';
import { FACE_OVAL } from '../../core/landmarks/anatomy';
import type { FaceDetection, ViewId } from '../../core/types';
import { detectVideoFrame } from '../../core/vision/faceLandmarkerService';
import { fitCanvas } from '../../app/imageIO';
import { cameraErrorMessage, type CapturedFrame } from './CameraCapture';
import { Wordmark } from './BrandMark';
import { IconCamera, IconCheck, IconUpload, IconX } from './Icons';

export type ScanMode = 'self' | 'pro';
type Phase = 'starting' | 'running' | 'interrupted' | 'error' | 'review' | 'processing';

export const SCAN_SHORT: Record<ViewId, string> = { frontal: 'Frontal', obliqueRight: 'Oblíqua D', obliqueLeft: 'Oblíqua E', profileRight: 'Perfil D', profileLeft: 'Perfil E' };

/** Orientação principal de cada vista. Direita/esquerda são SEMPRE da pessoa fotografada. */
const TARGET_TEXT: Record<ScanMode, Record<ViewId, [string, string]>> = {
  self: {
    frontal: ['Olhe diretamente', 'para a câmera'],
    obliqueRight: ['Vire o rosto devagar', 'para a sua esquerda'],
    obliqueLeft: ['Agora, vire devagar', 'para a sua direita'],
    profileRight: ['Continue girando até ficar', 'de perfil, para a esquerda'],
    profileLeft: ['Agora, de perfil', 'para a sua direita'],
  },
  pro: {
    frontal: ['Peça para a pessoa olhar', 'para a câmera'],
    obliqueRight: ['Peça para virar o rosto', 'para a esquerda dela'],
    obliqueLeft: ['Agora, virar o rosto', 'para a direita dela'],
    profileRight: ['Girar até ficar de perfil,', 'para a esquerda dela'],
    profileLeft: ['Agora, de perfil', 'para a direita dela'],
  },
};

const HINT_TEXT: Record<ScanMode, Partial<Record<HintCode, string>>> = {
  self: {
    noFace: 'Posicione o rosto dentro do círculo',
    multipleFaces: 'Apenas uma pessoa no quadro',
    tooFar: 'Aproxime-se um pouco',
    framing: 'Centralize o rosto no círculo',
    turn: 'Gire devagar, no sentido da seta',
    turnBack: 'Passou um pouco — volte devagar',
    levelChin: 'Nivele o queixo',
    straighten: 'Endireite a cabeça',
    tooFast: 'Mais devagar…',
    unstable: 'Deixe o rosto descoberto e segure firme',
    dark: 'Procure mais luz, de frente para você',
    bright: 'Luz forte demais — evite sol direto',
    blur: 'Segure o aparelho firme',
    expression: 'Relaxe a expressão, boca fechada',
    hold: 'Segure… capturando automaticamente',
    captured: 'Vista registrada',
  },
  pro: {
    noFace: 'Enquadre o rosto da pessoa no círculo',
    multipleFaces: 'Apenas uma pessoa no quadro',
    tooFar: 'Aproxime o aparelho',
    framing: 'Centralize o rosto no círculo',
    turn: 'Peça para girar devagar, no sentido da seta',
    turnBack: 'Passou um pouco — peça para voltar devagar',
    levelChin: 'Peça para nivelar o queixo',
    straighten: 'Peça para endireitar a cabeça',
    tooFast: 'Mais devagar…',
    unstable: 'Rosto descoberto e aparelho firme',
    dark: 'Mais luz, de frente para a pessoa',
    bright: 'Luz forte demais no rosto',
    blur: 'Apoie ou firme o aparelho',
    expression: 'Peça expressão neutra, boca fechada',
    hold: 'Segure… capturando automaticamente',
    captured: 'Vista registrada',
  },
};

interface Props {
  mode: ScanMode;
  onComplete: (frames: CapturedFrame[], limitations: ScanLimitation[]) => Promise<void> | void;
  onImport: () => void;
  onClose: () => void;
}

interface Shot extends CapturedFrame {
  thumb: string;
}

function thumbOf(c: HTMLCanvasElement): string {
  const k = Math.min(1, 160 / Math.max(c.width, c.height));
  const t = fitCanvas(c, Math.round(c.width * k), Math.round(c.height * k));
  return t.toDataURL('image/jpeg', 0.8);
}

/** Configuração de teste (somente local): window.__faceform.scanConfig — nunca vem de fora do aparelho. */
function configOverride(): Partial<ScanConfig> {
  return (window as unknown as { __faceform?: { scanConfig?: Partial<ScanConfig> } }).__faceform?.scanConfig ?? {};
}

const GATE_CLASS: Record<GateStatus, string> = { ok: 'ok', warn: 'warn', bad: 'bad', pending: '' };

export function FaceScanner({ mode, onComplete, onImport, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const session = useRef(new ScanSession(configOverride()));
  /** imagens dos candidatos ainda em disputa para a vista atual (as demais são liberadas) */
  const pool = useRef(new Map<number, { canvas: HTMLCanvasElement; det: FaceDetection }>());
  const shots = useRef<Partial<Record<ViewId, Shot>>>({});
  const [phase, setPhase] = useState<Phase>('starting');
  const [error, setError] = useState<string | null>(null);
  const [fb, setFb] = useState<ScanFeedback | null>(null);
  const [done, setDone] = useState<Partial<Record<ViewId, Shot>>>({});
  const [limits, setLimits] = useState<ScanLimitation[]>([]);
  const [facing, setFacing] = useState<string | null>(null);
  const [flash, setFlash] = useState<ViewId | null>(null);
  const mirrored = mode === 'self';
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const stopCamera = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    const v = video.current;
    if (v) v.srcObject = null;
  }, []);

  const startCamera = useCallback(async () => {
    setPhase('starting');
    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('getUserMedia indisponível'), { name: window.isSecureContext ? 'NotFoundError' : 'SecurityError' });
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode === 'self' ? 'user' : { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      stream.current = s;
      const track = s.getVideoTracks()[0];
      setFacing(track?.getSettings?.().facingMode ?? null);
      // câmera desligada pelo sistema (outro app, cabo, bloqueio de tela…) → interrompe sem perder as vistas
      track?.addEventListener('ended', () => {
        if (phaseRef.current === 'running' || phaseRef.current === 'starting') {
          session.current.interrupt();
          pool.current.clear();
          setPhase('interrupted');
        }
      });
      // o elemento de vídeo pode estar montando (retomada): espera um quadro de animação
      if (!video.current) await new Promise((r) => requestAnimationFrame(() => r(null)));
      const v = video.current;
      if (!v) throw Object.assign(new Error('prévia indisponível'), { name: 'AbortError' });
      v.srcObject = s;
      v.muted = true;
      v.playsInline = true;
      await v.play();
      session.current.interrupt(); // estabilidade sempre recomeça quando a câmera (re)abre
      setPhase('running');
    } catch (e) {
      stopCamera();
      setError(cameraErrorMessage(e));
      setPhase('error');
    }
  }, [mode, stopCamera]);

  // abre ao montar; desliga ao desmontar
  useEffect(() => {
    void startCamera();
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  // página em segundo plano: desliga a câmera (privacidade e comportamento do iOS) e pede para retomar
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && (phaseRef.current === 'running' || phaseRef.current === 'starting')) {
        stopCamera();
        session.current.interrupt();
        pool.current.clear();
        setPhase('interrupted');
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [stopCamera]);

  const finish = useCallback(() => {
    stopCamera();
    pool.current.clear();
    setLimits([...session.current.result.limitations]);
    setPhase('review');
  }, [stopCamera]);

  const drawOverlay = (det: FaceDetection | null, status: GateStatus) => {
    const c = overlay.current, v = video.current;
    if (!c || !v || !v.videoWidth) return;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(r.width * dpr)) {
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
    }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    if (!det) return;
    // mesmo mapeamento do object-fit: cover do vídeo
    const s = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
    const ox = (c.width - v.videoWidth * s) / 2, oy = (c.height - v.videoHeight * s) / 2;
    const k = det.width ? v.videoWidth / det.width : 1;
    const lm = det.landmarks;
    const col = status === 'ok' ? '255, 247, 236' : status === 'bad' ? '232, 176, 120' : '242, 214, 170';
    g.fillStyle = `rgba(${col}, 0.75)`;
    const rad = 1.3 * dpr;
    for (let i = 0; i < 468; i += 3) {
      g.beginPath();
      g.arc(ox + lm[i * 3] * k * s, oy + lm[i * 3 + 1] * k * s, rad, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = `rgba(${col}, 0.9)`;
    g.lineWidth = 1.4 * dpr;
    g.beginPath();
    FACE_OVAL.forEach((i, n) => {
      const x = ox + lm[i * 3] * k * s, y = oy + lm[i * 3 + 1] * k * s;
      if (n) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.closePath();
    g.stroke();
  };

  // laço de leitura
  useEffect(() => {
    if (phase !== 'running') return;
    let raf = 0;
    let stop = false;
    let last = 0;
    let lastQ = 0;
    let busy = false;
    let fid = 0;
    const loop = async (t: number) => {
      if (stop) return;
      const v = video.current;
      if (v && v.readyState >= 2 && v.videoWidth && t - last > 66 && !busy) {
        busy = true;
        last = t;
        try {
          // congela o quadro: detecção, qualidade e foto usam exatamente a mesma imagem
          const c = document.createElement('canvas');
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const g = c.getContext('2d', { willReadFrequently: true })!;
          g.drawImage(v, 0, 0);
          const det = await detectVideoFrame(c, t);
          if (stop) return;
          const pose = det ? estimatePose(det.landmarks, det.matrix) : null;
          const ses = session.current;
          const target = ses.target;
          // relatório completo do motor (luz, nitidez, expressão…) a cada ~250 ms, só perto do ângulo pedido
          let quality = null;
          if (det && pose && target && det.faceCount === 1 && t - lastQ > 240) {
            const w = ses.cfg.yawWindows[target];
            if (pose.yaw >= w.min - 4 && pose.yaw <= w.max + 4) {
              lastQ = t;
              const id = g.getImageData(0, 0, c.width, c.height);
              quality = assessQuality({ detection: det, pose, image: { width: id.width, height: id.height, data: id.data }, targetView: target });
            }
          }
          const f = ses.push({ frameId: ++fid, t, faceCount: det?.faceCount ?? 0, landmarks: det?.landmarks ?? null, pose, imageWidth: c.width, imageHeight: c.height, quality });
          if (f.candidate && det) pool.current.set(fid, { canvas: c, det });
          if (f.captured) {
            const pick = pool.current.get(f.captured.frameId);
            if (pick) {
              const shot: Shot = { view: f.captured.view, canvas: pick.canvas, detection: pick.det, score: f.captured.score, thumb: thumbOf(pick.canvas) };
              shots.current = { ...shots.current, [shot.view]: shot };
              setDone(shots.current);
              setFlash(shot.view);
              window.setTimeout(() => setFlash((x) => (x === shot.view ? null : x)), 900);
            }
            pool.current.clear();
          } else {
            const live = new Set(ses.liveCandidateIds);
            for (const k of pool.current.keys()) if (!live.has(k)) pool.current.delete(k);
          }
          setFb(f);
          drawOverlay(det, f.gates.position === 'ok' && f.gates.framing !== 'bad' ? 'ok' : f.gates.position === 'bad' ? 'bad' : 'warn');
          if (f.done) finish();
        } catch {
          /* quadro ignorado */
        } finally {
          busy = false;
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
  }, [phase]);

  const skip = () => {
    const lim = session.current.skip();
    if (!lim) return;
    pool.current.clear();
    setLimits([...session.current.result.limitations]);
    if (session.current.done) finish();
  };

  const finishEarly = () => {
    if (session.current.finishEarly()) finish();
  };

  const redo = () => {
    session.current = new ScanSession(configOverride());
    shots.current = {};
    pool.current.clear();
    setDone({});
    setLimits([]);
    setFb(null);
    void startCamera();
  };

  const resume = () => {
    void startCamera();
  };

  const applyScan = async () => {
    setPhase('processing');
    const order = session.current.cfg.order;
    const frames: CapturedFrame[] = order.flatMap((v) => {
      const sh = shots.current[v];
      return sh ? [{ view: sh.view, canvas: sh.canvas, score: sh.score, detection: sh.detection }] : [];
    });
    try {
      await onComplete(frames, session.current.result.limitations);
    } finally {
      onClose();
    }
  };

  const close = () => {
    stopCamera();
    onClose();
  };

  const order = session.current.cfg.order;
  const target = fb?.target ?? session.current.target;
  const captured = Object.keys(done).length;
  const progress = Math.min(1, (captured + (phase === 'running' ? fb?.hold ?? 0 : 0)) / order.length);
  const [l1, l2] = target ? TARGET_TEXT[mode][target] : ['Leitura concluída', ''];
  // seta na TELA: com espelho, a direita da pessoa aparece à direita; sem espelho (traseira), à esquerda
  const screenDir = fb && fb.turn !== 0 ? (mirrored ? fb.turn : -fb.turn) : 0;
  const hint = fb ? HINT_TEXT[mode][fb.hint] : null;
  const rearMissing = mode === 'pro' && facing === 'user';
  const R = 47;
  const C = 2 * Math.PI * R;

  return (
    <div className="scanner" role="dialog" aria-modal="true" aria-label="Leitura facial guiada" data-testid="face-scanner" data-mode={mode} data-phase={phase} data-target={target ?? ''} data-pose={fb?.pose ? `${fb.pose.yaw.toFixed(0)},${fb.pose.pitch.toFixed(0)},${fb.pose.roll.toFixed(0)}` : ''}>
      <header className="sc-top">
        <button className="sc-icon" onClick={close} aria-label="Fechar leitura" data-testid="scan-close"><IconX /></button>
        <Wordmark size={20} />
        <span className="sc-mode">{mode === 'self' ? 'Individual' : 'Profissional'}</span>
      </header>

      {(phase === 'running' || phase === 'starting') && (
        <>
          <div className="sc-head">
            <h2 className="sc-title" data-testid="scan-instruction">{l1} <strong>{l2}</strong></h2>
            {mode === 'pro' && target === 'frontal' && <p className="sc-tip">Aparelho na altura dos olhos da pessoa, a cerca de 1 m; fundo neutro e luz de frente.</p>}
            {rearMissing && <p className="sc-tip" data-testid="scan-rear-note">Câmera traseira não encontrada — usando a câmera disponível.</p>}
          </div>
          <div className="sc-stage">
            <div className={`sc-view ${flash ? 'flash' : ''}`}>
              <video ref={video} muted playsInline autoPlay data-testid="scan-video" style={{ transform: mirrored ? 'scaleX(-1)' : undefined }} />
              <canvas ref={overlay} className="sc-overlay" style={{ transform: mirrored ? 'scaleX(-1)' : undefined }} />
              {phase === 'starting' && <div className="sc-veil">Abrindo a câmera…</div>}
              {flash && <div className="sc-captured" aria-hidden="true"><IconCheck /></div>}
            </div>
            <svg className="sc-ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r={R} className="sc-ring-bg" />
              <circle cx="50" cy="50" r={R} className="sc-ring-fg" strokeDasharray={`${C * progress} ${C}`} transform="rotate(-90 50 50)" />
            </svg>
            {screenDir !== 0 && <div className={`sc-arrow ${screenDir > 0 ? 'right' : 'left'}`} data-testid="scan-arrow" data-dir={screenDir > 0 ? 'right' : 'left'} aria-hidden="true"><span /></div>}
          </div>
          <div className={`sc-status ${fb?.hint === 'hold' || fb?.hint === 'captured' ? 'on' : ''}`} role="status" aria-live="polite" data-testid="scan-hint" data-hint={fb?.hint ?? ''}>
            <IconCamera /> {phase === 'starting' ? 'Preparando a leitura…' : hint ?? 'Procurando o rosto…'}
          </div>
          <div className="sc-gates" data-testid="scan-gates">
            {([['position', 'Posição'], ['framing', 'Enquadramento'], ['quality', 'Qualidade']] as const).map(([k, label]) => (
              <span key={k} className={`sc-gate ${GATE_CLASS[fb?.gates[k] ?? 'pending']}`} data-testid={`scan-gate-${k}`}><i />{label}</span>
            ))}
          </div>
        </>
      )}

      {phase === 'interrupted' && (
        <div className="sc-msg" data-testid="scan-interrupted">
          <h2 className="sc-title">Leitura pausada</h2>
          <p>A câmera foi interrompida. As vistas já registradas foram mantidas ({captured} de {order.length}); a leitura continua de onde parou.</p>
          <div className="sc-actions">
            <button className="btn primary lg" onClick={resume} data-testid="scan-resume">Retomar leitura</button>
            {captured > 0 && session.current.result.captured.frontal && <button className="btn ghost" onClick={finishEarly}>Encerrar com {captured} vista{captured > 1 ? 's' : ''}</button>}
          </div>
        </div>
      )}

      {phase === 'error' && (
        <div className="sc-msg">
          <h2 className="sc-title">Não foi possível abrir a câmera</h2>
          <p className="notice bad" role="alert" data-testid="scan-error">{error}</p>
          <div className="sc-actions">
            <button className="btn primary" onClick={resume} data-testid="scan-retry">Tentar de novo</button>
            <button className="btn" onClick={() => { close(); onImport(); }} data-testid="scan-import"><IconUpload /> Importar fotos</button>
          </div>
        </div>
      )}

      {(phase === 'review' || phase === 'processing') && (
        <div className="sc-msg" data-testid="scan-review">
          <h2 className="sc-title">Leitura concluída</h2>
          <p>{captured} de {order.length} vistas registradas automaticamente. Confira e use a leitura — as imagens seguem para a análise no seu aparelho.</p>
          <div className="sc-review-grid">
            {order.map((v) => (
              <figure key={v} className="sc-review-item" data-state={done[v] ? 'done' : 'missing'}>
                {done[v] ? <img src={done[v]!.thumb} alt={`Vista registrada: ${VIEW_LABEL[v]}`} /> : <span className="sc-missing">—</span>}
                <figcaption>{SCAN_SHORT[v]}</figcaption>
              </figure>
            ))}
          </div>
          {limits.length > 0 && (
            <ul className="sc-limits small" data-testid="scan-limitations">
              {limits.map((l) => <li key={l.view}><strong>{VIEW_LABEL[l.view]}:</strong> não registrada — {l.reason}.</li>)}
            </ul>
          )}
          <div className="sc-actions">
            <button className="btn primary lg" onClick={applyScan} disabled={phase === 'processing' || !done.frontal} data-testid="scan-use">{phase === 'processing' ? 'Enviando para a análise…' : 'Usar esta leitura'}</button>
            <button className="btn ghost" onClick={redo} disabled={phase === 'processing'} data-testid="scan-redo">Refazer leitura</button>
          </div>
        </div>
      )}

      <footer className="sc-bottom">
        {phase === 'running' && (fb?.canSkip || (captured > 0 && done.frontal)) && (
          <div className="sc-extra">
            {fb?.canSkip && target && <button className="btn sm ghost" onClick={skip} data-testid="scan-skip">Seguir sem {SCAN_SHORT[target]}</button>}
            {done.frontal && <button className="btn sm ghost" onClick={finishEarly} data-testid="scan-finish-early">Encerrar com {captured} vista{captured > 1 ? 's' : ''}</button>}
          </div>
        )}
        <ol className="sc-steps" aria-label="Vistas da leitura">
          {order.map((v) => {
            const st = done[v] ? 'done' : limits.some((l) => l.view === v) ? 'skipped' : v === target && phase !== 'review' ? 'current' : 'todo';
            return (
              <li key={v} className="sc-step" data-state={st} data-testid={`scan-step-${v}`} aria-current={st === 'current' ? 'step' : undefined}>
                <span className="sc-dot">{st === 'done' ? <IconCheck /> : null}</span>
                <span className="sc-step-label">{SCAN_SHORT[v]}</span>
              </li>
            );
          })}
        </ol>
      </footer>
    </div>
  );
}

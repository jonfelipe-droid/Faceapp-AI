/**
 * Leitura facial guiada — scanner em TELA ÚNICA (sem rolagem), seguido da revisão das capturas.
 *  - modo "self" (captura pessoal): câmera FRONTAL; a prévia é espelhada só na apresentação;
 *  - modo "pro" (captura profissional): câmera TRASEIRA (preferencial), prévia sem espelho.
 *
 * Um único sistema: cada quadro vai ao detector de vídeo (MediaPipe, local) e à máquina de estados ScanSession
 * (core/capture/scanSession), que valida pose, centralização, estabilidade, luz, nitidez e expressão — as mesmas
 * verificações do motor (assessQuality) — e escolhe o melhor quadro de cada vista. Instruções, setas e os
 * indicadores Posição / Luz / Nitidez são o retrato direto dessas decisões; os desenhos sobre a câmera seguem os
 * pontos detectados (nada fica parado na tela além dos cantos de referência).
 *
 * Ao aceitar, as vistas seguem pelo MESMO caminho das outras capturas (onComplete → processCanvas →
 * analyzeView), no mesmo formato (CapturedFrame, imagem NÃO espelhada).
 *
 * Privacidade: quadros só na memória desta tela; candidatos descartados são liberados a cada quadro; nada é
 * gravado nem enviado; a câmera é desligada ao concluir, ao sair e quando a página vai para segundo plano.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { estimatePose, VIEW_LABEL } from '../../core/capture/pose';
import { assessQuality, type QualityReport } from '../../core/capture/quality';
import { ScanSession, type HintCode, type IndicatorState, type ScanConfig, type ScanFeedback, type ScanLimitation } from '../../core/capture/scanSession';
import { FACE_OVAL } from '../../core/landmarks/anatomy';
import type { FaceDetection, ViewId } from '../../core/types';
import { detectVideoFrame } from '../../core/vision/faceLandmarkerService';
import { fitCanvas } from '../../app/imageIO';
import { cameraErrorMessage, type CapturedFrame } from './CameraCapture';
import { BrandMark } from './BrandMark';
import { IconCheck, IconScan, IconUpload, IconX } from './Icons';

export type ScanMode = 'self' | 'pro';
type Phase = 'starting' | 'running' | 'interrupted' | 'error' | 'review' | 'processing';

/** Pontos da linha média do rosto (testa → queixo), na ordem. */
const MIDLINE = [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 164, 0, 11, 12, 13, 14, 15, 16, 17, 18, 200, 199, 175, 152];
const MID_DOTS = [10, 168, 1, 13, 152];

type Dir = 'right' | 'left';
/** Texto da orientação: [primeira linha, destaque]. Direita/esquerda são SEMPRE da pessoa (não da imagem). */
function instruction(mode: ScanMode, fb: ScanFeedback | null, target: ViewId | null): { l1: string; l2: string; note?: string } {
  const pro = mode === 'pro';
  if (!fb) return { l1: 'Preparando', l2: 'a leitura' };
  const side: Dir | null = fb.turn > 0 ? 'right' : fb.turn < 0 ? 'left' : null;
  const sideTxt = side === 'right' ? 'para a direita' : 'para a esquerda';
  const note = pro && side ? `${side === 'right' ? 'direita' : 'esquerda'} do paciente` : undefined;
  const map: Partial<Record<HintCode, { l1: string; l2: string; note?: string }>> = {
    noFace: pro ? { l1: 'Enquadre o rosto', l2: 'do paciente' } : { l1: 'Posicione seu rosto', l2: 'no enquadramento' },
    multipleFaces: { l1: 'Apenas uma pessoa', l2: 'no enquadramento' },
    tooFar: pro ? { l1: 'Aproxime', l2: 'o aparelho' } : { l1: 'Aproxime-se', l2: 'um pouco' },
    framing: { l1: 'Centralize', l2: pro ? 'o rosto' : 'seu rosto' },
    center: { l1: 'Centralize', l2: pro ? 'o rosto' : 'seu rosto' },
    turn: target === 'frontal' ? { l1: 'Olhe diretamente', l2: 'para a câmera' } : { l1: 'Gire lentamente', l2: sideTxt, note },
    turnBack: { l1: 'Volte um pouco', l2: sideTxt, note },
    lookUp: { l1: 'Levante levemente', l2: 'o rosto' },
    lookDown: { l1: 'Abaixe levemente', l2: 'o rosto' },
    straighten: { l1: 'Endireite', l2: 'a cabeça' },
    tooFast: { l1: 'Mais devagar', l2: 'mantenha a posição' },
    unstable: { l1: 'Rosto descoberto', l2: 'e aparelho firme' },
    dark: pro ? { l1: 'Mais luz', l2: 'de frente para o rosto' } : { l1: 'Procure mais luz', l2: 'de frente para você' },
    bright: { l1: 'Luz forte demais', l2: 'evite sol direto' },
    blur: pro ? { l1: 'Firme', l2: 'o aparelho' } : { l1: 'Segure firme', l2: 'o aparelho' },
    expression: { l1: 'Relaxe a expressão', l2: 'boca fechada' },
    hold: { l1: 'Mantenha', l2: 'a posição' },
    captured: { l1: 'Perfeito', l2: 'vista registrada' },
  };
  return map[fb.hint] ?? { l1: 'Leitura', l2: 'concluída' };
}

interface Props {
  mode: ScanMode;
  onComplete: (frames: CapturedFrame[], limitations: ScanLimitation[]) => Promise<void> | void;
  onImport: () => void;
  onClose: () => void;
}

interface Shot extends CapturedFrame {
  thumb: string;
  quality: QualityReport;
}

function thumbOf(c: HTMLCanvasElement, max: number): string {
  const k = Math.min(1, max / Math.max(c.width, c.height));
  return fitCanvas(c, Math.round(c.width * k), Math.round(c.height * k)).toDataURL('image/jpeg', 0.85);
}

/** Configuração de teste (somente local): window.__faceform.scanConfig — nunca vem de fora do aparelho. */
function configOverride(): Partial<ScanConfig> {
  return (window as unknown as { __faceform?: { scanConfig?: Partial<ScanConfig> } }).__faceform?.scanConfig ?? {};
}

/** Fração mínima da imagem que precisa ficar visível em cada eixo: com a câmera deitada (16:9) numa tela de
 *  celular em pé, o "cover" puro mostraria só ~30% da largura e um rosto próximo não caberia — nesses casos a
 *  prévia preenche o máximo possível sem cortar mais do que isso (faixas escuras acima/abaixo). */
const MIN_VISIBLE = 0.6;
/** Posição da prévia na tela e a área da imagem que fica visível (em pixels da imagem). */
function layoutOf(vw: number, vh: number, cw: number, ch: number) {
  const s = Math.min(Math.max(cw / vw, ch / vh), cw / (MIN_VISIBLE * vw), ch / (MIN_VISIBLE * vh));
  const left = (cw - vw * s) / 2, top = (ch - vh * s) / 2;
  const x = Math.max(0, -left / s), y = Math.max(0, -top / s);
  return { s, left, top, dw: vw * s, dh: vh * s, x, y, w: Math.min(vw, cw / s), h: Math.min(vh, ch / s) };
}

const IND_LABEL: Record<IndicatorState, string> = { waiting: 'aguardando', adjusting: 'ajustando', ok: 'aprovado' };
const QUALITY_TXT = { ok: 'Qualidade boa', warn: 'Com alertas', fail: 'Reprovada' } as const;

/** Ícone da instrução: cabeça com a trajetória do movimento (sentido na TELA). */
function MoveIcon({ dir, vdir }: { dir: Dir | null; vdir: 'up' | 'down' | null }) {
  return (
    <svg className="sc-move-icon" viewBox="0 0 48 48" aria-hidden="true" data-dir={dir ?? vdir ?? 'none'}>
      <path d="M24 9c-6 0-10 4.4-10 10.6 0 4.3 2 7.8 4.6 9.6v3.2c-3.8 1-7.6 3-9.6 6.6M24 9c6 0 10 4.4 10 10.6 0 4.3-2 7.8-4.6 9.6v3.2c3.8 1 7.6 3 9.6 6.6" />
      {dir && <path className="sc-move-arc" d={dir === 'right' ? 'M9 33c4 4.5 22 6 30-1m0 0-5.5-.6m5.5.6-1.8-5' : 'M39 33c-4 4.5-22 6-30-1m0 0 5.5-.6M9 32l1.8-5'} />}
      {!dir && vdir && <path className="sc-move-arc" d={vdir === 'up' ? 'M40 30c2-6 1-13-3-18m0 0 0 5.6m0-5.6-5.2 1.6' : 'M40 12c2 6 1 13-3 18m0 0 0-5.6m0 5.6-5.2-1.6'} />}
    </svg>
  );
}

export function FaceScanner({ mode, onComplete, onImport, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const session = useRef(new ScanSession(configOverride()));
  /** imagens dos candidatos ainda em disputa para a vista atual (as demais são liberadas) */
  const pool = useRef(new Map<number, { canvas: HTMLCanvasElement; det: FaceDetection }>());
  const shots = useRef<Partial<Record<ViewId, Shot>>>({});
  const lastDet = useRef<{ det: FaceDetection; t: number } | null>(null);
  const fbRef = useRef<ScanFeedback | null>(null);
  const [phase, setPhase] = useState<Phase>('starting');
  const [error, setError] = useState<string | null>(null);
  const [fb, setFb] = useState<ScanFeedback | null>(null);
  const [done, setDone] = useState<Partial<Record<ViewId, Shot>>>({});
  const [limits, setLimits] = useState<ScanLimitation[]>([]);
  const [facing, setFacing] = useState<string | null>(null);
  const [toast, setToast] = useState<ViewId | null>(null);
  const [help, setHelp] = useState(false);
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
      // câmera desligada pelo sistema (outro app, bloqueio de tela…) → pausa sem perder as vistas
      track?.addEventListener('ended', () => {
        if (phaseRef.current === 'running' || phaseRef.current === 'starting') {
          stopCamera();
          session.current.interrupt();
          pool.current.clear();
          lastDet.current = null;
          setPhase('interrupted');
        }
      });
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

  useEffect(() => {
    void startCamera();
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  // sem rolagem da página por trás do scanner
  useEffect(() => {
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prev;
    };
  }, []);

  // página em segundo plano: desliga a câmera (privacidade e comportamento do iOS) e pede para retomar
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && (phaseRef.current === 'running' || phaseRef.current === 'starting')) {
        stopCamera();
        session.current.interrupt();
        pool.current.clear();
        lastDet.current = null;
        setPhase('interrupted');
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [stopCamera]);

  const finish = useCallback(() => {
    stopCamera();
    pool.current.clear();
    lastDet.current = null;
    setHelp(false);
    setLimits([...session.current.result.limitations]);
    setPhase('review');
  }, [stopCamera]);

  // laço de leitura (detecção + decisões)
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
      const host = root.current;
      if (v && host && v.readyState >= 2 && v.videoWidth && t - last > 66 && !busy) {
        busy = true;
        last = t;
        try {
          // congela o quadro: detecção, qualidade e foto usam exatamente a mesma imagem (não espelhada)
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
          // relatório completo do motor (luz, nitidez, expressão…) a cada ~250 ms com um rosto no quadro
          let quality = null;
          if (det && pose && target && det.faceCount === 1 && t - lastQ > 240) {
            lastQ = t;
            const id = g.getImageData(0, 0, c.width, c.height);
            quality = assessQuality({ detection: det, pose, image: { width: id.width, height: id.height, data: id.data }, targetView: target });
          }
          const vis = layoutOf(c.width, c.height, host.clientWidth, host.clientHeight);
          const f = ses.push({ frameId: ++fid, t, faceCount: det?.faceCount ?? 0, landmarks: det?.landmarks ?? null, pose, imageWidth: c.width, imageHeight: c.height, quality, visible: { x: vis.x, y: vis.y, w: vis.w, h: vis.h } });
          lastDet.current = det && det.faceCount === 1 ? { det, t: performance.now() } : null;
          if (f.candidate && det) pool.current.set(fid, { canvas: c, det });
          if (f.captured) {
            const pick = pool.current.get(f.captured.frameId);
            const cand = ses.result.captured[f.captured.view];
            if (pick && cand) {
              const shot: Shot = { view: f.captured.view, canvas: pick.canvas, detection: pick.det, score: f.captured.score, thumb: thumbOf(pick.canvas, 640), quality: cand.quality };
              shots.current = { ...shots.current, [shot.view]: shot };
              setDone(shots.current);
              setToast(shot.view);
              window.setTimeout(() => setToast((x) => (x === shot.view ? null : x)), 1400);
            }
            pool.current.clear();
          } else {
            const live = new Set(ses.liveCandidateIds);
            for (const k of pool.current.keys()) if (!live.has(k)) pool.current.delete(k);
          }
          fbRef.current = f;
          setFb(f);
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

  // laço de desenho (60 fps): contorno, linha central, referências e seta acompanham os pontos detectados
  useEffect(() => {
    if (phase !== 'running') return;
    let raf = 0;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const c = overlay.current, v = video.current, host = root.current;
      if (!c || !v || !host || !v.videoWidth) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.round(host.clientWidth * dpr), H = Math.round(host.clientHeight * dpr);
      if (c.width !== W || c.height !== H) {
        c.width = W;
        c.height = H;
      }
      const lay = layoutOf(v.videoWidth, v.videoHeight, host.clientWidth, host.clientHeight);
      const st = `${lay.left.toFixed(1)}|${lay.top.toFixed(1)}|${lay.dw.toFixed(1)}|${lay.dh.toFixed(1)}`;
      if (v.dataset.lay !== st) {
        v.dataset.lay = st;
        Object.assign(v.style, { left: `${lay.left}px`, top: `${lay.top}px`, width: `${lay.dw}px`, height: `${lay.dh}px` });
        // cantos de referência no mesmo ponto que a leitura usa como centro (42% da altura visível)
        const vt = Math.max(0, lay.top), vh = Math.min(host.clientHeight, lay.dh);
        if (frame.current) frame.current.style.top = `${vt + vh * 0.42}px`;
      }
      const g = c.getContext('2d')!;
      g.clearRect(0, 0, W, H);
      const ld = lastDet.current;
      if (!ld || now - ld.t > 700) return;
      const det = ld.det;
      const k = det.width ? v.videoWidth / det.width : 1;
      const lm = det.landmarks;
      const P = (i: number): [number, number] => [(lm[i * 3] * k * lay.s + lay.left) * dpr, (lm[i * 3 + 1] * k * lay.s + lay.top) * dpr];
      const fbNow = fbRef.current;
      const okPos = fbNow?.indicators.position === 'ok';
      const champ = okPos ? 'rgba(255, 244, 228, 0.9)' : 'rgba(240, 210, 168, 0.85)';
      const blue = 'rgba(150, 205, 255, 0.95)';
      const glow = 'rgba(90, 170, 255, 0.9)';
      const faceW = Math.hypot(P(234)[0] - P(454)[0], P(234)[1] - P(454)[1]);
      const faceH = Math.hypot(P(10)[0] - P(152)[0], P(10)[1] - P(152)[1]);

      // contorno facial (mais marcado na linha do maxilar)
      const noseY = P(1)[1];
      g.lineWidth = 1.2 * dpr;
      g.strokeStyle = 'rgba(255, 244, 228, 0.35)';
      g.beginPath();
      FACE_OVAL.forEach((i, n) => (n ? g.lineTo(...P(i)) : g.moveTo(...P(i))));
      g.closePath();
      g.stroke();
      g.save();
      g.shadowColor = 'rgba(255, 220, 170, 0.8)';
      g.shadowBlur = 8 * dpr;
      g.strokeStyle = champ;
      g.lineWidth = 2 * dpr;
      g.beginPath();
      let open = false;
      for (const i of [...FACE_OVAL, FACE_OVAL[0]]) {
        const p = P(i);
        if (p[1] >= noseY) {
          if (open) g.lineTo(...p);
          else {
            g.moveTo(...p);
            open = true;
          }
        } else open = false;
      }
      g.stroke();
      g.restore();

      // referências discretas dos olhos (cantos e linha)
      g.strokeStyle = 'rgba(255, 244, 228, 0.55)';
      g.lineWidth = 1.2 * dpr;
      for (const [a, b] of [[33, 133], [362, 263]] as const) {
        const pa = P(a), pb = P(b);
        g.beginPath();
        g.moveTo(...pa);
        g.lineTo(...pb);
        g.stroke();
        for (const p of [pa, pb]) {
          g.beginPath();
          g.arc(p[0], p[1], 1.8 * dpr, 0, Math.PI * 2);
          g.fillStyle = 'rgba(255, 244, 228, 0.8)';
          g.fill();
        }
      }

      // linha central: segue a superfície do rosto (curva nas vistas giradas) e se prolonga com brilho
      const top = P(10), bot = P(152);
      const ax = (top[0] - bot[0]) / (faceH || 1), ay = (top[1] - bot[1]) / (faceH || 1);
      const ext = faceH * 0.16;
      g.save();
      g.lineCap = 'round';
      g.shadowColor = glow;
      g.shadowBlur = 14 * dpr;
      const grad = (x1: number, y1: number, x2: number, y2: number) => {
        const gr = g.createLinearGradient(x1, y1, x2, y2);
        gr.addColorStop(0, 'rgba(150, 205, 255, 0.85)');
        gr.addColorStop(1, 'rgba(150, 205, 255, 0)');
        return gr;
      };
      g.lineWidth = 1.6 * dpr;
      g.strokeStyle = grad(top[0], top[1], top[0] + ax * ext, top[1] + ay * ext);
      g.beginPath();
      g.moveTo(...top);
      g.lineTo(top[0] + ax * ext, top[1] + ay * ext);
      g.stroke();
      g.strokeStyle = grad(bot[0], bot[1], bot[0] - ax * ext, bot[1] - ay * ext);
      g.beginPath();
      g.moveTo(...bot);
      g.lineTo(bot[0] - ax * ext, bot[1] - ay * ext);
      g.stroke();
      g.strokeStyle = blue;
      g.lineWidth = 2 * dpr;
      g.beginPath();
      MIDLINE.forEach((i, n) => (n ? g.lineTo(...P(i)) : g.moveTo(...P(i))));
      g.stroke();
      for (const i of MID_DOTS) {
        const p = P(i);
        g.beginPath();
        g.arc(p[0], p[1], 3.2 * dpr, 0, Math.PI * 2);
        g.fillStyle = 'rgba(235, 246, 255, 0.95)';
        g.fill();
      }
      g.restore();

      // seta do movimento — em coordenadas da IMAGEM: girar para a direita da pessoa = −x na imagem;
      // o espelhamento da prévia (modo pessoal) é aplicado por CSS ao canvas inteiro.
      const turn = fbNow?.turn ?? 0;
      const vturn = fbNow?.vturn ?? 0;
      const hint = fbNow?.hint;
      const phaseT = reduced ? 0.7 : (now % 1700) / 1700;
      const cx = (P(234)[0] + P(454)[0]) / 2;
      if ((hint === 'turn' || hint === 'turnBack') && turn !== 0) {
        // órbita em torno da cabeça: metade da frente nítida, metade de trás esmaecida (profundidade)
        const cy = (P(1)[1] + P(13)[1]) / 2 + faceH * 0.08;
        const rx = Math.min(Math.max(faceW, faceH * 0.6) * 0.7, W * 0.44), ry = rx * 0.2;
        const at = (th: number): [number, number] => [cx + rx * Math.cos(th), cy + ry * Math.sin(th)];
        g.save();
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(150, 205, 255, 0.22)';
        g.lineWidth = 2 * dpr;
        g.setLineDash([4 * dpr, 6 * dpr]);
        g.beginPath();
        for (let th = Math.PI; th <= 2 * Math.PI + 0.001; th += 0.05) (th === Math.PI ? g.moveTo(...at(th)) : g.lineTo(...at(th)));
        g.stroke();
        g.setLineDash([]);
        // −x na imagem = θ crescendo pela frente (0 → π)
        const imgDir = turn > 0 ? -1 : 1;
        const a0 = imgDir < 0 ? 0.08 * Math.PI : 0.92 * Math.PI;
        const a1 = imgDir < 0 ? 0.92 * Math.PI : 0.08 * Math.PI;
        const head = a0 + (a1 - a0) * (0.35 + 0.65 * phaseT);
        const tail = a0;
        g.shadowColor = glow;
        g.shadowBlur = 16 * dpr;
        g.strokeStyle = blue;
        g.lineWidth = 5 * dpr;
        g.beginPath();
        const steps = 40;
        for (let s = 0; s <= steps; s++) {
          const th = tail + ((head - tail) * s) / steps;
          if (s) g.lineTo(...at(th));
          else g.moveTo(...at(th));
        }
        g.stroke();
        // ponta da seta, tangente à órbita
        const [hx, hy] = at(head);
        const d = Math.sign(a1 - a0);
        const tx = -rx * Math.sin(head) * d, ty = ry * Math.cos(head) * d;
        const tl = Math.hypot(tx, ty) || 1;
        const ux = tx / tl, uy = ty / tl;
        const L = 18 * dpr;
        g.fillStyle = 'rgba(200, 230, 255, 0.98)';
        g.beginPath();
        g.moveTo(hx + ux * L * 0.6, hy + uy * L * 0.6);
        g.lineTo(hx - ux * L * 0.6 - uy * L * 0.55, hy - uy * L * 0.6 + ux * L * 0.55);
        g.lineTo(hx - ux * L * 0.6 + uy * L * 0.55, hy - uy * L * 0.6 - ux * L * 0.55);
        g.closePath();
        g.fill();
        g.restore();
      } else if ((hint === 'lookUp' || hint === 'lookDown') && vturn !== 0) {
        // arco vertical ao lado do rosto, no sentido do movimento
        const x = cx + faceW * 0.78;
        const cy = (top[1] + bot[1]) / 2;
        const ry = faceH * 0.42, rx = faceW * 0.16;
        const at = (th: number): [number, number] => [x + rx * Math.cos(th), cy + ry * Math.sin(th)];
        const a0 = vturn > 0 ? 0.42 * Math.PI : -0.42 * Math.PI;
        const a1 = -a0;
        const head = a0 + (a1 - a0) * (0.35 + 0.65 * phaseT);
        g.save();
        g.lineCap = 'round';
        g.shadowColor = glow;
        g.shadowBlur = 16 * dpr;
        g.strokeStyle = blue;
        g.lineWidth = 5 * dpr;
        g.beginPath();
        for (let s = 0; s <= 30; s++) {
          const th = a0 + ((head - a0) * s) / 30;
          if (s) g.lineTo(...at(th));
          else g.moveTo(...at(th));
        }
        g.stroke();
        const [hx, hy] = at(head);
        const d = Math.sign(a1 - a0);
        const tx = -rx * Math.sin(head) * d, ty = ry * Math.cos(head) * d;
        const tl = Math.hypot(tx, ty) || 1;
        const ux = tx / tl, uy = ty / tl;
        const L = 18 * dpr;
        g.fillStyle = 'rgba(200, 230, 255, 0.98)';
        g.beginPath();
        g.moveTo(hx + ux * L * 0.6, hy + uy * L * 0.6);
        g.lineTo(hx - ux * L * 0.6 - uy * L * 0.55, hy - uy * L * 0.6 + ux * L * 0.55);
        g.lineTo(hx - ux * L * 0.6 + uy * L * 0.55, hy - uy * L * 0.6 - ux * L * 0.55);
        g.closePath();
        g.fill();
        g.restore();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const skip = () => {
    const lim = session.current.skip();
    if (!lim) return;
    pool.current.clear();
    setHelp(false);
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
    fbRef.current = null;
    setDone({});
    setLimits([]);
    setFb(null);
    void startCamera();
  };

  const accept = async () => {
    setPhase('processing');
    const frames: CapturedFrame[] = session.current.cfg.order.flatMap((v) => {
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
  const ins = instruction(mode, fb, target);
  // sentido na TELA: com espelho a direita da pessoa aparece à direita; sem espelho (traseira), à esquerda
  const personDir: Dir | null = fb && (fb.hint === 'turn' || fb.hint === 'turnBack') && fb.turn !== 0 ? (fb.turn > 0 ? 'right' : 'left') : null;
  const screenDir: Dir | null = personDir ? (mirrored ? personDir : personDir === 'right' ? 'left' : 'right') : null;
  const vdir = fb && (fb.hint === 'lookUp' || fb.hint === 'lookDown') ? (fb.vturn > 0 ? 'up' : 'down') : null;
  const ind = fb?.indicators ?? { position: 'waiting', light: 'waiting', sharpness: 'waiting' };
  const rearMissing = mode === 'pro' && facing === 'user';
  const live = phase === 'running' || phase === 'starting';
  const frontalShot = done.frontal;

  return (
    <div
      ref={root}
      className={`scanner sc-${phase}`}
      role="dialog"
      aria-modal="true"
      aria-label="Leitura facial guiada"
      data-testid="face-scanner"
      data-mode={mode}
      data-phase={phase}
      data-target={target ?? ''}
      data-hint={fb?.hint ?? ''}
      data-pose={fb?.pose ? `${fb.pose.yaw.toFixed(0)},${fb.pose.pitch.toFixed(0)},${fb.pose.roll.toFixed(0)}` : ''}
    >
      {live && (
        <>
          <div className="sc-cam" aria-hidden="true">
            <video ref={video} className="sc-video" muted playsInline autoPlay data-testid="scan-video" style={{ transform: mirrored ? 'scaleX(-1)' : undefined }} />
          </div>
          <canvas ref={overlay} className="sc-overlay" data-testid="scan-overlay" style={{ transform: mirrored ? 'scaleX(-1)' : undefined }} />
          <div className="sc-shade" aria-hidden="true" />
          <div ref={frame} className={`sc-frame ${ind.position === 'ok' ? 'ok' : ''}`} aria-hidden="true"><i /><i /><i /><i /></div>
          {toast && <div className="sc-flash" aria-hidden="true" />}

          <header className="sc-bar">
            <button className="sc-round" onClick={close} aria-label="Voltar" data-testid="scan-close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" /></svg></button>
            <span className="sc-mark" aria-hidden="true"><BrandMark size={30} /></span>
            <button className="sc-round" onClick={() => setHelp(true)} aria-label="Ajuda" data-testid="scan-help">?</button>
          </header>

          {phase === 'starting' && <div className="sc-starting">Abrindo a câmera…</div>}

          <div className="sc-dock">
            {toast && <div className="sc-toast" role="status" data-testid="scan-toast"><IconCheck /> {VIEW_LABEL[toast]} registrada</div>}
            <div className="sc-instruction" aria-live="polite" data-testid="scan-instruction" key={`${ins.l1}|${ins.l2}`}>
              <MoveIcon dir={screenDir} vdir={vdir} />
              <p>
                <span>{ins.l1}</span>
                <strong>{ins.l2}</strong>
                {ins.note && <small>{ins.note}</small>}
              </p>
            </div>
            {screenDir && <span className="sr-only" data-testid="scan-arrow" data-dir={screenDir} />}
            {vdir && <span className="sr-only" data-testid="scan-varrow" data-dir={vdir} />}
            {rearMissing && <p className="sc-note" data-testid="scan-rear-note">Câmera traseira não encontrada — usando a câmera disponível.</p>}
            <div className="sc-inds" data-testid="scan-gates">
              {([['position', 'Posição'], ['light', 'Luz'], ['sharpness', 'Nitidez']] as const).map(([k, label]) => (
                <span key={k} className="sc-ind" data-state={ind[k]} data-testid={`scan-ind-${k}`} aria-label={`${label}: ${IND_LABEL[ind[k]]}`}>
                  <i aria-hidden="true">{ind[k] === 'ok' && <IconCheck />}</i>
                  {label}
                </span>
              ))}
            </div>
            <div className="sc-auto" data-testid="scan-hint" data-hint={fb?.hint ?? ''}>
              <span className="sc-auto-fill" style={{ transform: `scaleX(${fb?.hint === 'hold' ? fb.hold : 0})` }} aria-hidden="true" />
              <IconScan />
              <span>{fb?.hint === 'hold' ? 'Capturando automaticamente…' : 'A captura acontece automaticamente'}</span>
              <span className="sc-dots" aria-label={`${captured} de ${order.length} posições registradas`} data-testid="scan-progress" data-count={captured}>
                {order.map((v) => <i key={v} data-state={done[v] ? 'done' : limits.some((l) => l.view === v) ? 'skipped' : v === target ? 'current' : 'todo'} data-testid={`scan-step-${v}`} />)}
              </span>
            </div>
            {fb?.canSkip && target && <button className="sc-link" onClick={skip} data-testid="scan-skip">Não está conseguindo? Pular esta posição</button>}
          </div>

          {help && (
            <div className="sc-sheet-wrap" onClick={(e) => e.target === e.currentTarget && setHelp(false)}>
              <div className="sc-sheet" role="dialog" aria-label="Ajuda da leitura" data-testid="scan-help-sheet">
                <h3>Como funciona a leitura</h3>
                <ul>
                  <li>Ambiente bem iluminado, com a luz de frente{mode === 'pro' ? ' para o rosto do paciente' : ''}.</li>
                  <li>{mode === 'pro' ? 'Aparelho na altura dos olhos do paciente, a cerca de 1 m.' : 'Celular na altura dos olhos, a cerca de um braço de distância.'}</li>
                  <li>Expressão neutra, boca fechada; sem óculos; cabelo longe da testa e das orelhas.</li>
                  <li>Siga a seta devagar. As fotos são feitas sozinhas quando posição, luz e nitidez estão certas.</li>
                </ul>
                <div className="sc-sheet-actions">
                  {fb?.canSkip && <button className="btn" onClick={skip}>Pular esta posição</button>}
                  {frontalShot && <button className="btn" onClick={finishEarly} data-testid="scan-finish-early">Encerrar com {captured} {captured > 1 ? 'vistas' : 'vista'}</button>}
                  <button className="btn" onClick={() => { close(); onImport(); }}><IconUpload /> Importar fotos</button>
                  <button className="btn primary" onClick={() => setHelp(false)} data-testid="scan-help-close">Continuar leitura</button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {phase === 'interrupted' && (
        <div className="sc-panel" data-testid="scan-interrupted">
          <span className="sc-panel-mark"><BrandMark size={36} /></span>
          <h2>Leitura pausada</h2>
          <p>A câmera foi interrompida. As posições já registradas foram mantidas ({captured} de {order.length}); a leitura continua de onde parou.</p>
          <div className="sc-panel-actions">
            <button className="btn primary lg" onClick={() => void startCamera()} data-testid="scan-resume">Retomar leitura</button>
            {frontalShot && <button className="btn ghost" onClick={finishEarly}>Encerrar com {captured} {captured > 1 ? 'vistas' : 'vista'}</button>}
            <button className="btn ghost" onClick={close}>Sair</button>
          </div>
        </div>
      )}

      {phase === 'error' && (
        <div className="sc-panel">
          <span className="sc-panel-mark"><BrandMark size={36} /></span>
          <h2>Não foi possível abrir a câmera</h2>
          <p className="notice bad" role="alert" data-testid="scan-error">{error}</p>
          <div className="sc-panel-actions">
            <button className="btn primary lg" onClick={() => void startCamera()} data-testid="scan-retry">Tentar de novo</button>
            <button className="btn" onClick={() => { close(); onImport(); }} data-testid="scan-import"><IconUpload /> Importar fotos</button>
            <button className="btn ghost" onClick={close}><IconX /> Sair</button>
          </div>
        </div>
      )}

      {(phase === 'review' || phase === 'processing') && (
        <div className="sc-review" data-testid="scan-review">
          <header className="sc-review-head">
            <span className="sc-panel-mark"><BrandMark size={32} /></span>
            <h2>Leitura concluída</h2>
            <p>{captured} de {order.length} posições registradas automaticamente. Confira as fotos antes de seguir.</p>
          </header>
          <div className="sc-review-grid">
            {(['frontal', 'obliqueRight', 'obliqueLeft', 'profileRight', 'profileLeft'] as ViewId[]).map((v) => {
              const sh = done[v];
              const lim = limits.find((l) => l.view === v);
              return (
                <figure key={v} className={`sc-rv ${v === 'frontal' ? 'main' : ''}`} data-state={sh ? 'done' : 'missing'} data-testid={`scan-review-${v}`}>
                  {sh && <img src={sh.thumb} alt={`Foto capturada: ${VIEW_LABEL[v]}`} />}
                  <figcaption>
                    <strong>{VIEW_LABEL[v].replace(' (~45°)', '')}</strong>
                    {sh ? (
                      <span className={`sc-q ${sh.quality.overall}`} data-testid={`scan-quality-${v}`}><i />{QUALITY_TXT[sh.quality.overall]}</span>
                    ) : (
                      <span className="sc-q none" title={lim?.reason}>não registrada</span>
                    )}
                  </figcaption>
                </figure>
              );
            })}
          </div>
          {limits.length > 0 && <p className="sc-review-note" data-testid="scan-limitations">Posições não registradas: {limits.map((l) => VIEW_LABEL[l.view].replace(' (~45°)', '')).join(', ')}. A análise usa as vistas disponíveis; você pode completar depois.</p>}
          <div className="sc-review-actions">
            <button className="btn ghost lg" onClick={redo} disabled={phase === 'processing'} data-testid="scan-redo">Refazer leitura</button>
            <button className="btn primary lg" onClick={accept} disabled={phase === 'processing' || !frontalShot} data-testid="scan-accept" aria-busy={phase === 'processing'}>{phase === 'processing' ? 'Enviando para a análise…' : 'Aceitar e continuar'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

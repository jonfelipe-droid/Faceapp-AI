/**
 * Serviço de detecção facial 100% local (MediaPipe Face Landmarker em WebAssembly).
 * Modelo e runtime são servidos pelo próprio app (public/models, public/mediapipe/wasm).
 *
 * Inclui TTA (test-time augmentation): a mesma imagem é analisada com pequenas transformações
 * (espelhamento com remapeamento simétrico, rotações, margem). Os landmarks são combinados por
 * mediana e a dispersão entre passagens vira uma estimativa de INCERTEZA por ponto.
 */
import { FaceLandmarker, FilesetResolver, type FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import { MIRROR_MAP } from '../landmarks/canonicalMesh';
import { LANDMARK_COUNT, type FaceDetection } from '../types';

export type Delegate = 'GPU' | 'CPU';
type Mode = 'IMAGE' | 'VIDEO';

export interface VisionRuntimeInfo {
  delegate: Delegate | null;
  initMs: number;
  error: string | null;
}

const runtime: VisionRuntimeInfo = { delegate: null, initMs: 0, error: null };
const instances: Partial<Record<Mode, Promise<FaceLandmarker>>> = {};
let filesetPromise: Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>> | null = null;

function assetUrl(path: string): string {
  const base = import.meta.env?.BASE_URL ?? '/';
  return new URL(base + path, window.location.href).toString();
}

function preferredDelegate(): Delegate {
  try {
    const q = new URLSearchParams(window.location.search).get('delegate');
    if (q === 'cpu' || q === 'CPU') return 'CPU';
    if (q === 'gpu' || q === 'GPU') return 'GPU';
  } catch {
    /* ignore */
  }
  return 'GPU';
}

async function create(mode: Mode): Promise<FaceLandmarker> {
  const t0 = performance.now();
  filesetPromise ??= FilesetResolver.forVisionTasks(assetUrl('mediapipe/wasm'));
  const fileset = await filesetPromise;
  const order: Delegate[] = preferredDelegate() === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];
  let lastErr: unknown = null;
  for (const delegate of order) {
    try {
      const fl = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: assetUrl('models/face_landmarker.task'), delegate },
        runningMode: mode,
        numFaces: 2, // usado APENAS para recusar imagens com mais de uma pessoa
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      runtime.delegate = delegate;
      runtime.initMs = performance.now() - t0;
      runtime.error = null;
      return fl;
    } catch (e) {
      lastErr = e;
    }
  }
  runtime.error = String(lastErr);
  throw new Error(`Não foi possível iniciar o modelo facial local: ${String(lastErr)}`);
}

export function getFaceLandmarker(mode: Mode): Promise<FaceLandmarker> {
  if (!instances[mode]) {
    instances[mode] = create(mode).catch((e) => {
      delete instances[mode];
      throw e;
    });
  }
  return instances[mode]!;
}

export function getVisionRuntimeInfo(): VisionRuntimeInfo {
  return { ...runtime };
}

type Drawable = HTMLCanvasElement | HTMLImageElement | ImageBitmap | HTMLVideoElement | OffscreenCanvas;

interface PassResult {
  faceCount: number;
  lm: Float64Array | null;
  blendshapes: Record<string, number>;
  matrix: number[] | null;
}

function toPass(res: FaceLandmarkerResult, w: number, h: number): PassResult {
  const faceCount = res.faceLandmarks.length;
  if (!faceCount) return { faceCount: 0, lm: null, blendshapes: {}, matrix: null };
  // Se houver mais de um rosto, escolhe o maior (apenas para informar; o app recusa a imagem)
  let idx = 0;
  if (faceCount > 1) {
    let best = -1;
    res.faceLandmarks.forEach((f, i) => {
      const xs = f.map((p) => p.x);
      const ys = f.map((p) => p.y);
      const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      if (area > best) {
        best = area;
        idx = i;
      }
    });
  }
  const src = res.faceLandmarks[idx];
  const lm = new Float64Array(LANDMARK_COUNT * 3);
  for (let i = 0; i < LANDMARK_COUNT && i < src.length; i++) {
    lm[i * 3] = src[i].x * w;
    lm[i * 3 + 1] = src[i].y * h;
    lm[i * 3 + 2] = src[i].z * w;
  }
  const blendshapes: Record<string, number> = {};
  for (const c of res.faceBlendshapes?.[idx]?.categories ?? []) blendshapes[c.categoryName] = c.score;
  const m = res.facialTransformationMatrixes?.[idx]?.data;
  return { faceCount, lm, blendshapes, matrix: m ? Array.from(m) : null };
}

function sizeOf(img: Drawable): { w: number; h: number } {
  if ('videoWidth' in img) return { w: img.videoWidth, h: img.videoHeight };
  if ('naturalWidth' in img) return { w: img.naturalWidth, h: img.naturalHeight };
  return { w: img.width, h: img.height };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  return c;
}

/** Transformações de TTA. map(x,y) converte coordenadas da imagem transformada de volta à original. */
interface Aug {
  name: string;
  render(img: Drawable, w: number, h: number): HTMLCanvasElement;
  unmap(lm: Float64Array, w: number, h: number): Float64Array;
}

const flipAug: Aug = {
  name: 'flip',
  render(img, w, h) {
    const c = makeCanvas(w, h);
    const g = c.getContext('2d')!;
    g.translate(w, 0);
    g.scale(-1, 1);
    g.drawImage(img as CanvasImageSource, 0, 0, w, h);
    return c;
  },
  unmap(lm, w) {
    const out = new Float64Array(lm.length);
    for (let j = 0; j < LANDMARK_COUNT; j++) {
      const o = MIRROR_MAP[j];
      out[o * 3] = w - lm[j * 3];
      out[o * 3 + 1] = lm[j * 3 + 1];
      out[o * 3 + 2] = lm[j * 3 + 2];
    }
    return out;
  },
};

function rotAug(degrees: number): Aug {
  const a = (degrees * Math.PI) / 180;
  return {
    name: `rot${degrees}`,
    render(img, w, h) {
      const c = makeCanvas(w, h);
      const g = c.getContext('2d')!;
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      g.translate(w / 2, h / 2);
      g.rotate(a);
      g.drawImage(img as CanvasImageSource, -w / 2, -h / 2, w, h);
      return c;
    },
    unmap(lm, w, h) {
      const out = new Float64Array(lm.length);
      const cos = Math.cos(-a);
      const sin = Math.sin(-a);
      for (let i = 0; i < LANDMARK_COUNT; i++) {
        const x = lm[i * 3] - w / 2;
        const y = lm[i * 3 + 1] - h / 2;
        out[i * 3] = x * cos - y * sin + w / 2;
        out[i * 3 + 1] = x * sin + y * cos + h / 2;
        out[i * 3 + 2] = lm[i * 3 + 2];
      }
      return out;
    },
  };
}

const padAug: Aug = {
  name: 'pad',
  render(img, w, h) {
    const p = 0.15;
    const c = makeCanvas(w * (1 + 2 * p), h * (1 + 2 * p));
    const g = c.getContext('2d')!;
    g.fillStyle = '#808080';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img as CanvasImageSource, Math.round(w * p), Math.round(h * p), w, h);
    return c;
  },
  unmap(lm, w, h) {
    const p = 0.15;
    const out = new Float64Array(lm.length);
    // x,y,z já estão em pixels da imagem com margem: basta remover o deslocamento
    for (let i = 0; i < LANDMARK_COUNT; i++) {
      out[i * 3] = lm[i * 3] - Math.round(w * p);
      out[i * 3 + 1] = lm[i * 3 + 1] - Math.round(h * p);
      out[i * 3 + 2] = lm[i * 3 + 2];
    }
    return out;
  },
};

export const TTA_AUGMENTATIONS: Aug[] = [flipAug, rotAug(4), rotAug(-4), padAug];

export interface DetectOptions {
  tta?: boolean;
}

/** Detecta landmarks numa imagem estática (com TTA opcional). Retorna null se nenhum rosto. */
export async function detectImage(img: Drawable, opts: DetectOptions = {}): Promise<FaceDetection | null> {
  const fl = await getFaceLandmarker('IMAGE');
  const { w, h } = sizeOf(img);
  const base = toPass(fl.detect(img as HTMLCanvasElement), w, h);
  if (!base.lm) return null;
  const passes: Float64Array[] = [base.lm];
  if (opts.tta && base.faceCount === 1) {
    for (const aug of TTA_AUGMENTATIONS) {
      const canvas = aug.render(img, w, h);
      const r = toPass(fl.detect(canvas), canvas.width, canvas.height);
      if (r.lm && r.faceCount === 1) {
        const back = aug.unmap(r.lm, w, h);
        // descarta passagens grosseiramente divergentes (falha de detecção)
        if (meanPointDistance(back, base.lm) < 0.08 * faceScale(base.lm)) passes.push(back);
      }
    }
  }
  const { combined, uncertainty } = combinePasses(passes);
  return {
    faceCount: base.faceCount,
    landmarks: combined,
    uncertainty: passes.length > 1 ? uncertainty : null,
    blendshapes: base.blendshapes,
    matrix: base.matrix,
    width: w,
    height: h,
    passes: passes.length,
  };
}

let lastVideoTs = 0;

/**
 * Detecção leve para quadros de vídeo (sem TTA). O modo VIDEO do MediaPipe exige timestamps
 * estritamente crescentes; como a instância é compartilhada (câmera ao vivo e vídeo enviado),
 * o serviço garante a monotonicidade.
 */
export async function detectVideoFrame(video: HTMLVideoElement | HTMLCanvasElement, timestampMs: number): Promise<FaceDetection | null> {
  const fl = await getFaceLandmarker('VIDEO');
  const { w, h } = sizeOf(video);
  if (!w || !h) return null;
  const ts = Math.max(timestampMs, lastVideoTs + 1);
  lastVideoTs = ts;
  const r = toPass(fl.detectForVideo(video, ts), w, h);
  if (!r.lm) return null;
  return {
    faceCount: r.faceCount,
    landmarks: r.lm,
    uncertainty: null,
    blendshapes: r.blendshapes,
    matrix: r.matrix,
    width: w,
    height: h,
    passes: 1,
  };
}

export function faceScale(lm: Float64Array): number {
  // distância entre cantos externos dos olhos (33, 263) como escala robusta
  return Math.hypot(lm[33 * 3] - lm[263 * 3], lm[33 * 3 + 1] - lm[263 * 3 + 1]) || 1;
}

function meanPointDistance(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < LANDMARK_COUNT; i++) s += Math.hypot(a[i * 3] - b[i * 3], a[i * 3 + 1] - b[i * 3 + 1]);
  return s / LANDMARK_COUNT;
}

/** Combina passagens por mediana coordenada a coordenada; incerteza = desvio-padrão radial (px). */
export function combinePasses(passes: Float64Array[]): { combined: Float64Array; uncertainty: Float64Array } {
  const combined = new Float64Array(LANDMARK_COUNT * 3);
  const uncertainty = new Float64Array(LANDMARK_COUNT);
  const n = passes.length;
  const tmp = new Array<number>(n);
  for (let i = 0; i < LANDMARK_COUNT * 3; i++) {
    for (let k = 0; k < n; k++) tmp[k] = passes[k][i];
    tmp.sort((a, b) => a - b);
    combined[i] = n % 2 ? tmp[n >> 1] : (tmp[n / 2 - 1] + tmp[n / 2]) / 2;
  }
  if (n > 1) {
    for (let i = 0; i < LANDMARK_COUNT; i++) {
      let s = 0;
      for (let k = 0; k < n; k++) {
        s += (passes[k][i * 3] - combined[i * 3]) ** 2 + (passes[k][i * 3 + 1] - combined[i * 3 + 1]) ** 2;
      }
      uncertainty[i] = Math.sqrt(s / (n - 1));
    }
  }
  return { combined, uncertainty };
}

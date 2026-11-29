// Harness de calibração (somente dev, não entra no build de produção).
import { detectImage, getVisionRuntimeInfo } from '../src/core/vision/faceLandmarkerService';

async function load(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

(window as unknown as Record<string, unknown>).harness = {
  async detect(url: string, tta = false) {
    const img = await load(url);
    const t0 = performance.now();
    const d = await detectImage(img, { tta });
    const ms = performance.now() - t0;
    if (!d) return { none: true, ms, runtime: getVisionRuntimeInfo() };
    return {
      ms,
      runtime: getVisionRuntimeInfo(),
      faceCount: d.faceCount,
      width: d.width,
      height: d.height,
      passes: d.passes,
      landmarks: Array.from(d.landmarks),
      uncertainty: d.uncertainty ? Array.from(d.uncertainty) : null,
      blendshapes: d.blendshapes,
      matrix: d.matrix,
    };
  },
};
(window as unknown as Record<string, unknown>).harnessReady = true;

// ---- Vistas sintéticas com rotação conhecida (ground truth para calibrar pose) ----
import * as THREE from 'three';
import { FACE_TRIANGLES } from '../src/core/landmarks/canonicalMesh';
import { eulerFromRotation, rotationFromMat4 } from '../src/core/geometry/matrix';

async function renderRotated(url: string, yawDeg: number, pitchDeg = 0, rollDeg = 0, size = 720, zScale = 1, w = size, h = size) {
  const img = await load(url);
  const d = await detectImage(img, { tta: false });
  if (!d) throw new Error('no face');
  const W = d.width, H = d.height, lm = d.landmarks;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < 468; i++) { cx += lm[i * 3] / 468; cy += lm[i * 3 + 1] / 468; cz += lm[i * 3 + 2] / 468; }
  const pos = new Float32Array(468 * 3), uv = new Float32Array(468 * 2);
  for (let i = 0; i < 468; i++) {
    pos[i * 3] = lm[i * 3] - cx; pos[i * 3 + 1] = -(lm[i * 3 + 1] - cy); pos[i * 3 + 2] = -(lm[i * 3 + 2] - cz) * zScale;
    uv[i * 2] = lm[i * 3] / W; uv[i * 2 + 1] = 1 - lm[i * 3 + 1] / H;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(FACE_TRIANGLES), 1));
  const tex = new THREE.Texture(img); tex.needsUpdate = true; tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  mesh.rotation.order = 'YXZ';
  mesh.rotation.set((pitchDeg * Math.PI) / 180, (yawDeg * Math.PI) / 180, (rollDeg * Math.PI) / 180);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9a9a9a); scene.add(mesh);
  const faceH = Math.max(...Array.from({ length: 468 }, (_, i) => pos[i * 3 + 1])) - Math.min(...Array.from({ length: 468 }, (_, i) => pos[i * 3 + 1]));
  const half = faceH * 0.9;
  const asp = w / h;
  const cam = new THREE.OrthographicCamera(-half * asp, half * asp, half, -half, -5000, 5000); cam.position.z = 1000;
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const r = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: true });
  r.render(scene, cam);
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  out.getContext('2d')!.drawImage(canvas, 0, 0);
  r.dispose();
  return out;
}

(window as unknown as Record<string, unknown>).harnessRot = {
  async poseAt(url: string, yaw: number, pitch = 0, roll = 0, zScale = 1) {
    const c = await renderRotated(url, yaw, pitch, roll, 720, zScale);
    const d = await detectImage(c, { tta: false });
    if (!d) return { yaw, none: true };
    const R = rotationFromMat4(d.matrix!);
    // geometria: nariz (1) relativo aos contornos 234/454
    const lm = d.landmarks;
    const nx = lm[1 * 3], l = lm[234 * 3], rr = lm[454 * 3];
    return { yaw, pitch, roll, euler: eulerFromRotation(R), R, noseRel: (nx - l) / (rr - l), dataUrl: yaw === 30 && pitch === 0 && roll === 0 ? c.toDataURL('image/jpeg', 0.8) : null };
  },
};

function toB64(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function canvasRGBA(c: HTMLCanvasElement | HTMLImageElement): { w: number; h: number; b64: string } {
  const w = 'naturalWidth' in c ? c.naturalWidth : c.width, h = 'naturalHeight' in c ? c.naturalHeight : c.height;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d')!; g.drawImage(c, 0, 0);
  return { w, h, b64: toB64(new Uint8Array(g.getImageData(0, 0, w, h).data.buffer)) };
}
(window as unknown as Record<string, unknown>).harnessGen = {
  /** imagem decodificada (RGBA) + detecção com TTA */
  async fixture(url: string) {
    const img = await load(url);
    const d = await detectImage(img, { tta: true });
    return { rgba: canvasRGBA(img), det: d && { ...d, landmarks: Array.from(d.landmarks), uncertainty: d.uncertainty && Array.from(d.uncertainty) } };
  },
  /** vista sintética girada (PNG) + detecção */
  async synthetic(url: string, yaw: number, zScale: number) {
    const c = await renderRotated(url, yaw, 0, 0, 720, zScale);
    const d = await detectImage(c, { tta: true });
    return { png: c.toDataURL('image/png'), rgba: canvasRGBA(c), det: d && { ...d, landmarks: Array.from(d.landmarks), uncertainty: d.uncertainty && Array.from(d.uncertainty) } };
  },
  /** quadro para vídeo (RGBA) */
  async frame(url: string, yaw: number, zScale: number, w: number, h: number) {
    const c = await renderRotated(url, yaw, 0, 0, 0, zScale, w, h);
    return canvasRGBA(c);
  },
};

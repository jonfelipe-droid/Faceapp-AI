import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import type { FaceDetection } from '../../src/core/types';
import type { ImageDataLike } from '../../src/core/geometry/raster';

const GEN = join(__dirname, '../fixtures/generated');

export function hasFixtures(): boolean {
  return existsSync(join(GEN, 'DONE'));
}

export function loadDetection(name: string): FaceDetection {
  const d = JSON.parse(readFileSync(join(GEN, `${name}.json`), 'utf8'));
  return {
    ...d,
    landmarks: new Float64Array(d.landmarks),
    uncertainty: d.uncertainty ? new Float64Array(d.uncertainty) : null,
  };
}

export function loadImage(name: string): ImageDataLike {
  const meta = JSON.parse(readFileSync(join(GEN, `${name}.meta.json`), 'utf8'));
  const data = new Uint8ClampedArray(gunzipSync(readFileSync(join(GEN, `${name}.rgba.gz`))));
  return { width: meta.width, height: meta.height, data };
}

export function loadFixture(name: string) {
  return { detection: loadDetection(name), image: loadImage(name) };
}

/** Aplica uma transformação de similaridade 2D (rotação, escala, translação) aos landmarks. */
export function transformLandmarks(lm: Float64Array, angleDeg: number, s: number, tx: number, ty: number): Float64Array {
  const a = (angleDeg * Math.PI) / 180;
  const c = Math.cos(a), sn = Math.sin(a);
  const out = new Float64Array(lm.length);
  for (let i = 0; i < lm.length / 3; i++) {
    const x = lm[i * 3], y = lm[i * 3 + 1];
    out[i * 3] = s * (c * x - sn * y) + tx;
    out[i * 3 + 1] = s * (sn * x + c * y) + ty;
    out[i * 3 + 2] = s * lm[i * 3 + 2];
  }
  return out;
}

export function blurImage(img: ImageDataLike, radius: number): ImageDataLike {
  const { width: w, height: h } = img;
  const out = new Uint8ClampedArray(img.data.length);
  for (let c = 0; c < 4; c++) {
    const tmp = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = Math.min(w - 1, Math.max(0, x + k));
          s += img.data[(y * w + xx) * 4 + c];
          n++;
        }
        tmp[y * w + x] = s / n;
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let k = -radius; k <= radius; k++) {
          const yy = Math.min(h - 1, Math.max(0, y + k));
          s += tmp[yy * w + x];
          n++;
        }
        out[(y * w + x) * 4 + c] = s / n;
      }
  }
  return { width: w, height: h, data: out };
}

export function scaleBrightness(img: ImageDataLike, k: number): ImageDataLike {
  const out = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < img.data.length; i++) out[i] = i % 4 === 3 ? img.data[i] : img.data[i] * k;
  return { width: img.width, height: img.height, data: out };
}

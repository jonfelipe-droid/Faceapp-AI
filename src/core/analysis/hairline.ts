/**
 * Estimativa da linha do cabelo (trichion) — a malha facial NÃO cobre essa região.
 * Método: modelo de cor da pele da testa (Lab) e varredura para cima ao longo do eixo facial a partir
 * do limite superior da malha, em 3 colunas. A transição é aceita só se as colunas concordarem.
 * Resultado sempre 'estimated'; o usuário pode ajustar manualmente. Sem transição clara → null.
 */
import { rgbToLab, type ImageDataLike } from '../geometry/raster';
import { median, pt } from '../geometry/vec';
import { LM } from '../landmarks/anatomy';
import type { Vec2 } from '../types';
import type { FaceFrame } from './faceFrame';

export interface HairlineEstimate {
  point: Vec2;
  confidence: number;
  /** distância do limite superior da malha (ponto 10) até o trichion, em unidades de DIP */
  offsetIpd: number;
  note: string;
}

function sampleLab(img: ImageDataLike, x: number, y: number, r: number): [number, number, number] | null {
  let R = 0, G = 0, B = 0, n = 0;
  const x0 = Math.round(x), y0 = Math.round(y);
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const xx = x0 + dx, yy = y0 + dy;
      if (xx < 0 || yy < 0 || xx >= img.width || yy >= img.height) continue;
      const k = (yy * img.width + xx) * 4;
      R += img.data[k];
      G += img.data[k + 1];
      B += img.data[k + 2];
      n++;
    }
  if (!n) return null;
  return rgbToLab(R / n, G / n, B / n);
}

export function estimateHairline(img: ImageDataLike, lm: Float64Array, frame: FaceFrame): HairlineEstimate | null {
  const ipd = frame.ipd;
  const top = pt(lm, LM.meshTop);
  const mid = pt(lm, LM.foreheadMid);
  const up = { x: -frame.ey.x, y: -frame.ey.y };
  const r = Math.max(1, Math.round(ipd * 0.015));
  // modelo de pele: amostras entre 151 e 10 e laterais
  const skin: [number, number, number][] = [];
  for (let t = 0; t <= 1; t += 0.1)
    for (const off of [-0.25, 0, 0.25]) {
      const p = {
        x: mid.x + (top.x - mid.x) * t + frame.ex.x * off * ipd,
        y: mid.y + (top.y - mid.y) * t + frame.ex.y * off * ipd,
      };
      const s = sampleLab(img, p.x, p.y, r);
      if (s) skin.push(s);
    }
  if (skin.length < 10) return null;
  const mL = median(skin.map((s) => s[0])), ma = median(skin.map((s) => s[1])), mb = median(skin.map((s) => s[2]));
  const sd = (k: 0 | 1 | 2, m: number) => Math.sqrt(skin.reduce((acc, s) => acc + (s[k] - m) ** 2, 0) / skin.length);
  const sL = Math.max(4, sd(0, mL)), sa = Math.max(2.5, sd(1, ma)), sb = Math.max(2.5, sd(2, mb));
  const maxScan = 1.3 * ipd;
  const step = Math.max(1, ipd / 120);
  const runNeeded = 0.06 * ipd;
  const found: number[] = [];
  let contrastSum = 0;
  for (const off of [-0.18, 0, 0.18]) {
    const base = { x: top.x + frame.ex.x * off * ipd, y: top.y + frame.ex.y * off * ipd };
    let runStart = -1;
    let hit = -1;
    for (let t = 0; t <= maxScan; t += step) {
      const p = { x: base.x + up.x * t, y: base.y + up.y * t };
      if (p.x < 0 || p.y < 0 || p.x >= img.width || p.y >= img.height) break;
      const s = sampleLab(img, p.x, p.y, r);
      if (!s) break;
      const d = Math.hypot((s[0] - mL) / sL, (s[1] - ma) / sa, (s[2] - mb) / sb);
      if (d > 4.5) {
        if (runStart < 0) runStart = t;
        if (t - runStart >= runNeeded) {
          hit = runStart;
          contrastSum += Math.min(d, 15);
          break;
        }
      } else runStart = -1;
    }
    if (hit >= 0) found.push(hit);
  }
  if (found.length < 2) return null;
  const spread = Math.max(...found) - Math.min(...found);
  if (spread > 0.25 * ipd) return null;
  const t = median(found);
  const point = { x: top.x + up.x * t, y: top.y + up.y * t };
  const agreement = Math.exp(-spread / (0.1 * ipd));
  const contrast = Math.min(1, contrastSum / found.length / 10);
  const confidence = 0.55 * agreement * (0.6 + 0.4 * contrast) * (found.length / 3);
  return {
    point,
    confidence,
    offsetIpd: t / ipd,
    note: 'Estimativa pela transição de cor pele→cabelo. Franja, calvície ou iluminação podem deslocá-la — ajuste manualmente se necessário.',
  };
}

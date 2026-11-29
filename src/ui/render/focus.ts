import { FACE_OVAL } from '../../core/landmarks/anatomy';
import type { LandmarkArray, Vec2 } from '../../core/types';

/** Caixa de enquadramento do rosto (com margens; inclui a linha do cabelo se houver). */
export function faceFocus(lm: LandmarkArray | null | undefined, extra?: Vec2 | null, offsetX = 0): [number, number, number, number] | null {
  if (!lm || !Number.isFinite(lm[0])) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of FACE_OVAL) {
    x0 = Math.min(x0, lm[i * 3]);
    x1 = Math.max(x1, lm[i * 3]);
    y0 = Math.min(y0, lm[i * 3 + 1]);
    y1 = Math.max(y1, lm[i * 3 + 1]);
  }
  if (extra) y0 = Math.min(y0, extra.y);
  const w = x1 - x0, h = y1 - y0;
  return [x0 - w * 0.28, y0 - h * 0.22, x1 + w * 0.28 + offsetX, y1 + h * 0.14];
}

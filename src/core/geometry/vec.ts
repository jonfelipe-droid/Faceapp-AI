import type { LandmarkArray, Vec2, Vec3 } from '../types';

export const v2 = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const dist3 = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const mid = (a: Vec2, b: Vec2): Vec2 => lerp(a, b, 0.5);
export const norm = (a: Vec2): Vec2 => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
export const perp = (a: Vec2): Vec2 => ({ x: -a.y, y: a.x });
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const deg = (rad: number): number => (rad * 180) / Math.PI;
export const rad = (d: number): number => (d * Math.PI) / 180;

/** Ponto i do array de landmarks (pixels). */
export const pt = (lm: LandmarkArray, i: number): Vec3 => ({ x: lm[i * 3], y: lm[i * 3 + 1], z: lm[i * 3 + 2] });

/** Ângulo (graus, 0..180) no vértice b formado por a-b-c. */
export function angleAt(a: Vec2, b: Vec2, c: Vec2): number {
  const u = sub(a, b);
  const w = sub(c, b);
  const cos = dot(u, w) / ((len(u) || 1) * (len(w) || 1));
  return deg(Math.acos(clamp(cos, -1, 1)));
}

/** Distância com sinal do ponto p à reta (a→b); positivo à esquerda da direção a→b (coordenadas de imagem). */
export function signedDistToLine(p: Vec2, a: Vec2, b: Vec2): number {
  const d = sub(b, a);
  return cross(d, sub(p, a)) / (len(d) || 1);
}

/** Projeção escalar de p sobre o eixo (origem o, direção unitária u). */
export const projectOn = (p: Vec2, o: Vec2, u: Vec2): number => dot(sub(p, o), u);

export function mean(values: number[]): number {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : NaN;
}
export function std(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1));
}
export function median(values: number[]): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Área com sinal de um polígono (shoelace). */
export function polygonArea(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Ajuste de reta por mínimos quadrados total (PCA). Retorna centróide e direção unitária. */
export function fitLine(points: Vec2[]): { c: Vec2; u: Vec2 } {
  const n = points.length;
  const c = { x: 0, y: 0 };
  for (const p of points) {
    c.x += p.x / n;
    c.y += p.y / n;
  }
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of points) {
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { c, u: { x: Math.cos(theta), y: Math.sin(theta) } };
}

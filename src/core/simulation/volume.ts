/**
 * Modelo de VOLUME por deslocamento de superfície ao longo da NORMAL, com perfil gaussiano.
 *
 * Diferença de modelos (briefing, item 8):
 *  - deslocamento de estrutura: move pontos anatômicos específicos (ex.: sobrancelha, mento);
 *  - volume (aumento/redução): empurra a SUPERFÍCIE ao longo da normal local, com perfil suave
 *    w(d) = exp(−d²/2σ²), d = distância 3D ao centro da região (em DIP), sem arestas;
 *  - luz/sombra: ilustrativo, tratado à parte (ShadeSpec) — NÃO é volume real.
 *
 * As normais vêm da malha canônica (modelo anatômico médio do MediaPipe); a conversão para o
 * referencial dos operadores é [lateral(+ = para fora), vertical(+ = para baixo), projeção(+ = frente)].
 * A influência é 3D: a mesma bossa aparece como luz/pouco deslocamento de frente e como deslocamento
 * claro de lado, porque o vetor segue a superfície.
 */
import { CANONICAL_VERTICES, FACE_TRIANGLES } from '../landmarks/canonicalMesh';
import type { Control } from './operators';

const V = CANONICAL_VERTICES;
const px = (i: number) => V[i * 3];
const py = (i: number) => V[i * 3 + 1];
const pz = (i: number) => V[i * 3 + 2];

/** DIP do modelo canônico: distância entre os centros dos olhos (médias dos cantos). */
export const CANON_IPD = (() => {
  const mid = (a: number, b: number, k: 0 | 1 | 2) => (V[a * 3 + k] + V[b * 3 + k]) / 2;
  return Math.hypot(mid(33, 133, 0) - mid(263, 362, 0), mid(33, 133, 1) - mid(263, 362, 1), mid(33, 133, 2) - mid(263, 362, 2));
})();

/** Normais por vértice (unitárias, voltadas para fora/frente) da malha canônica. */
export const CANON_NORMALS: Float64Array = (() => {
  const n = new Float64Array(468 * 3);
  for (let t = 0; t < FACE_TRIANGLES.length; t += 3) {
    const a = FACE_TRIANGLES[t], b = FACE_TRIANGLES[t + 1], c = FACE_TRIANGLES[t + 2];
    const ux = px(b) - px(a), uy = py(b) - py(a), uz = pz(b) - pz(a);
    const vx = px(c) - px(a), vy = py(c) - py(a), vz = pz(c) - pz(a);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i * 3] += nx; n[i * 3 + 1] += ny; n[i * 3 + 2] += nz; }
  }
  let sz = 0;
  for (let i = 0; i < 468; i++) sz += n[i * 3 + 2];
  const flip = sz < 0 ? -1 : 1; // orienta para a frente (+z)
  for (let i = 0; i < 468; i++) {
    const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1;
    n[i * 3] = (flip * n[i * 3]) / l; n[i * 3 + 1] = (flip * n[i * 3 + 1]) / l; n[i * 3 + 2] = (flip * n[i * 3 + 2]) / l;
  }
  return n;
})();

export interface VolumeOptions {
  /** landmarks cuja posição canônica média define cada centro (um conjunto por lado) */
  centers: number[][];
  /** extensão gaussiana σ (DIP) */
  sigmaDip: number;
  /** deslocamento de pico ao longo da normal (DIP); negativo = redução de volume */
  amountDip: number;
  /** vértices excluídos (ex.: âncoras de identidade) */
  exclude?: ReadonlySet<number>;
  /** peso mínimo para gerar um controle */
  minWeight?: number;
}

export interface VolumeControl extends Control {
  /** peso gaussiano do vértice (telemetria/testes) */
  w: number;
  /** distância ao centro (DIP) */
  dist: number;
}

/** Controles de volume: um por vértice com peso gaussiano ≥ minWeight, deslocando ao longo da normal. */
export function volumeControls(o: VolumeOptions): VolumeControl[] {
  const minW = o.minWeight ?? 0.12;
  const centers = o.centers.map((set) => [0, 1, 2].map((k) => set.reduce((s, i) => s + V[i * 3 + k], 0) / set.length));
  const out: VolumeControl[] = [];
  for (let i = 0; i < 468; i++) {
    if (o.exclude?.has(i)) continue;
    let best = Infinity;
    for (const c of centers) best = Math.min(best, Math.hypot(px(i) - c[0], py(i) - c[1], pz(i) - c[2]) / CANON_IPD);
    const w = Math.exp(-(best * best) / (2 * o.sigmaDip * o.sigmaDip));
    if (w < minW) continue;
    const nx = CANON_NORMALS[i * 3], ny = CANON_NORMALS[i * 3 + 1], nz = CANON_NORMALS[i * 3 + 2];
    const outward = px(i) >= 0 ? 1 : -1;
    const a = o.amountDip * w;
    out.push({ i, d: [a * nx * outward, a * -ny, a * nz], w, dist: best });
  }
  return out;
}

/** Escala controles (para o parâmetro de intensidade). */
export function scaleControls(cs: Control[], k: number): Control[] {
  return cs.map((c) => ({ i: c.i, d: [c.d[0] * k, c.d[1] * k, c.d[2] * k] }));
}

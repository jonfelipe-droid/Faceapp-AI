/**
 * Geometria do rosto estilizado da apresentação ("Como funciona"). Linhas e pontos saem da MESMA definição,
 * então os pontos de referência sempre ficam exatamente sobre o traço. Espaço 360 × 400 (simétrico em x = 180).
 * É uma ilustração: não representa nenhum rosto real nem medida.
 */
export type Pt = [number, number];
export interface Seg {
  /** 'c' = Bézier cúbica (4 pontos); 'q' = quadrática (3 pontos) */
  k: 'c' | 'q';
  p: Pt[];
}

const c = (...p: Pt[]): Seg => ({ k: 'c', p });
const q = (...p: Pt[]): Seg => ({ k: 'q', p });

export const AXIS_X = 180;

/** espelha um ponto/segmento em torno do eixo x = 180 */
export const mirrorPt = ([x, y]: Pt): Pt => [2 * AXIS_X - x, y];
export const mirrorSeg = (s: Seg): Seg => ({ k: s.k, p: s.p.map(mirrorPt) });

export function pointAt(s: Seg, t: number): Pt {
  const u = 1 - t;
  if (s.k === 'q') {
    const [a, b, d] = s.p;
    return [u * u * a[0] + 2 * u * t * b[0] + t * t * d[0], u * u * a[1] + 2 * u * t * b[1] + t * t * d[1]];
  }
  const [a, b, d, e] = s.p;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * d[0] + t * t * t * e[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * d[1] + t * t * t * e[1],
  ];
}

const f = (n: number) => (Math.round(n * 10) / 10).toString();
export function segPath(s: Seg, move = true): string {
  const [a, ...r] = s.p;
  return `${move ? `M${f(a[0])} ${f(a[1])}` : ''}${s.k === 'q' ? 'Q' : 'C'}${r.map((p) => `${f(p[0])} ${f(p[1])}`).join(' ')}`;
}
export const pathOf = (...segs: Seg[]) => segs.map((s, i) => segPath(s, i === 0 || !samePoint(segs[i - 1], s))).join('');

function samePoint(prev: Seg, next: Seg): boolean {
  const a = prev.p[prev.p.length - 1], b = next.p[0];
  return a[0] === b[0] && a[1] === b[1];
}

/** n pontos uniformemente espaçados em t, incluindo as pontas quando `ends` */
export function sample(s: Seg, n: number, ends = true): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) out.push(pointAt(s, ends ? (n === 1 ? 0.5 : i / (n - 1)) : (i + 1) / (n + 1)));
  return out;
}

// ---- contorno ----
export const HEAD_UP_L = c([86, 236], [74, 120], [118, 34], [180, 34]);
export const HEAD_UP_R = mirrorSeg(c([86, 236], [74, 120], [118, 34], [180, 34]));
export const JAW_L = c([86, 236], [98, 308], [138, 352], [180, 356]);
export const JAW_R = mirrorSeg(JAW_L);
/** mandíbula inteira (esquerda → queixo → direita) para animar como um só traço */
export const JAW_PATH = `M86 236C98 308 138 352 180 356C222 352 262 308 274 236`;
export const HEAD_PATH = `M86 236C74 120 118 34 180 34C242 34 286 120 274 236`;
/** silhueta fechada (para preenchimento): topo + mandíbula percorrida de volta */
export const HEAD_FILL = `${HEAD_PATH}C262 308 222 352 180 356C138 352 98 308 86 236Z`;

// ---- traços internos ----
export const BROW_L = q([114, 140], [136, 124], [162, 134]);
export const BROW_R = mirrorSeg(BROW_L);
export const EYE_L_UP = q([120, 158], [139, 146], [158, 158]);
export const EYE_L_LO = q([120, 158], [139, 168], [158, 158]);
export const EYE_R_UP = mirrorSeg(EYE_L_UP);
export const EYE_R_LO = mirrorSeg(EYE_L_LO);
export const PUPIL_L: Pt = [139, 157];
export const PUPIL_R: Pt = mirrorPt(PUPIL_L);
export const NOSE_L = c([178, 168], [174, 196], [168, 214], [164, 228]);
export const NOSE_R = mirrorSeg(NOSE_L);
export const NOSE_BASE = q([164, 228], [180, 244], [196, 228]);
export const LIP_UP_L = c([146, 278], [160, 268], [172, 270], [180, 274]);
export const LIP_UP_R = mirrorSeg(LIP_UP_L);
export const LIP_LO = c([146, 278], [160, 304], [200, 304], [214, 278]);
export const LIP_MID = q([146, 278], [180, 284], [214, 278]);

/** todos os traços internos (sem contorno) */
export const FEATURE_SEGS: Seg[] = [BROW_L, BROW_R, EYE_L_UP, EYE_L_LO, EYE_R_UP, EYE_R_LO, NOSE_L, NOSE_R, NOSE_BASE, LIP_UP_L, LIP_UP_R, LIP_LO, LIP_MID];

/** pontos de referência da etapa "Meça", agrupados por região (a ordem define o atraso da animação) */
export function landmarkDots(): { p: Pt; group: string }[] {
  const g = (group: string, pts: Pt[]) => pts.map((p) => ({ p, group }));
  return [
    ...g('contorno', [...sample(HEAD_UP_L, 6), ...sample(HEAD_UP_R, 6).slice(1, -1), ...sample(JAW_L, 6).slice(1), ...sample(JAW_R, 6).slice(1, -1)]),
    ...g('sobrancelhas', [...sample(BROW_L, 4), ...sample(BROW_R, 4)]),
    ...g('olhos', [...sample(EYE_L_UP, 4), ...sample(EYE_L_LO, 4).slice(1, -1), ...sample(EYE_R_UP, 4), ...sample(EYE_R_LO, 4).slice(1, -1), PUPIL_L, PUPIL_R]),
    ...g('nariz', [...sample(NOSE_L, 4), ...sample(NOSE_R, 4), ...sample(NOSE_BASE, 3).slice(1, -1)]),
    ...g('lábios', [...sample(LIP_UP_L, 3), ...sample(LIP_UP_R, 3).slice(1), ...sample(LIP_LO, 3).slice(1, -1)]),
  ];
}

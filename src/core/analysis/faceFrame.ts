/**
 * Referencial facial 2D e frontalização 3D.
 *
 * O eixo central NÃO é a linha do nariz (que pode ter desvio natural): é o eixo de reflexão que melhor
 * sobrepõe os pares bilaterais estáveis (olhos, sobrancelhas, contorno, base nasal) — solução de
 * mínimos quadrados: direção perpendicular à média das direções R→L, passando pelo centróide dos
 * pontos médios.
 */
import { mat3MulVec, mat3Transpose, type Mat3 } from '../geometry/matrix';
import { dot, norm, perp, pt, sub } from '../geometry/vec';
import { LM, SYMMETRY_AXIS_PAIRS_R, mirrorIndex } from '../landmarks/anatomy';
import { LANDMARK_COUNT, type LandmarkArray, type Vec2 } from '../types';

export interface FaceFrame {
  /** origem: projeção do ponto médio dos cantos internos dos olhos no eixo */
  origin: Vec2;
  /** unitário horizontal: do lado direito da pessoa para o esquerdo (imagem: esquerda → direita) */
  ex: Vec2;
  /** unitário vertical: ao longo do eixo de simetria, apontando para o queixo */
  ey: Vec2;
  /** distância interpupilar (px) — escala de normalização */
  ipd: number;
  /** resíduo RMS da reflexão (px) — indica assimetria global + ruído */
  axisResidual: number;
}

export function computeFaceFrame(lm: LandmarkArray, pairsR: readonly number[] = SYMMETRY_AXIS_PAIRS_R): FaceFrame {
  let nx = 0, ny = 0, cx = 0, cy = 0;
  const n = pairsR.length;
  for (const r of pairsR) {
    const l = mirrorIndex(r);
    const a = pt(lm, r), b = pt(lm, l);
    const d = norm(sub(b, a));
    nx += d.x;
    ny += d.y;
    cx += (a.x + b.x) / 2 / n;
    cy += (a.y + b.y) / 2 / n;
  }
  const ex = norm({ x: nx, y: ny });
  let ey = perp(ex); // (−ey.x, ex.x): com ex≈(1,0) → (0,1) para baixo
  const chinDir = sub(pt(lm, LM.menton), pt(lm, LM.nasion));
  if (dot(ey, chinDir) < 0) ey = { x: -ey.x, y: -ey.y };
  const c = { x: cx, y: cy };
  const ic = {
    x: (lm[LM.rEndocanthion * 3] + lm[LM.lEndocanthion * 3]) / 2,
    y: (lm[LM.rEndocanthion * 3 + 1] + lm[LM.lEndocanthion * 3 + 1]) / 2,
  };
  const t = dot(sub(ic, c), ey);
  const origin = { x: c.x + ey.x * t, y: c.y + ey.y * t };
  // resíduo da reflexão
  let res = 0;
  for (const r of pairsR) {
    const a = pt(lm, r), b = pt(lm, mirrorIndex(r));
    const ra = reflect(a, origin, ey);
    res += (ra.x - b.x) ** 2 + (ra.y - b.y) ** 2;
  }
  const ipd = Math.hypot(lm[LM.lIris * 3] - lm[LM.rIris * 3], lm[LM.lIris * 3 + 1] - lm[LM.rIris * 3 + 1]);
  return { origin, ex, ey, ipd, axisResidual: Math.sqrt(res / n) };
}

/** Reflete p em relação ao eixo (passa por o, direção u). */
export function reflect(p: Vec2, o: Vec2, u: Vec2): Vec2 {
  const d = sub(p, o);
  const along = dot(d, u);
  const proj = { x: o.x + u.x * along, y: o.y + u.y * along };
  return { x: 2 * proj.x - p.x, y: 2 * proj.y - p.y };
}

/** Coordenadas no referencial facial (X horizontal, Y vertical para baixo), em px. */
export function toFrame(p: Vec2, f: FaceFrame): Vec2 {
  const d = sub(p, f.origin);
  return { x: dot(d, f.ex), y: dot(d, f.ey) };
}
export function fromFrame(q: Vec2, f: FaceFrame): Vec2 {
  return {
    x: f.origin.x + f.ex.x * q.x + f.ey.x * q.y,
    y: f.origin.y + f.ex.y * q.x + f.ey.y * q.y,
  };
}

/** Centróide 3D dos 468 pontos da malha. */
function centroid(lm: LandmarkArray): [number, number, number] {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < 468; i++) {
    x += lm[i * 3];
    y += lm[i * 3 + 1];
    z += lm[i * 3 + 2];
  }
  return [x / 468, y / 468, z / 468];
}

/**
 * Frontalização: remove a rotação da cabeça usando a profundidade INFERIDA pelo modelo.
 * Resultado é ESTIMATIVA (a profundidade do MediaPipe é aproximada). Coordenadas em px, mesma convenção
 * da imagem (x direita, y baixo, z negativo = mais próximo da câmera).
 */
export function frontalize(lm: LandmarkArray, R: Mat3): LandmarkArray {
  const Rt = mat3Transpose(R);
  const [cx, cy, cz] = centroid(lm);
  const out = new Float64Array(lm.length);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    // imagem → GL (y para cima, z para o observador)
    const v: [number, number, number] = [lm[i * 3] - cx, -(lm[i * 3 + 1] - cy), -(lm[i * 3 + 2] - cz)];
    const f = mat3MulVec(Rt, v);
    out[i * 3] = f[0] + cx;
    out[i * 3 + 1] = -f[1] + cy;
    out[i * 3 + 2] = -f[2] + cz;
  }
  return out;
}

/** Aplica uma rotação R (GL) aos landmarks frontais → vista girada (inverso de frontalize). */
export function rotateLandmarks(lm: LandmarkArray, R: Mat3): LandmarkArray {
  const [cx, cy, cz] = centroid(lm);
  const out = new Float64Array(lm.length);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const v: [number, number, number] = [lm[i * 3] - cx, -(lm[i * 3 + 1] - cy), -(lm[i * 3 + 2] - cz)];
    const f = mat3MulVec(R, v);
    out[i * 3] = f[0] + cx;
    out[i * 3 + 1] = -f[1] + cy;
    out[i * 3 + 2] = -f[2] + cz;
  }
  return out;
}


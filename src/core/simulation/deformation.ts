/**
 * Constrói campos de deformação a partir dos operadores ativos e os aplica a imagens (2D, por vista)
 * e a landmarks (2D e 3D). Garantias:
 *  - deslocamentos de controles repetidos são SOMADOS (procedimentos combinados);
 *  - âncoras fixam estruturas de identidade; controles prevalecem sobre âncoras;
 *  - pontos ocultos (lado oposto em vistas giradas) são excluídos;
 *  - trava de segurança: se o jacobiano indicar dobra (det < 0,35), a intensidade global é reduzida.
 */
import { eulerFromRotation, mat3MulVec, type Mat3 } from '../geometry/matrix';
import { FACE_TRIANGLES } from '../landmarks/canonicalMesh';
import { LANDMARK_COUNT, type LandmarkArray } from '../types';
import { evalRbf, jacobianRbf2, solveRbf, type RbfField } from './rbf';
import { buildCalibrated } from './calibration';
import { PROCEDURE_BY_ID, type OpOutput, type ShadeSpec, type SimParams } from './operators';

export interface ViewGeom {
  /** landmarks da vista (px da imagem) */
  lm: LandmarkArray;
  /** rotação da cabeça (GL); identidade se ausente */
  R: Mat3;
  /** landmarks frontalizados (px) */
  frontalized: LandmarkArray;
  /** DIP 3D (px) — escala das unidades dos operadores */
  ipd3d: number;
  /** lado de cada landmark: −1 direito da pessoa, +1 esquerdo, 0 linha média */
  side: Int8Array;
  /** visibilidade de cada landmark nesta vista */
  visible: Uint8Array;
}

const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/**
 * Componente z da normal (voltada à câmera) acima da qual um vértice é considerado visível, por giro da
 * cabeça. Em vistas QUASE FRONTAIS (|giro| ≤ 15°) as duas silhuetas são visíveis: limiar levemente
 * negativo, senão um lado do contorno era descartado e a simulação ficava assimétrica. Em vistas
 * giradas (|giro| ≥ 35°) o lado oposto está de fato oculto: limiar positivo. Interpolação linear entre os dois.
 */
export function visibleNormalThreshold(yawDeg: number): number {
  const y = Math.abs(yawDeg);
  if (y <= 15) return -0.15;
  if (y >= 35) return 0.08;
  return -0.15 + ((y - 15) / 20) * 0.23;
}
/**
 * Porta de profundidade das âncoras: uma âncora (deslocamento zero) NÃO é aplicada contra um controle
 * quando, na imagem 2D, está a menos de GATE_XY_DIP dele mas ATRÁS dele por mais de GATE_Z_DIP em
 * profundidade (outra camada da superfície, ex.: o olho e a comissura do lado oposto numa vista
 * oblíqua). Um campo 2D não representa duas camadas: ancorar esse par gerava dobra e a trava de
 * segurança cortava o efeito pela metade.
 */
export const GATE_XY_DIP = 0.08;
export const GATE_Z_DIP = 0.25;

function rotateTo(R: Mat3, lm: LandmarkArray, inverse: boolean): LandmarkArray {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < 468; i++) {
    cx += lm[i * 3] / 468;
    cy += lm[i * 3 + 1] / 468;
    cz += lm[i * 3 + 2] / 468;
  }
  const M: Mat3 = inverse ? [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]] : R;
  const out = new Float64Array(lm.length);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const f = mat3MulVec(M, [lm[i * 3] - cx, -(lm[i * 3 + 1] - cy), -(lm[i * 3 + 2] - cz)]);
    out[i * 3] = f[0] + cx;
    out[i * 3 + 1] = -f[1] + cy;
    out[i * 3 + 2] = -f[2] + cz;
  }
  return out;
}

/** Normais por vértice da malha (convenção GL) a partir de landmarks frontalizados. */
function vertexNormalsGL(f: LandmarkArray): Float64Array {
  const n = new Float64Array(468 * 3);
  const P = (i: number): [number, number, number] => [f[i * 3], -f[i * 3 + 1], -f[i * 3 + 2]];
  for (let t = 0; t < FACE_TRIANGLES.length; t += 3) {
    const a = FACE_TRIANGLES[t], b = FACE_TRIANGLES[t + 1], c = FACE_TRIANGLES[t + 2];
    const pa = P(a), pb = P(b), pc = P(c);
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
    for (const i of [a, b, c]) {
      n[i * 3] += nx;
      n[i * 3 + 1] += ny;
      n[i * 3 + 2] += nz;
    }
  }
  // orienta para fora (frente da face = +z em GL)
  let sz = 0;
  for (let i = 0; i < 468; i++) sz += n[i * 3 + 2];
  if (sz < 0) for (let i = 0; i < n.length; i++) n[i] = -n[i];
  for (let i = 0; i < 468; i++) {
    const L = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1;
    n[i * 3] /= L;
    n[i * 3 + 1] /= L;
    n[i * 3 + 2] /= L;
  }
  return n;
}

export function makeViewGeom(lm: LandmarkArray, R: Mat3 | null, frontalized?: LandmarkArray): ViewGeom {
  const rot = R ?? IDENTITY;
  const f = frontalized ?? rotateTo(rot, lm, true);
  const ipd3d = Math.hypot(f[468 * 3] - f[473 * 3], f[468 * 3 + 1] - f[473 * 3 + 1], f[468 * 3 + 2] - f[473 * 3 + 2]);
  // linha média: média de x dos pontos medianos no espaço frontalizado
  const mids = [10, 151, 9, 168, 6, 197, 195, 5, 4, 1, 2, 0, 17, 152];
  const midX = mids.reduce((s, i) => s + f[i * 3], 0) / mids.length;
  const side = new Int8Array(LANDMARK_COUNT);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const dx = f[i * 3] - midX;
    side[i] = Math.abs(dx) < 0.02 * ipd3d ? 0 : dx > 0 ? 1 : -1;
  }
  const visible = new Uint8Array(LANDMARK_COUNT).fill(1);
  if (R) {
    const thr = visibleNormalThreshold(eulerFromRotation(rot).yaw);
    const nrm = vertexNormalsGL(f);
    for (let i = 0; i < 468; i++) {
      const v = mat3MulVec(rot, [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]]);
      visible[i] = v[2] > thr ? 1 : 0;
    }
    for (let i = 468; i < LANDMARK_COUNT; i++) visible[i] = visible[i < 473 ? 159 : 386];
  }
  return { lm, R: rot, frontalized: f, ipd3d, side, visible };
}

export function activeOutputs(params: SimParams): { id: string; out: OpOutput }[] {
  const res: { id: string; out: OpOutput }[] = [];
  for (const [id, p] of Object.entries(params)) {
    const def = PROCEDURE_BY_ID[id];
    if (!def?.build) continue;
    if (Object.values(p).every((v) => Math.abs(v) < 1e-6)) continue;
    // calibração individual por parâmetro (curva s(t)=t^γ e ganho) aplicada antes do operador
    res.push({ id, out: buildCalibrated(id, p)! });
  }
  return res;
}

/** Converte um controle (lateral, vertical, projeção em DIP) para deslocamento no espaço frontalizado (px, convenção imagem). */
function faceDelta(g: ViewGeom, i: number, d: [number, number, number]): [number, number, number] {
  const s = g.ipd3d;
  return [d[0] * g.side[i] * s, d[1] * s, -d[2] * s];
}

/** Projeta um deslocamento frontalizado na imagem da vista (rotação da cabeça). */
function projectDelta(g: ViewGeom, df: [number, number, number]): [number, number] {
  const v = mat3MulVec(g.R, [df[0], -df[1], -df[2]]);
  return [v[0], -v[1]];
}

interface Constraint {
  p: number[];
  d: number[];
  isControl: boolean;
  /** índice do landmark (telemetria) */
  i?: number;
  /** deslocamento solicitado no referencial da face, em DIP: [lateral, vertical, projeção] (telemetria) */
  dip?: [number, number, number];
}

function mergeConstraints(list: Constraint[], dim: number, tol: number): { pts: number[]; disp: number[] } {
  const clusters: { p: number[]; ctrl: number[][]; any: number[][]; n: number }[] = [];
  for (const c of list) {
    let found = null as (typeof clusters)[number] | null;
    for (const k of clusters) {
      let d2 = 0;
      for (let j = 0; j < dim; j++) d2 += (k.p[j] - c.p[j]) ** 2;
      if (d2 < tol * tol) {
        found = k;
        break;
      }
    }
    if (!found) clusters.push({ p: c.p.slice(), ctrl: c.isControl ? [c.d] : [], any: [c.d], n: 1 });
    else {
      if (c.isControl) found.ctrl.push(c.d);
      found.any.push(c.d);
    }
  }
  const pts: number[] = [], disp: number[] = [];
  for (const k of clusters) {
    const src = k.ctrl.length ? k.ctrl : k.any;
    pts.push(...k.p);
    for (let j = 0; j < dim; j++) disp.push(src.reduce((s, d) => s + d[j], 0) / src.length);
  }
  return { pts, disp };
}

/** Constrói restrições de um operador (controles com deslocamentos somados por índice + âncoras). */
function opConstraints(out: OpOutput, toPoint: (i: number) => number[], toDisp: (i: number, d: [number, number, number]) => number[], usable: (i: number) => boolean): Constraint[] {
  const sum = new Map<number, [number, number, number]>();
  for (const c of out.controls) {
    const prev = sum.get(c.i) ?? [0, 0, 0];
    sum.set(c.i, [prev[0] + c.d[0], prev[1] + c.d[1], prev[2] + c.d[2]]);
  }
  const res: Constraint[] = [];
  for (const [i, d] of sum) if (usable(i)) res.push({ p: toPoint(i), d: toDisp(i, d), isControl: true, i, dip: d });
  for (const a of out.anchors) if (!sum.has(a) && usable(a)) res.push({ p: toPoint(a), d: toDisp(a, [0, 0, 0]).map(() => 0), isControl: false, i: a });
  return res;
}

export interface ResolvedShade {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angle: number;
  kind: 'fill' | 'gain';
  amount: number;
  ref: number[] | null;
}

/** Registro por operador (telemetria de diagnóstico; não altera a deformação). */
export interface OperatorRecord {
  id: string;
  radiusDip: number;
  radiusPx: number;
  field: RbfField | null;
  controls: { i: number; p: [number, number]; dPx: [number, number]; dip: [number, number, number] }[];
  anchors: { i: number; p: [number, number] }[];
  /** controles COM deslocamento que o filtro de visibilidade excluiu (ocultos na vista) */
  hiddenControls: number[];
  /** âncoras descartadas pela porta de profundidade (outra camada da superfície) */
  gatedAnchors: number[];
}

export interface Deformation2D {
  fields: RbfField[];
  /** telemetria por operador */
  ops: OperatorRecord[];
  shading: ResolvedShade[];
  /** fator global aplicado pela trava de segurança (1 = sem redução) */
  safetyScale: number;
  minJacobian: number;
  /** caixa onde há deformação (px) */
  bbox: [number, number, number, number] | null;
}

export function buildDeformation2D(params: SimParams, g: ViewGeom): Deformation2D {
  const outs = activeOutputs(params);
  const fields: RbfField[] = [];
  const ops: OperatorRecord[] = [];
  const shading: ResolvedShade[] = [];
  let bbox: [number, number, number, number] | null = null;
  for (const { id, out } of outs) {
    const rpx = out.radius * g.ipd3d;
    const allCons = opConstraints(
      out,
      (i) => [g.lm[i * 3], g.lm[i * 3 + 1]],
      (i, d) => projectDelta(g, faceDelta(g, i, d)),
      (i) => g.visible[i] === 1,
    );
    // porta de profundidade das âncoras (ver GATE_*): atua onde estruturas de profundidades diferentes se sobrepõem na imagem (típico em vistas giradas; na frontal, só pares como ponta do nariz × subnasal)
    const moving = allCons.filter((c) => c.isControl && Math.hypot(c.d[0], c.d[1]) > 1e-9);
    const gated: number[] = [];
    const cons = allCons.filter((c) => {
      if (c.isControl || c.i === undefined) return true;
      const za = g.lm[c.i * 3 + 2];
      for (const m of moving) {
        if (Math.hypot(c.p[0] - m.p[0], c.p[1] - m.p[1]) > GATE_XY_DIP * g.ipd3d) continue;
        if (g.lm[(m.i ?? 0) * 3 + 2] + GATE_Z_DIP * g.ipd3d < za) {
          gated.push(c.i);
          return false;
        }
      }
      return true;
    });
    const rec: OperatorRecord = {
      id,
      radiusDip: out.radius,
      radiusPx: rpx,
      field: null,
      controls: cons.filter((c) => c.isControl).map((c) => ({ i: c.i ?? -1, p: [c.p[0], c.p[1]], dPx: [c.d[0], c.d[1]], dip: c.dip ?? [0, 0, 0] })),
      anchors: cons.filter((c) => !c.isControl).map((c) => ({ i: c.i ?? -1, p: [c.p[0], c.p[1]] })),
      hiddenControls: [...new Set(out.controls.filter((c) => Math.hypot(c.d[0], c.d[1], c.d[2]) > 1e-9).map((c) => c.i))].filter((i) => g.visible[i] !== 1),
      gatedAnchors: gated,
    };
    ops.push(rec);
    if (cons.some((c) => c.isControl && Math.hypot(c.d[0], c.d[1]) > 1e-9)) {
      const { pts, disp } = mergeConstraints(cons, 2, 0.03 * rpx);
      const field = solveRbf(pts, disp, 2, rpx);
      rec.field = field;
      fields.push(field);
      for (const c of cons.filter((c) => c.isControl)) {
        const b: [number, number, number, number] = [c.p[0] - rpx, c.p[1] - rpx, c.p[0] + rpx, c.p[1] + rpx];
        bbox = bbox ? [Math.min(bbox[0], b[0]), Math.min(bbox[1], b[1]), Math.max(bbox[2], b[2]), Math.max(bbox[3], b[3])] : b;
      }
    }
    for (const s of out.shading) {
      const r = resolveShade(s, g);
      if (r) shading.push(r);
    }
  }
  const def: Deformation2D = { fields, ops, shading, safetyScale: 1, minJacobian: 1, bbox };
  enforceInjective(def, g.ipd3d);
  return def;
}

function resolveShade(s: ShadeSpec, g: ViewGeom): ResolvedShade | null {
  if (Math.abs(s.amount) < 1e-6) return null;
  if (s.at.some((i) => !g.visible[i])) return null;
  let cx = 0, cy = 0;
  for (const i of s.at) {
    cx += g.lm[i * 3] / s.at.length;
    cy += g.lm[i * 3 + 1] / s.at.length;
  }
  // eixos faciais projetados na vista
  const ex = projectDelta(g, [g.ipd3d, 0, 0]);
  const ey = projectDelta(g, [0, g.ipd3d, 0]);
  if (s.offset) {
    cx += ex[0] * s.offset[0] + ey[0] * s.offset[1];
    cy += ex[1] * s.offset[0] + ey[1] * s.offset[1];
  }
  const sx = Math.hypot(ex[0], ex[1]) / g.ipd3d;
  const roll = (Math.atan2(ex[1], ex[0]) * 180) / Math.PI;
  return {
    cx,
    cy,
    rx: s.r[0] * g.ipd3d * Math.max(0.35, sx),
    ry: s.r[1] * g.ipd3d,
    angle: (s.angle ?? 0) + roll,
    kind: s.kind,
    amount: s.amount,
    ref: s.ref ?? null,
  };
}

export function displaceAt(def: Deformation2D, x: number, y: number, out: Float64Array): void {
  out[0] = 0;
  out[1] = 0;
  const p = [x, y];
  for (const f of def.fields) evalRbf(f, p, out);
  out[0] *= def.safetyScale;
  out[1] *= def.safetyScale;
}

/** Jacobiano do campo (∂u/∂x, ∂u/∂y, ∂v/∂x, ∂v/∂y) numa grade sobre a região deformada — calculado UMA vez. */
function jacobianGrid(def: Deformation2D, step: number): Float64Array | null {
  if (!def.bbox || !def.fields.length) return null;
  const [x0, y0, x1, y1] = def.bbox;
  const out: number[] = [];
  const J = new Float64Array(4);
  for (let y = y0; y <= y1; y += step)
    for (let x = x0; x <= x1; x += step) {
      J.fill(0);
      for (const f of def.fields) jacobianRbf2(f, x, y, J);
      out.push(J[0], J[1], J[2], J[3]);
    }
  return Float64Array.from(out);
}

/** Menor det(I + k·∇u) sobre a grade pré-calculada (a busca da trava reutiliza a mesma grade para todo k). */
function minDetOnGrid(grid: Float64Array, k: number): number {
  let min = Infinity;
  for (let i = 0; i < grid.length; i += 4) {
    const det = (1 + k * grid[i]) * (1 + k * grid[i + 3]) - k * grid[i + 1] * k * grid[i + 2];
    if (det < min) min = det;
  }
  return min;
}

/** Menor determinante do jacobiano de (identidade + k·campo) numa grade sobre a região deformada. */
export function minJacobianDet(def: Deformation2D, step: number, k = 1): number {
  const grid = jacobianGrid(def, step);
  return grid ? minDetOnGrid(grid, k) : 1;
}

export const MIN_JACOBIAN = 0.35;

function enforceInjective(def: Deformation2D, ipd: number): void {
  const step = Math.max(1, ipd / 40);
  const grid = jacobianGrid(def, step);
  if (!grid) return;
  const m = minDetOnGrid(grid, 1);
  def.minJacobian = m;
  if (m >= MIN_JACOBIAN) return;
  let lo = 0, hi = 1;
  for (let it = 0; it < 12; it++) {
    const mid = (lo + hi) / 2;
    if (minDetOnGrid(grid, mid) >= MIN_JACOBIAN) lo = mid;
    else hi = mid;
  }
  def.safetyScale = lo;
  def.minJacobian = minDetOnGrid(grid, lo);
}

/** Aplica o campo 2D a todos os landmarks da vista. */
export function deformLandmarks2D(lm: LandmarkArray, def: Deformation2D): LandmarkArray {
  const out = new Float64Array(lm);
  const d = new Float64Array(2);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    displaceAt(def, lm[i * 3], lm[i * 3 + 1], d);
    out[i * 3] += d[0];
    out[i * 3 + 1] += d[1];
  }
  return out;
}

/**
 * Deformação 3D no espaço frontalizado (para recalcular medidas frontais E de perfil estimado).
 * Retorna landmarks frontalizados deformados.
 */
export function deformFrontalized3D(params: SimParams, g: ViewGeom): LandmarkArray {
  const out = new Float64Array(g.frontalized);
  const acc = new Float64Array(3);
  for (const { out: op } of activeOutputs(params)) {
    const rpx = op.radius * g.ipd3d;
    const cons = opConstraints(
      op,
      (i) => [g.frontalized[i * 3], g.frontalized[i * 3 + 1], g.frontalized[i * 3 + 2]],
      (i, d) => faceDelta(g, i, d),
      () => true,
    );
    if (!cons.some((c) => c.isControl)) continue;
    const { pts, disp } = mergeConstraints(cons, 3, 0.02 * rpx);
    const f = solveRbf(pts, disp, 3, rpx);
    for (let i = 0; i < LANDMARK_COUNT; i++) {
      acc.fill(0);
      evalRbf(f, [g.frontalized[i * 3], g.frontalized[i * 3 + 1], g.frontalized[i * 3 + 2]], acc);
      out[i * 3] += acc[0];
      out[i * 3 + 1] += acc[1];
      out[i * 3 + 2] += acc[2];
    }
  }
  return out;
}

/** Volta landmarks frontalizados para a orientação da vista (para medir como a câmera veria). */
export function toViewOrientation(frontalized: LandmarkArray, g: ViewGeom): LandmarkArray {
  return rotateTo(g.R, frontalized, false);
}

/**
 * Telemetria de diagnóstico do motor de deformação. Responde, com números, "por que uma alteração
 * não aparece": o que foi solicitado, o que o campo RBF realmente aplica nos pontos de controle, se
 * âncoras estão perto demais dos controles, qual o raio efetivo, se a trava de segurança atuou e
 * quanto a imagem renderizada de fato mudou.
 *
 * Nada aqui altera a deformação, e a exportação JSON não contém fotografias nem coordenadas absolutas
 * do rosto (apenas índices de landmarks e vetores de deslocamento).
 */
import { LM } from '../landmarks/anatomy';
import { LANDMARK_COUNT, type LandmarkArray } from '../types';
import { deformLandmarks2D, type Deformation2D, type ViewGeom } from './deformation';
import { evalRbf } from './rbf';

const NAMES: Record<number, string> = Object.fromEntries(Object.entries(LM).map(([k, v]) => [v, k]));
export const landmarkName = (i: number): string => NAMES[i] ?? `#${i}`;

export interface ControlDiag {
  index: number;
  name: string;
  /** solicitado no referencial da face (DIP): lateral(+ = para fora), vertical(+ = para baixo), projeção(+ = para a frente) */
  requestedDip: [number, number, number];
  /** solicitado, projetado na imagem desta vista (px) */
  requestedPx: [number, number];
  requestedMagPx: number;
  /** aplicado no ponto de controle pelo campo RBF × fator de segurança (px) */
  appliedPx: [number, number];
  appliedMagPx: number;
  /** componente aplicada ao longo da direção solicitada ÷ solicitada (1 = fiel; <1 = diluída por âncoras/vizinhos) */
  fidelity: number;
  /** o ponto está a menos de 3% do raio de outro ponto de restrição e foi FUNDIDO com ele (média), por desenho —
   *  evita rasgar regiões que se tocam (ex.: estômio superior e inferior com a boca fechada) */
  merged: boolean;
  nearestAnchor: { index: number; name: string; distDip: number } | null;
}

export interface OperatorDiag {
  id: string;
  controls: ControlDiag[];
  activeControls: number;
  anchors: number;
  hiddenControls: number[];
  radiusDip: number;
  radiusPx: number;
  /** menor distância controle→âncora (DIP): valores muito pequenos geram gradientes fortes e diluição */
  minControlAnchorDip: number | null;
  /** pior fidelidade entre os controles NÃO fundidos (menor valor) */
  minFidelity: number | null;
  /** controles ativos fundidos com um vizinho coincidente (ver ControlDiag.merged) */
  mergedControls: number;
  /** maior deslocamento solicitado entre os controles (px / DIP) */
  maxRequestedPx: number;
  maxRequestedDip: number;
  /** maior deslocamento do campo, amostrado numa grade (px / DIP), já com o fator de segurança */
  fieldMaxPx: number;
  fieldMaxDip: number;
}

export interface DeformationDiagnostics {
  ipdPx: number;
  operators: OperatorDiag[];
  totalControls: number;
  totalAnchors: number;
  safetyScale: number;
  minJacobian: number;
  shadingBlobs: number;
  /** deslocamento dos landmarks da malha (468) após a deformação */
  landmarks: { maxPx: number; maxDip: number; movedOver1px: number; top: { index: number; name: string; px: number; dip: number }[] };
  warnings: string[];
}

function fieldMax(field: NonNullable<Deformation2D['ops'][number]['field']>, bbox: [number, number, number, number], step: number, scale: number): number {
  let m = 0;
  const out = new Float64Array(2);
  for (let y = bbox[1]; y <= bbox[3]; y += step)
    for (let x = bbox[0]; x <= bbox[2]; x += step) {
      out[0] = 0;
      out[1] = 0;
      evalRbf(field, [x, y], out);
      m = Math.max(m, Math.hypot(out[0], out[1]));
    }
  return m * scale;
}

export function diagnoseDeformation(def: Deformation2D, g: ViewGeom): DeformationDiagnostics {
  const ipd = g.ipd3d;
  const sc = def.safetyScale;
  const warnings: string[] = [];
  const operators: OperatorDiag[] = def.ops.map((op) => {
    const out = new Float64Array(2);
    const tol = 0.03 * op.radiusPx;
    const others = [...op.controls.map((c) => ({ i: c.i, p: c.p })), ...op.anchors];
    const controls: ControlDiag[] = op.controls.map((c) => {
      out.fill(0);
      if (op.field) evalRbf(op.field, c.p, out);
      const ax = out[0] * sc, ay = out[1] * sc;
      const rm = Math.hypot(c.dPx[0], c.dPx[1]);
      const am = Math.hypot(ax, ay);
      const fid = rm > 1e-9 ? (ax * c.dPx[0] + ay * c.dPx[1]) / (rm * rm) : 1;
      let near: ControlDiag['nearestAnchor'] = null;
      for (const a of op.anchors) {
        const d = Math.hypot(a.p[0] - c.p[0], a.p[1] - c.p[1]) / ipd;
        if (!near || d < near.distDip) near = { index: a.i, name: landmarkName(a.i), distDip: d };
      }
      return {
        index: c.i,
        name: landmarkName(c.i),
        requestedDip: c.dip,
        requestedPx: c.dPx,
        requestedMagPx: rm,
        appliedPx: [ax, ay],
        appliedMagPx: am,
        fidelity: fid,
        merged: others.some((o) => o.i !== c.i && Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) < tol),
        nearestAnchor: near,
      };
    });
    const active = controls.filter((c) => c.requestedMagPx > 1e-9);
    const isolated = active.filter((c) => !c.merged);
    let fMax = 0;
    if (op.field && def.bbox) fMax = fieldMax(op.field, def.bbox, Math.max(1, ipd / 40), sc);
    const od: OperatorDiag = {
      id: op.id,
      controls,
      activeControls: active.length,
      anchors: op.anchors.length,
      hiddenControls: op.hiddenControls,
      radiusDip: op.radiusDip,
      radiusPx: op.radiusPx,
      minControlAnchorDip: active.length ? Math.min(...active.map((c) => c.nearestAnchor?.distDip ?? Infinity)) : null,
      minFidelity: isolated.length ? Math.min(...isolated.map((c) => c.fidelity)) : null,
      mergedControls: active.length - isolated.length,
      maxRequestedPx: Math.max(0, ...controls.map((c) => c.requestedMagPx)),
      maxRequestedDip: Math.max(0, ...controls.map((c) => c.requestedMagPx / ipd)),
      fieldMaxPx: fMax,
      fieldMaxDip: fMax / ipd,
    };
    if (od.minFidelity !== null && od.minFidelity < 0.7) warnings.push(`${op.id}: fidelidade mínima ${(od.minFidelity * 100).toFixed(0)}% — âncoras ou controles vizinhos estão diluindo o deslocamento`);
    if (od.minControlAnchorDip !== null && od.minControlAnchorDip < 0.04) warnings.push(`${op.id}: âncora a ${od.minControlAnchorDip.toFixed(3)} DIP de um controle — gradiente muito forte`);
    if (od.hiddenControls.length) warnings.push(`${op.id}: ${od.hiddenControls.length} controle(s) oculto(s) nesta vista (não participam)`);
    return od;
  });
  if (sc < 1) warnings.push(`trava de segurança reduziu a intensidade para ${(sc * 100).toFixed(0)}% (jacobiano mínimo ${def.minJacobian.toFixed(2)})`);
  // deslocamento dos landmarks da malha
  const orig = g.lm;
  const moved = def.ops.some((o) => o.field) ? deformLandmarks2D(orig, def) : orig;
  const list: { index: number; px: number }[] = [];
  for (let i = 0; i < 468; i++) {
    const px = Math.hypot(moved[i * 3] - orig[i * 3], moved[i * 3 + 1] - orig[i * 3 + 1]);
    list.push({ index: i, px });
  }
  list.sort((a, b) => b.px - a.px);
  return {
    ipdPx: ipd,
    operators,
    totalControls: operators.reduce((s, o) => s + o.activeControls, 0),
    totalAnchors: operators.reduce((s, o) => s + o.anchors, 0),
    safetyScale: sc,
    minJacobian: def.minJacobian,
    shadingBlobs: def.shading.length,
    landmarks: {
      maxPx: list[0]?.px ?? 0,
      maxDip: (list[0]?.px ?? 0) / ipd,
      movedOver1px: list.filter((l) => l.px > 1).length,
      top: list.slice(0, 8).map((l) => ({ index: l.index, name: landmarkName(l.index), px: l.px, dip: l.px / ipd })),
    },
    warnings,
  };
}

/** Diferença visual entre duas imagens RGBA do mesmo tamanho. */
export interface PixelDiff {
  width: number;
  height: number;
  changedPixels: number;
  /** fração de pixels com variação acima do limiar */
  changedFraction: number;
  maxDelta: number;
  meanDeltaChanged: number;
  /** caixa (x0,y0,x1,y1) dos pixels alterados; null se nenhum */
  bbox: [number, number, number, number] | null;
}

export function pixelDiff(a: ArrayLike<number>, b: ArrayLike<number>, width: number, height: number, threshold = 6): PixelDiff {
  let changed = 0, maxD = 0, sum = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < width * height; i++) {
    const d = Math.max(Math.abs(a[i * 4] - b[i * 4]), Math.abs(a[i * 4 + 1] - b[i * 4 + 1]), Math.abs(a[i * 4 + 2] - b[i * 4 + 2]));
    if (d > maxD) maxD = d;
    if (d > threshold) {
      changed++;
      sum += d;
      const x = i % width, y = (i / width) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return {
    width,
    height,
    changedPixels: changed,
    changedFraction: changed / (width * height),
    maxDelta: maxD,
    meanDeltaChanged: changed ? sum / changed : 0,
    bbox: changed ? [x0, y0, x1, y1] : null,
  };
}

/** Deslocamento máximo e médio (px) entre duas listas de landmarks (apenas os 468 da malha). */
export function landmarkShift(a: LandmarkArray, b: LandmarkArray): { maxPx: number; meanPx: number } {
  let m = 0, s = 0;
  for (let i = 0; i < Math.min(468, LANDMARK_COUNT); i++) {
    const d = Math.hypot(a[i * 3] - b[i * 3], a[i * 3 + 1] - b[i * 3 + 1]);
    m = Math.max(m, d);
    s += d;
  }
  return { maxPx: m, meanPx: s / 468 };
}

/** Diagnóstico exportável: sem fotos e sem coordenadas absolutas do rosto. */
export function diagnosticsToJson(d: DeformationDiagnostics, extra: Record<string, unknown> = {}): string {
  return JSON.stringify(
    {
      generator: 'FACEFORM AI — diagnóstico do motor de deformação',
      note: 'Sem fotografias e sem coordenadas absolutas do rosto: apenas índices de landmarks e vetores de deslocamento.',
      ...extra,
      ...d,
      operators: d.operators.map((o) => ({
        ...o,
        controls: o.controls.map(({ requestedPx, appliedPx, ...c }) => ({ ...c, requestedPx, appliedPx })),
      })),
    },
    null,
    2,
  );
}


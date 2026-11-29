/** Desenho das camadas de análise sobre a foto (coordenadas da imagem, traço constante na tela). */
import { apparentGonion, type Measurement } from '../../core/analysis/measurements';
import type { ViewAnalysis } from '../../core/analysis/analyzeView';
import { fromFrame, reflect, toFrame } from '../../core/analysis/faceFrame';
import {
  FACE_OVAL, JAW_L, JAW_R, LM, REGION_LABEL, REGION_POLYGONS_CENTER, REGION_POLYGONS_R, SYMMETRY_REGION_PAIRS_R, mirrorIndex, mirrorList, type RegionId,
} from '../../core/landmarks/anatomy';
import { FACE_TRIANGLES } from '../../core/landmarks/canonicalMesh';
import type { SkinReport } from '../../core/skin/analysis';
import type { Vec2 } from '../../core/types';
import { LAYER_META, type LayerId, type LayerState } from '../../app/store';

export interface OverlayOpts {
  /** pixels de tela por pixel da imagem (para traço constante) */
  scale: number;
  layers: Record<LayerId, LayerState>;
  selected: Measurement | null;
  skin: SkinReport | null;
  selectedPoint: number | null;
  showLabels: boolean;
}

/** Pontos de referência exibidos/selecionáveis com nome anatômico. */
export const KEY_POINTS: { i: number; name: string }[] = [
  { i: LM.meshTop, name: 'Limite superior da malha (não é a linha do cabelo)' },
  { i: LM.glabella, name: 'Glabela' },
  { i: LM.nasion, name: 'Násio (raiz nasal)' },
  { i: LM.pronasale, name: 'Pronasal (ponta do nariz)' },
  { i: LM.subnasale, name: 'Subnasal' },
  { i: LM.labraleSuperius, name: 'Lábio superior (labial superior)' },
  { i: LM.stomionSup, name: 'Estômio superior' },
  { i: LM.labraleInferius, name: 'Lábio inferior (labial inferior)' },
  { i: LM.sublabiale, name: 'Sublabial' },
  { i: LM.pogonion, name: 'Pogônio (projeção do queixo)' },
  { i: LM.menton, name: 'Mento (ponto mais baixo do queixo)' },
  { i: LM.rExocanthion, name: 'Canto externo do olho direito' },
  { i: LM.rEndocanthion, name: 'Canto interno do olho direito' },
  { i: LM.lEndocanthion, name: 'Canto interno do olho esquerdo' },
  { i: LM.lExocanthion, name: 'Canto externo do olho esquerdo' },
  { i: LM.rIris, name: 'Centro da pupila direita' },
  { i: LM.lIris, name: 'Centro da pupila esquerda' },
  { i: LM.rAla, name: 'Asa nasal direita' },
  { i: LM.lAla, name: 'Asa nasal esquerda' },
  { i: LM.rCheilion, name: 'Comissura labial direita' },
  { i: LM.lCheilion, name: 'Comissura labial esquerda' },
  { i: LM.rZygion, name: 'Contorno zigomático direito' },
  { i: LM.lZygion, name: 'Contorno zigomático esquerdo' },
  { i: LM.rMalar, name: 'Região malar direita' },
  { i: LM.lMalar, name: 'Região malar esquerda' },
  { i: LM.rBrowHead, name: 'Cabeça da sobrancelha direita' },
  { i: LM.lBrowHead, name: 'Cabeça da sobrancelha esquerda' },
  { i: LM.rBrowTail, name: 'Cauda da sobrancelha direita' },
  { i: LM.lBrowTail, name: 'Cauda da sobrancelha esquerda' },
];

const P = (a: ViewAnalysis, i: number): Vec2 => ({ x: a.landmarks[i * 3], y: a.landmarks[i * 3 + 1] });
const valid = (p: Vec2) => Number.isFinite(p.x) && Number.isFinite(p.y);

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function line(g: CanvasRenderingContext2D, a: Vec2, b: Vec2) {
  if (!valid(a) || !valid(b)) return;
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke();
}

function poly(g: CanvasRenderingContext2D, pts: Vec2[], close = true) {
  if (pts.some((p) => !valid(p))) return;
  g.beginPath();
  pts.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  if (close) g.closePath();
}

function dot(g: CanvasRenderingContext2D, p: Vec2, r: number) {
  if (!valid(p)) return;
  g.beginPath();
  g.arc(p.x, p.y, r, 0, Math.PI * 2);
  g.fill();
}

function label(g: CanvasRenderingContext2D, text: string, p: Vec2, s: number, color: string) {
  g.save();
  g.font = `${12 / s}px Inter, system-ui, sans-serif`;
  const w = g.measureText(text).width;
  g.fillStyle = 'rgba(11,12,14,0.72)';
  g.fillRect(p.x - 3 / s, p.y - 11 / s, w + 6 / s, 15 / s);
  g.fillStyle = color;
  g.fillText(text, p.x, p.y);
  g.restore();
}

/** Linha perpendicular ao eixo facial passando por p, com meia-largura hw (px). */
function crossLine(a: ViewAnalysis, p: Vec2, hw: number): [Vec2, Vec2] {
  const f = a.frame;
  const q = toFrame(p, f);
  return [fromFrame({ x: q.x - hw, y: q.y }, f), fromFrame({ x: q.x + hw, y: q.y }, f)];
}

export function drawOverlays(g: CanvasRenderingContext2D, a: ViewAnalysis, o: OverlayOpts) {
  const s = o.scale;
  const L = o.layers;
  const on = (id: LayerId) => L[id].on;
  const style = (id: LayerId, w = 1.5, dash: number[] = []) => {
    g.globalAlpha = L[id].opacity;
    g.strokeStyle = LAYER_META[id].color;
    g.fillStyle = LAYER_META[id].color;
    g.lineWidth = w / s;
    g.setLineDash(dash.map((d) => d / s));
  };
  const isFrontal = a.view === 'frontal';
  const hasLm = Number.isFinite(a.landmarks[0]);
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';

  if (hasLm && on('mesh')) {
    style('mesh', 0.6);
    g.beginPath();
    for (let t = 0; t < FACE_TRIANGLES.length; t += 3) {
      const p0 = P(a, FACE_TRIANGLES[t]), p1 = P(a, FACE_TRIANGLES[t + 1]), p2 = P(a, FACE_TRIANGLES[t + 2]);
      g.moveTo(p0.x, p0.y);
      g.lineTo(p1.x, p1.y);
      g.lineTo(p2.x, p2.y);
      g.closePath();
    }
    g.stroke();
  }

  if (hasLm && on('regions')) {
    const all: [RegionId, number[]][] = [];
    for (const [r, pl] of Object.entries(REGION_POLYGONS_R)) {
      all.push([r as RegionId, pl!]);
      all.push([r as RegionId, mirrorList(pl!)]);
    }
    for (const [r, pl] of Object.entries(REGION_POLYGONS_CENTER)) all.push([r as RegionId, pl!]);
    style('regions', 1);
    for (const [r, pl] of all) {
      const pts = pl.map((i) => P(a, i));
      poly(g, pts);
      g.globalAlpha = L.regions.opacity * 0.35;
      g.fill();
      g.globalAlpha = L.regions.opacity;
      g.stroke();
      if (o.showLabels) {
        const c = pts.reduce((acc, p) => ({ x: acc.x + p.x / pts.length, y: acc.y + p.y / pts.length }), { x: 0, y: 0 });
        label(g, REGION_LABEL[r].split(' (')[0], c, s, '#e9e6e1');
      }
    }
  }

  if (hasLm && on('malar')) {
    style('malar', 1);
    for (const key of ['malar', 'infraorbital', 'nasolabial'] as const) {
      for (const pl of [REGION_POLYGONS_R[key]!, mirrorList(REGION_POLYGONS_R[key]!)]) {
        poly(g, pl.map((i) => P(a, i)));
        g.globalAlpha = L.malar.opacity * (key === 'malar' ? 0.45 : 0.25);
        g.fill();
        g.globalAlpha = L.malar.opacity;
        g.stroke();
      }
    }
  }

  if (hasLm && isFrontal && on('axis')) {
    style('axis', 1.4, [6, 5]);
    const top = a.trichion?.point ?? P(a, LM.meshTop);
    const tY = toFrame(top, a.frame).y - 0.1 * a.frame.ipd;
    const bY = toFrame(P(a, LM.menton), a.frame).y + 0.15 * a.frame.ipd;
    const x0 = 0;
    line(g, fromFrame({ x: x0, y: tY }, a.frame), fromFrame({ x: x0, y: bY }, a.frame));
  }

  if (hasLm && isFrontal && on('thirds')) {
    const hw = 1.25 * a.frame.ipd;
    const levels: { p: Vec2; name: string; dashed: boolean }[] = [];
    if (a.trichion) levels.push({ p: a.trichion.point, name: a.trichion.provenance === 'manual' ? 'Linha do cabelo (manual)' : 'Linha do cabelo (estimada)', dashed: a.trichion.provenance !== 'manual' });
    levels.push({ p: P(a, LM.glabella), name: 'Glabela', dashed: false });
    levels.push({ p: P(a, LM.subnasale), name: 'Subnasal', dashed: false });
    levels.push({ p: P(a, LM.menton), name: 'Mento', dashed: false });
    for (const lv of levels) {
      style('thirds', 1.3, lv.dashed ? [5, 5] : []);
      const [l, r] = crossLine(a, lv.p, hw);
      line(g, l, r);
      if (o.showLabels) label(g, lv.name, { x: r.x + 4 / s, y: r.y + 4 / s }, s, LAYER_META.thirds.color);
    }
    const get = (id: string) => a.measurements.find((m) => m.id === id);
    const pairs: [string, Vec2, Vec2][] = [
      ['upperThird', a.trichion?.point ?? P(a, LM.meshTop), P(a, LM.glabella)],
      ['middleThird', P(a, LM.glabella), P(a, LM.subnasale)],
      ['lowerThird', P(a, LM.subnasale), P(a, LM.menton)],
    ];
    for (const [id, p1, p2] of pairs) {
      const m = get(id);
      if (!m || m.value === null) continue;
      const [l1] = crossLine(a, p1, hw), [l2] = crossLine(a, p2, hw);
      label(g, `${m.value.toFixed(0)}%`, { x: (l1.x + l2.x) / 2 - 30 / s, y: (l1.y + l2.y) / 2 }, s, LAYER_META.thirds.color);
    }
  }

  if (hasLm && isFrontal && on('horizontals')) {
    style('horizontals', 1.2);
    const hw = 1.3 * a.frame.ipd;
    for (const i of [LM.rIris, LM.rCheilion]) {
      const pp = i === LM.rIris ? { x: (P(a, LM.rIris).x + P(a, LM.lIris).x) / 2, y: (P(a, LM.rIris).y + P(a, LM.lIris).y) / 2 } : { x: (P(a, LM.rCheilion).x + P(a, LM.lCheilion).x) / 2, y: (P(a, LM.rCheilion).y + P(a, LM.lCheilion).y) / 2 };
      const [l, r] = crossLine(a, pp, hw);
      line(g, l, r);
    }
    style('horizontals', 1, [3, 4]);
    const yTop = toFrame(P(a, LM.glabella), a.frame).y, yBot = toFrame(P(a, LM.subnasale), a.frame).y;
    for (const i of [LM.rZygion, LM.rExocanthion, LM.rEndocanthion, LM.lEndocanthion, LM.lExocanthion, LM.lZygion]) {
      const x = toFrame(P(a, i), a.frame).x;
      line(g, fromFrame({ x, y: yTop }, a.frame), fromFrame({ x, y: yBot }, a.frame));
    }
  }

  if (hasLm && isFrontal && on('symmetry')) {
    style('symmetry', 1.1);
    for (const pairs of Object.values(SYMMETRY_REGION_PAIRS_R)) {
      for (const r of pairs) {
        const ref = reflect(P(a, r), a.frame.origin, a.frame.ey);
        const l = P(a, mirrorIndex(r));
        line(g, ref, l);
        g.beginPath();
        g.arc(ref.x, ref.y, 3 / s, 0, Math.PI * 2);
        g.stroke();
        dot(g, l, 2 / s);
      }
    }
  }

  if (hasLm && on('jaw')) {
    style('jaw', 1.8);
    poly(g, JAW_R.map((i) => P(a, i)), false);
    g.stroke();
    poly(g, JAW_L.map((i) => P(a, i)), false);
    g.stroke();
    if (isFrontal) {
      for (const side of ['R', 'L'] as const) {
        const gn = apparentGonion(a.landmarks, side);
        dot(g, P(a, gn.index), 4 / s);
        if (o.showLabels) label(g, `${gn.angle.toFixed(0)}°`, { x: P(a, gn.index).x + (side === 'R' ? -38 : 8) / s, y: P(a, gn.index).y }, s, LAYER_META.jaw.color);
      }
    }
  }

  if (hasLm && isFrontal && on('nose')) {
    style('nose', 1.4);
    line(g, P(a, LM.rAla), P(a, LM.lAla));
    line(g, P(a, LM.rEndocanthion), P(a, LM.lEndocanthion));
    style('nose', 1, [4, 4]);
    for (const i of [LM.rEndocanthion, LM.lEndocanthion]) {
      const q = toFrame(P(a, i), a.frame);
      line(g, P(a, i), fromFrame({ x: q.x, y: toFrame(P(a, LM.rAla), a.frame).y }, a.frame));
    }
    line(g, P(a, LM.nasion), P(a, LM.subnasale));
  }

  if (on('hairline') && isFrontal && a.trichion) {
    style('hairline', 1.5, a.trichion.provenance === 'manual' ? [] : [5, 4]);
    const [l, r] = crossLine(a, a.trichion.point, 0.6 * a.frame.ipd);
    line(g, l, r);
    g.fillStyle = LAYER_META.hairline.color;
    dot(g, a.trichion.point, 5 / s);
  }

  if (hasLm && on('points')) {
    style('points', 1);
    for (const kp of KEY_POINTS) {
      const p = P(a, kp.i);
      g.fillStyle = kp.i === o.selectedPoint ? '#c9a96e' : LAYER_META.points.color;
      dot(g, p, (kp.i === o.selectedPoint ? 5 : 3) / s);
    }
  }
  // pontos de perfil marcados manualmente
  if (a.manualPoints) {
    style('points', 1);
    for (const [k, mp] of Object.entries(a.manualPoints)) {
      if (!mp || k === 'trichion') continue;
      g.fillStyle = '#c9a96e';
      dot(g, mp.point, 4 / s);
      if (o.showLabels) label(g, k, { x: mp.point.x + 6 / s, y: mp.point.y }, s, '#c9a96e');
    }
  }

  if (o.skin && isFrontal && on('skinMap')) {
    style('skinMap', 1.2);
    for (const sp of o.skin.spots) {
      g.beginPath();
      g.arc(sp.x, sp.y, Math.max(3 / s, sp.r * 1.6), 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = rgba('#d98c8c', 0.8);
    for (const rp of o.skin.rednessPoints) dot(g, rp, 3 / s);
  }

  if (on('distances') && o.selected) {
    const m = o.selected;
    style('distances', 2.2);
    for (const sg of m.overlay.segments) {
      line(g, sg.a, sg.b);
      g.fillStyle = LAYER_META.distances.color;
      dot(g, sg.a, 3 / s);
      dot(g, sg.b, 3 / s);
    }
    for (const p of m.overlay.points) dot(g, p, 4 / s);
    if (m.overlay.segments[0] && m.value !== null) {
      const sg = m.overlay.segments[0];
      label(g, m.label, { x: (sg.a.x + sg.b.x) / 2 + 8 / s, y: (sg.a.y + sg.b.y) / 2 }, s, LAYER_META.distances.color);
    }
  }

  // contorno facial discreto sempre visível quando há landmarks (referência de alinhamento)
  if (hasLm && !on('mesh') && !on('regions')) {
    g.globalAlpha = 0.18;
    g.strokeStyle = '#e9e6e1';
    g.lineWidth = 1 / s;
    g.setLineDash([]);
    poly(g, FACE_OVAL.map((i) => P(a, i)));
    g.stroke();
  }
  g.restore();
}

/** Ponto-chave mais próximo (para seleção por toque). */
export function hitKeyPoint(a: ViewAnalysis, p: Vec2, radiusImg: number): number | null {
  let best: number | null = null;
  let bd = radiusImg;
  for (const kp of KEY_POINTS) {
    const q = P(a, kp.i);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) {
      bd = d;
      best = kp.i;
    }
  }
  return best;
}

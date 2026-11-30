import { describe, expect, it } from 'vitest';
import { rotationOf } from '../../src/core/capture/pose';
import { computeFaceFrame } from '../../src/core/analysis/faceFrame';
import { computeMeasurements } from '../../src/core/analysis/measurements';
import { JAW_R, mirrorIndex } from '../../src/core/landmarks/anatomy';
import { CANONICAL_VERTICES } from '../../src/core/landmarks/canonicalMesh';
import { polygonMask } from '../../src/core/geometry/raster';
import { pt } from '../../src/core/geometry/vec';
import { buildCalibrated } from '../../src/core/simulation/calibration';
import { renderReference } from '../../src/core/simulation/cpuWarp';
import { buildDeformation2D, deformLandmarks2D, makeViewGeom, type ViewGeom } from '../../src/core/simulation/deformation';
import { DEPTH_OVERLAP_TOL_DIP, INTERACTIONS, INDEPENDENT, LANDMARK_GROUPS } from '../../src/core/simulation/interactions';
import { INTERACTION_WEIGHTS } from '../../src/core/simulation/interactionWeights';
import { MODEL_LABEL, PROCEDURES, type SimParams } from '../../src/core/simulation/operators';
import { CANON_IPD, CANON_NORMALS, volumeControls } from '../../src/core/simulation/volume';
import { REGION_POLYGONS_R, mirrorList } from '../../src/core/landmarks/anatomy';
import { loadFixture } from './helpers';

const GEO = PROCEDURES.filter((p) => p.kind === 'geometric' && p.category !== 'aging');
const levels = (p: (typeof GEO)[number]) => p.params.flatMap((q) => (q.min < 0 ? [{ q, v: q.max }, { q, v: q.min }] : [{ q, v: q.max }]));

describe('auditoria de operadores: estrutura', () => {
  it('todo procedimento declara o tipo de modelo; ilustrativos usam luz/sombra ou pele', () => {
    for (const p of PROCEDURES) {
      expect(p.models.length, p.id).toBeGreaterThan(0);
      for (const m of p.models) expect(MODEL_LABEL[m]).toBeDefined();
      if (p.illustrative) expect(p.models.some((m) => m === 'luzSombra' || m === 'pele'), `${p.id} é ilustrativo`).toBe(true);
    }
  });
  it('controles e âncoras usam só vértices da malha, são fechados sob espelhamento e simétricos', () => {
    for (const p of GEO) {
      const o = buildCalibrated(p.id, Object.fromEntries(p.params.map((q) => [q.id, q.max])))!;
      const ci = new Map(o.controls.map((c) => [c.i, c.d]));
      for (const [i, d] of ci) {
        expect(i, `${p.id} controle ${i}`).toBeLessThan(468);
        const m = mirrorIndex(i);
        expect(ci.has(m), `${p.id}: controle ${i} sem espelho ${m}`).toBe(true);
        ci.get(m)!.forEach((v, k) => expect(Math.abs(v - d[k]), `${p.id}: deslocamento assimétrico em ${i}`).toBeLessThan(1e-9));
      }
      const an = new Set(o.anchors);
      for (const a of an) if (a < 468) expect(an.has(mirrorIndex(a)), `${p.id}: âncora ${a} sem espelho`).toBe(true);
    }
  });
});

describe('auditoria de operadores: sem viés esquerda/direita no motor (rosto canônico simétrico, giro 0)', () => {
  // rosto exatamente simétrico: a malha canônica projetada em pixels
  const s = 20, cx = 400, cy = 400;
  const lm = new Float64Array(478 * 3);
  for (let i = 0; i < 468; i++) { lm[i * 3] = cx + s * CANONICAL_VERTICES[i * 3]; lm[i * 3 + 1] = cy - s * CANONICAL_VERTICES[i * 3 + 1]; lm[i * 3 + 2] = -s * CANONICAL_VERTICES[i * 3 + 2]; }
  const mid = (a: number, b: number, k: number) => (lm[a * 3 + k] + lm[b * 3 + k]) / 2;
  for (const [base, a, b] of [[468, 33, 133], [473, 263, 362]] as const) for (let j = 0; j < 5; j++) for (let k = 0; k < 3; k++) lm[(base + j) * 3 + k] = mid(a, b, k) + (j && k < 2 ? (j % 2 ? 4 : -4) * (k === (j > 2 ? 1 : 0) ? 1 : 0) : 0);
  const g: ViewGeom = makeViewGeom(lm, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  for (const p of GEO) {
    for (const { q, v } of levels(p)) {
      it(`${p.id}.${q.id}=${v}: deslocamento do lado direito = espelho do esquerdo (≤ 0,004 DIP)`, () => {
        const def = buildDeformation2D({ [p.id]: { [q.id]: v } }, g);
        const mv = deformLandmarks2D(lm, def);
        let worst = 0;
        for (let i = 0; i < 468; i++) {
          const m = mirrorIndex(i);
          if (m === i || Math.abs(lm[i * 3] - cx) < 1) continue; // linha média
          const ux = mv[i * 3] - lm[i * 3], uy = mv[i * 3 + 1] - lm[i * 3 + 1], mx = mv[m * 3] - lm[m * 3], my = mv[m * 3 + 1] - lm[m * 3 + 1];
          worst = Math.max(worst, Math.hypot(ux + mx, uy - my) / g.ipd3d);
        }
        expect(worst).toBeLessThan(0.004);
      });
    }
  }
});

describe('independência de estruturas vizinhas (frontal, 45° e −45°; 100% de cada parâmetro)', () => {
  const views = { frontal: 'business-person', 'oblíqua +45°': 'synthetic/synthetic_yaw45', 'oblíqua −45°': 'synthetic/synthetic_yaw-45' } as const;
  for (const [name, fx] of Object.entries(views)) {
    const { detection } = loadFixture(fx);
    const lm = detection.landmarks;
    const g = makeViewGeom(lm, rotationOf(detection.matrix!));
    for (const p of GEO) {
      const rule = INDEPENDENT[p.id];
      for (const { q, v } of levels(p)) {
        it(`${p.id}.${q.id}=${v} [${name}]: ${rule.fixed.join(', ')} ficam fixos`, () => {
          const def = buildDeformation2D({ [p.id]: { [q.id]: v } }, g);
          const mv = deformLandmarks2D(lm, def);
          const overlap = new Set(def.ops.flatMap((o) => o.gatedAnchors));
          for (const grp of rule.fixed) {
            for (const i of LANDMARK_GROUPS[grp]) {
              const d = Math.hypot(mv[i * 3] - lm[i * 3], mv[i * 3 + 1] - lm[i * 3 + 1]) / g.ipd3d;
              // pontos visíveis e na mesma profundidade: estrito; sobreposição de profundidade (lado distante/oculto): limite documentado
              const deep = overlap.has(i) || g.visible[i] !== 1;
              expect(d, `${grp} #${i}${deep ? ' (sobreposição de profundidade)' : ''} — ${rule.reason}`).toBeLessThanOrEqual(deep ? DEPTH_OVERLAP_TOL_DIP : rule.tolDip);
            }
          }
        });
      }
    }
  }
});

describe('modelo de volume (pico gaussiano ao longo da normal)', () => {
  const center = [117, 118, 123, 50];
  const vc = volumeControls({ centers: [center, mirrorList(center)], sigmaDip: 0.13, amountDip: 0.1 });
  it('pesos gaussianos decrescem com a distância ao centro e respeitam o corte', () => {
    for (const c of vc) {
      expect(c.w).toBeCloseTo(Math.exp(-(c.dist * c.dist) / (2 * 0.13 * 0.13)), 12);
      expect(c.w).toBeGreaterThanOrEqual(0.12);
    }
    const sorted = [...vc].sort((a, b) => a.dist - b.dist);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].w).toBeLessThanOrEqual(sorted[i - 1].w + 1e-12);
  });
  it('o deslocamento segue a normal canônica e tem módulo = pico × peso', () => {
    for (const c of vc) {
      const n = [CANON_NORMALS[c.i * 3], CANON_NORMALS[c.i * 3 + 1], CANON_NORMALS[c.i * 3 + 2]];
      const out = CANONICAL_VERTICES[c.i * 3] >= 0 ? 1 : -1;
      expect(Math.hypot(...c.d)).toBeCloseTo(0.1 * c.w, 9);
      expect(c.d[0]).toBeCloseTo(0.1 * c.w * n[0] * out, 9);
      expect(c.d[1]).toBeCloseTo(-0.1 * c.w * n[1], 9);
      expect(c.d[2]).toBeCloseTo(0.1 * c.w * n[2], 9);
    }
  });
  it('é simétrico e a redução de volume é o oposto exato do aumento', () => {
    const by = new Map(vc.map((c) => [c.i, c]));
    for (const c of vc) { const m = by.get(mirrorIndex(c.i)); expect(m, `espelho de ${c.i}`).toBeDefined(); expect(Math.hypot(...m!.d)).toBeCloseTo(Math.hypot(...c.d), 6); }
    const neg = volumeControls({ centers: [center, mirrorList(center)], sigmaDip: 0.13, amountDip: -0.1 });
    neg.forEach((c, k) => c.d.forEach((v, j) => expect(v).toBeCloseTo(-vc[k].d[j], 12)));
  });
  it('a bossa aparece como projeção para a frente: componente z domina nas normais frontais', () => {
    const peak = vc.reduce((a, b) => (b.w > a.w ? b : a));
    expect(peak.d[2]).toBeGreaterThan(0); // para a frente
    expect(CANON_IPD).toBeGreaterThan(4);
  });
  it('malar e bochecha: aumento e redução sem dobras da malha em 3 vistas (trava de segurança ≥ 75%)', () => {
    for (const fx of ['business-person', 'synthetic/synthetic_yaw45', 'synthetic/synthetic_yaw-45']) {
      const { detection } = loadFixture(fx);
      const g = makeViewGeom(detection.landmarks, rotationOf(detection.matrix!));
      for (const params of [{ malar: { intensity: 1 } }, { cheek: { volume: 1 } }, { cheek: { volume: -1 } }] as SimParams[]) {
        const def = buildDeformation2D(params, g);
        // fixar o nariz (âncoras) em vistas oblíquas custa amplitude: a trava de segurança limita malar a ≈ 77% em +45°
        expect(def.safetyScale).toBeGreaterThanOrEqual(0.75);
        expect(def.minJacobian).toBeGreaterThanOrEqual(0.35);
      }
    }
  });
});

describe('interações anatômicas: regras, pesos e verificação', () => {
  const { detection, image } = loadFixture('business-person');
  const lm = detection.landmarks;
  const g = makeViewGeom(lm, rotationOf(detection.matrix!));

  it('toda regra tem justificativa e forma de verificação; pesos numéricos vêm da fonte única', () => {
    for (const r of INTERACTIONS) { expect(r.rationale.length).toBeGreaterThan(20); expect(r.verifiedBy.length).toBeGreaterThan(10); }
    const o = buildCalibrated('malar', { intensity: 1 })!;
    expect(o.surface!.infraorbitalShadow).toBeCloseTo(INTERACTION_WEIGHTS.malarToInfraorbitalShadow, 12);
    expect(o.surface!.nasolabialShadow).toBeCloseTo(INTERACTION_WEIGHTS.malarToNasolabialShadow, 12);
    expect(o.shading.some((s) => s.kind === 'fill' && Math.abs(s.amount - INTERACTION_WEIGHTS.malarToInfraorbitalShadow) < 1e-12)).toBe(true);
  });

  it('malar → infraorbital: sombra infraorbital escurecida clareia com o volume malar; sem malar nada muda', () => {
    // escurece a região infraorbital (simula olheira por depressão) e renderiza com o sombreamento do operador
    const dark = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
    const poly = [REGION_POLYGONS_R.infraorbital!, mirrorList(REGION_POLYGONS_R.infraorbital!)].map((idx) => idx.map((i) => pt(lm, i)));
    const mask = polygonMask(image.width, image.height, poly);
    for (let i = 0; i < mask.length; i++) if (mask[i]) for (let c = 0; c < 3; c++) dark.data[i * 4 + c] *= 0.72;
    const lumOf = (img: { data: ArrayLike<number> }) => { let s = 0, n = 0; for (let i = 0; i < mask.length; i++) if (mask[i]) { s += 0.2126 * img.data[i * 4] + 0.7152 * img.data[i * 4 + 1] + 0.0722 * img.data[i * 4 + 2]; n++; } return s / n; };
    const base = lumOf(dark);
    const none = renderReference(dark, buildDeformation2D({}, g), lm, g.ipd3d).image;
    const with1 = renderReference(dark, buildDeformation2D({ malar: { intensity: 1 } }, g), lm, g.ipd3d).image;
    const half = renderReference(dark, buildDeformation2D({ malar: { intensity: 0.5 } }, g), lm, g.ipd3d).image;
    expect(lumOf(none)).toBeCloseTo(base, 6);
    expect(lumOf(with1)).toBeGreaterThan(base + 0.5);
    expect(lumOf(with1)).toBeGreaterThan(lumOf(half)); // proporcional ao volume
  });

  it('brow → abertura do olhar: a medida de altura da sobrancelha aumenta e os olhos não se movem', () => {
    const a0 = detection;
    const frame0 = computeFaceFrame(a0.landmarks);
    const q = { regionFactor: {}, expressionFlags: [], checks: [], measurable: true };
    const pose = { yaw: 0, pitch: 0, roll: 0, source: 'matrix' as const };
    const m0 = computeMeasurements({ lm, unc: null, frame: frame0, view: 'frontal', pose, quality: q, trichion: null }).find((m) => m.id === 'browHeight')!.value!;
    const mv = deformLandmarks2D(lm, buildDeformation2D({ brow: { intensity: 1 } }, g));
    const m1 = computeMeasurements({ lm: mv, unc: null, frame: computeFaceFrame(mv), view: 'frontal', pose, quality: q, trichion: null }).find((m) => m.id === 'browHeight')!.value!;
    expect(m1).toBeGreaterThan(m0 + 2); // pontos % da DIP (medido: +3,4)
  });

  it('mandíbula/contorno + mento juntos: contorno contínuo e sem amplificação pela combinação', () => {
    // continuidade = razão de Lipschitz do deslocamento ao longo do contorno, |Δu|/|Δx| entre landmarks consecutivos
    // (< 1 ⇒ o contorno não se dobra; medido ≤ 0,19) e a combinação não amplifica o pior caso individual
    const lip = (params: SimParams) => {
      const mv = deformLandmarks2D(lm, buildDeformation2D(params, g));
      return Math.max(...JAW_R.slice(1).map((i, k) => { const a = JAW_R[k]; return Math.hypot((mv[i * 3] - lm[i * 3]) - (mv[a * 3] - lm[a * 3]), (mv[i * 3 + 1] - lm[i * 3 + 1]) - (mv[a * 3 + 1] - lm[a * 3 + 1])) / Math.hypot(lm[i * 3] - lm[a * 3], lm[i * 3 + 1] - lm[a * 3 + 1]); }));
    };
    const chin = { chin: { length: 1, projection: 1 } };
    for (const other of [{ jaw: { intensity: 1, angle: 1 } }, { contour: { intensity: 1 } }] as SimParams[]) {
      const both = lip({ ...other, ...chin }), a = lip(other), b = lip(chin);
      expect(both).toBeLessThan(0.3);
      expect(both).toBeLessThanOrEqual(Math.max(a, b) * 1.15 + 0.01);
    }
  });
});

describe('mandíbula: raio recalibrado evita o quase-colapso da silhueta', () => {
  it('jaw frontal: razão de área mínima ≥ 0,3 (era 0,07)', async () => {
    const { compareEngines, caseFromOperator } = await import('../../src/core/simulation/experimental/compare');
    const { detection } = loadFixture('business-person');
    const gg = makeViewGeom(detection.landmarks, rotationOf(detection.matrix!));
    const def = buildDeformation2D({ jaw: { intensity: 1 } }, gg);
    const r = compareEngines(caseFromOperator('jaw', def.ops[0], detection.landmarks)).find((x) => x.engine.startsWith('RBF'))!;
    expect(r.minAreaRatio).toBeGreaterThan(0.3);
    expect(r.flippedTriangles).toBe(0);
  });
});

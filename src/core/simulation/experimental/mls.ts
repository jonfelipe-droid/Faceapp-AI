/**
 * PROTÓTIPO (não ligado ao app) — Moving Least Squares (Schaefer, McPhail & Warren, SIGGRAPH 2006),
 * https://doi.org/10.1145/1141911.1141920 — modalidades afim, similaridade e rígida.
 *
 * Para cada ponto v: pesos wi = 1/|pi − v|^(2α); p* e q* são centróides ponderados; a transformação
 * local f_v minimiza Σ wi |f_v(pi) − qi|². Interpola exatamente os controles (w → ∞).
 *  - affine:     f(v) = (v − p*) M + q*, M = (Σ wi p̂iᵀ p̂i)⁻¹ Σ wj p̂jᵀ q̂j
 *  - similarity: f(v) = Σ q̂i Ai/μs + q*, Ai = wi [[p̂·c, p̂×c],[−p̂×c, p̂·c]], c = v − p*, μs = Σ wi p̂i·p̂i
 *  - rigid:      f(v) = |v − p*| · f̄/|f̄| + q*, f̄ = Σ q̂i Ai
 * Variante COMPACTA (radius): wi é multiplicado por (1 − d/R)² para d < R e zero além — limita a influência
 * (o MLS padrão é global e, longe dos controles, tende a um ajuste afim de todos os pontos).
 */
export type MlsMode = 'affine' | 'similarity' | 'rigid';

export interface MlsOptions {
  mode: MlsMode;
  alpha?: number;
  /** raio de suporte compacto (px); omitido = MLS global padrão */
  radius?: number;
}

export function mlsDisplacement(p: ArrayLike<number>, q: ArrayLike<number>, x: number, y: number, opt: MlsOptions, out: Float64Array): void {
  const n = p.length / 2;
  const alpha = opt.alpha ?? 1;
  const w = new Float64Array(n);
  let sw = 0, px = 0, py = 0, qx = 0, qy = 0;
  for (let i = 0; i < n; i++) {
    const dx = p[i * 2] - x, dy = p[i * 2 + 1] - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 1e-12) {
      out[0] = q[i * 2] - x;
      out[1] = q[i * 2 + 1] - y;
      return;
    }
    let wi = Math.pow(d2, -alpha);
    if (opt.radius) {
      const d = Math.sqrt(d2);
      wi = d >= opt.radius ? 0 : wi * (1 - d / opt.radius) ** 2;
    }
    w[i] = wi;
    sw += wi;
    px += wi * p[i * 2]; py += wi * p[i * 2 + 1];
    qx += wi * q[i * 2]; qy += wi * q[i * 2 + 1];
  }
  if (sw < 1e-300) {
    out[0] = 0;
    out[1] = 0;
    return;
  }
  px /= sw; py /= sw; qx /= sw; qy /= sw;
  const cx = x - px, cy = y - py;
  let fx: number, fy: number;
  if (opt.mode === 'affine') {
    let a11 = 0, a12 = 0, a22 = 0, b11 = 0, b12 = 0, b21 = 0, b22 = 0;
    for (let i = 0; i < n; i++) {
      if (!w[i]) continue;
      const ph1 = p[i * 2] - px, ph2 = p[i * 2 + 1] - py, qh1 = q[i * 2] - qx, qh2 = q[i * 2 + 1] - qy;
      a11 += w[i] * ph1 * ph1; a12 += w[i] * ph1 * ph2; a22 += w[i] * ph2 * ph2;
      b11 += w[i] * ph1 * qh1; b12 += w[i] * ph1 * qh2; b21 += w[i] * ph2 * qh1; b22 += w[i] * ph2 * qh2;
    }
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-12 * (a11 * a22 + 1e-300)) {
      // degenerado (pontos colineares): translação média
      fx = cx + qx; fy = cy + qy;
      out[0] = qx - px; out[1] = qy - py;
      return;
    }
    const i11 = a22 / det, i12 = -a12 / det, i22 = a11 / det;
    const m11 = i11 * b11 + i12 * b21, m12 = i11 * b12 + i12 * b22, m21 = i12 * b11 + i22 * b21, m22 = i12 * b12 + i22 * b22;
    fx = cx * m11 + cy * m21 + qx;
    fy = cx * m12 + cy * m22 + qy;
  } else {
    let mu = 0, gx = 0, gy = 0;
    for (let i = 0; i < n; i++) {
      if (!w[i]) continue;
      const a1 = p[i * 2] - px, a2 = p[i * 2 + 1] - py, qh1 = q[i * 2] - qx, qh2 = q[i * 2 + 1] - qy;
      const ac = a1 * cx + a2 * cy, ad = a1 * cy - a2 * cx;
      mu += w[i] * (a1 * a1 + a2 * a2);
      gx += w[i] * (qh1 * ac - qh2 * ad);
      gy += w[i] * (qh1 * ad + qh2 * ac);
    }
    if (mu < 1e-300) { out[0] = qx - px; out[1] = qy - py; return; }
    if (opt.mode === 'similarity') {
      fx = gx / mu + qx;
      fy = gy / mu + qy;
    } else {
      const gl = Math.hypot(gx, gy) || 1;
      const cl = Math.hypot(cx, cy);
      fx = (cl * gx) / gl + qx;
      fy = (cl * gy) / gl + qy;
    }
  }
  out[0] = fx - x;
  out[1] = fy - y;
}

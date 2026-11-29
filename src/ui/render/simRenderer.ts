/**
 * Renderizador da simulação. WebGL2: malha densa deslocada pelo campo RBF (a textura é amostrada nas
 * coordenadas ORIGINAIS, logo os pixels da pessoa são preservados — só mudam de lugar) + shader de pele
 * por separação de frequências restrito às máscaras anatômicas + sombreamento regional.
 * Fallback Canvas 2D (somente geometria) quando WebGL2 não está disponível.
 */
import { displaceAt, type Deformation2D } from '../../core/simulation/deformation';
import type { SkinShaderParams } from '../../core/aging/model';
import type { LandmarkArray } from '../../core/types';
import { referenceLuminance, type SkinMaps } from './skinMaps';

const MAX_BLOBS = 24;

const VS = `#version 300 es
in vec2 a_pos;   // posição deformada (px da imagem)
in vec2 a_uv;    // coordenada original (px da imagem)
uniform vec2 u_size;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  vec2 clip = (a_pos / u_size) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec2 u_size;
uniform sampler2D u_img, u_b1, u_b2, u_b3, u_mask;
uniform float u_texture, u_spots, u_wrinkles, u_redness, u_tone;
uniform vec3 u_skinMean;
uniform int u_nBlobs;
uniform vec4 u_blobA[${MAX_BLOBS}]; // cx, cy, rx, ry
uniform vec4 u_blobB[${MAX_BLOBS}]; // angle(rad), kind(0 gain,1 fill), amount, refL
out vec4 outColor;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec2 uv = v_uv / u_size;
  vec3 c = texture(u_img, uv).rgb;
  vec3 b1 = texture(u_b1, uv).rgb;
  vec3 b2 = texture(u_b2, uv).rgb;
  vec3 b3 = texture(u_b3, uv).rgb;
  vec4 m = texture(u_mask, uv);
  float skin = m.r;
  // 1) textura/poros: remove (ou acentua) a alta frequência, preservando bordas fortes (fios, cílios)
  vec3 hi = c - b1;
  float edge = 1.0 - smoothstep(0.05, 0.14, length(hi));
  c -= u_texture * hi * skin * edge * (u_texture > 0.0 ? 0.9 : 1.3);
  // 2) linhas: banda média escura nas zonas típicas
  float midL = lum(b1 - b2);
  float dark = min(midL, 0.0);
  c -= vec3(u_wrinkles * dark * m.g * skin * (u_wrinkles > 0.0 ? 1.1 : 1.6));
  // 3) manchas: remove (positivo) a variação local de baixa-média frequência nas manchas detectadas;
  //    negativo acentua a variação pigmentar existente
  vec3 pig = b2 - b3;
  float spotW = u_spots > 0.0 ? m.b : 0.6 * (0.4 + m.b);
  c -= u_spots * min(pig, vec3(0.0)) * spotW * skin * (u_spots > 0.0 ? 1.0 : 1.4);
  // 4) vermelhidão: reduz o excesso vermelho relativo
  float red = m.a * u_redness;
  float excess = max(0.0, (b2.r - b2.g) - (u_skinMean.r - u_skinMean.g));
  c.r -= red * excess * 0.8;
  c.b += red * excess * 0.12;
  // 5) uniformidade/luminosidade (positivo) ou opacidade/amarelamento (negativo)
  if (u_tone > 0.0) {
    c += u_tone * (u_skinMean - b3) * 0.35 * skin;
    c *= 1.0 + 0.04 * u_tone * skin;
  } else if (u_tone < 0.0) {
    float k = -u_tone * skin;
    float l = lum(c);
    c = mix(c, vec3(l) * vec3(1.05, 1.0, 0.86), 0.22 * k);
    c *= 1.0 - 0.06 * k;
  }
  // 6) sombreamento regional (volume percebido): ganho ou preenchimento de sombra
  for (int i = 0; i < ${MAX_BLOBS}; i++) {
    if (i >= u_nBlobs) break;
    vec4 A = u_blobA[i];
    vec4 B = u_blobB[i];
    vec2 d = v_uv - A.xy;
    float ca = cos(B.x), sa = sin(B.x);
    vec2 r = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y) / A.zw;
    float w = exp(-0.5 * dot(r, r) * 2.2);
    if (B.y < 0.5) {
      c *= 1.0 + B.z * w;
    } else {
      float L = lum(b2);
      c += vec3(max(0.0, B.w - L) * B.z * w);
    }
  }
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
  return s;
}

export const NEUTRAL_SKIN: SkinShaderParams = { texture: 0, spots: 0, wrinkles: 0, redness: 0, tone: 0 };

export class SimRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly mode: 'webgl2' | 'canvas2d';
  private gl: WebGL2RenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private tex: Record<string, WebGLTexture> = {};
  private posBuf: WebGLBuffer | null = null;
  private uvBuf: WebGLBuffer | null = null;
  private idxBuf: WebGLBuffer | null = null;
  private nIdx = 0;
  private gridW = 0;
  private gridH = 0;
  private uv = new Float32Array(0);
  private pos = new Float32Array(0);
  private src: HTMLCanvasElement | null = null;
  private maps: SkinMaps | null = null;
  private lm: LandmarkArray | null = null;
  /** tempo da última renderização (ms) — telemetria local de desempenho */
  lastMs = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    let gl: WebGL2RenderingContext | null = null;
    const force2d = typeof location !== 'undefined' && new URLSearchParams(location.search).get('renderer') === '2d';
    try {
      gl = force2d ? null : this.canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: true });
    } catch {
      gl = null;
    }
    if (gl) {
      try {
        const p = gl.createProgram()!;
        gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
        gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
        this.gl = gl;
        this.prog = p;
      } catch (e) {
        console.warn('[FACEFORM] WebGL2 indisponível, usando Canvas 2D:', e);
        this.gl = null;
      }
    }
    this.mode = this.gl ? 'webgl2' : 'canvas2d';
  }

  private texture(name: string, w: number, h: number, data: Uint8Array | HTMLCanvasElement) {
    const gl = this.gl!;
    const t = this.tex[name] ?? gl.createTexture()!;
    this.tex[name] = t;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (data instanceof HTMLCanvasElement) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setImage(src: HTMLCanvasElement, lm: LandmarkArray, maps: SkinMaps | null) {
    this.src = src;
    this.maps = maps;
    this.lm = lm;
    const w = src.width, h = src.height;
    this.canvas.width = w;
    this.canvas.height = h;
    // grade: ~6 px por célula, limitada para celulares
    const cell = Math.max(4, Math.round(Math.max(w, h) / 220));
    this.gridW = Math.ceil(w / cell) + 1;
    this.gridH = Math.ceil(h / cell) + 1;
    const n = this.gridW * this.gridH;
    this.uv = new Float32Array(n * 2);
    for (let j = 0; j < this.gridH; j++)
      for (let i = 0; i < this.gridW; i++) {
        const k = j * this.gridW + i;
        this.uv[k * 2] = Math.min(w, i * cell);
        this.uv[k * 2 + 1] = Math.min(h, j * cell);
      }
    this.pos = new Float32Array(this.uv);
    const idx = new Uint32Array((this.gridW - 1) * (this.gridH - 1) * 6);
    let q = 0;
    for (let j = 0; j < this.gridH - 1; j++)
      for (let i = 0; i < this.gridW - 1; i++) {
        const a = j * this.gridW + i, b = a + 1, c = a + this.gridW, d = c + 1;
        idx.set([a, b, c, b, d, c], q);
        q += 6;
      }
    this.nIdx = idx.length;
    if (!this.gl) return;
    const gl = this.gl;
    this.texture('img', w, h, src);
    if (maps) {
      this.texture('b1', w, h, maps.base1);
      this.texture('b2', w, h, maps.base2);
      this.texture('b3', w, h, maps.base3);
      this.texture('mask', w, h, maps.mask);
    } else {
      const z = new Uint8Array(w * h * 4);
      for (const k of ['b1', 'b2', 'b3']) this.texture(k, w, h, src);
      this.texture('mask', w, h, z);
    }
    this.uvBuf = this.uvBuf ?? gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.uv, gl.STATIC_DRAW);
    this.posBuf = this.posBuf ?? gl.createBuffer();
    this.idxBuf = this.idxBuf ?? gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  }

  private updatePositions(def: Deformation2D | null) {
    this.pos.set(this.uv);
    if (!def || !def.fields.length || !def.bbox) return;
    const d = new Float64Array(2);
    const [x0, y0, x1, y1] = def.bbox;
    for (let k = 0; k < this.uv.length / 2; k++) {
      const x = this.uv[k * 2], y = this.uv[k * 2 + 1];
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      displaceAt(def, x, y, d);
      this.pos[k * 2] = x + d[0];
      this.pos[k * 2 + 1] = y + d[1];
    }
  }

  render(def: Deformation2D | null, skin: SkinShaderParams = NEUTRAL_SKIN): HTMLCanvasElement {
    const t0 = performance.now();
    if (!this.src) return this.canvas;
    this.updatePositions(def);
    if (!this.gl) {
      this.render2D();
      this.lastMs = performance.now() - t0;
      return this.canvas;
    }
    const gl = this.gl, p = this.prog!;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.pos, gl.DYNAMIC_DRAW);
    const aPos = gl.getAttribLocation(p, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    const aUv = gl.getAttribLocation(p, 'a_uv');
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(p, n);
    gl.uniform2f(U('u_size'), this.canvas.width, this.canvas.height);
    ['img', 'b1', 'b2', 'b3', 'mask'].forEach((k, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.tex[k]);
      gl.uniform1i(U(`u_${k}`), unit);
    });
    const hasMaps = !!this.maps;
    gl.uniform1f(U('u_texture'), hasMaps ? skin.texture : 0);
    gl.uniform1f(U('u_spots'), hasMaps ? skin.spots : 0);
    gl.uniform1f(U('u_wrinkles'), hasMaps ? skin.wrinkles : 0);
    gl.uniform1f(U('u_redness'), hasMaps ? skin.redness : 0);
    gl.uniform1f(U('u_tone'), hasMaps ? skin.tone : 0);
    const sm = this.maps?.skinMean ?? [0.7, 0.55, 0.5];
    gl.uniform3f(U('u_skinMean'), sm[0], sm[1], sm[2]);
    const blobs = (def?.shading ?? []).slice(0, MAX_BLOBS);
    const A = new Float32Array(MAX_BLOBS * 4), B = new Float32Array(MAX_BLOBS * 4);
    blobs.forEach((b, k) => {
      A.set([b.cx, b.cy, Math.max(1, b.rx), Math.max(1, b.ry)], k * 4);
      const refL = b.kind === 'fill' && b.ref && this.maps && this.lm ? referenceLuminance(this.maps, this.lm, b.ref) : 0;
      B.set([(b.angle * Math.PI) / 180, b.kind === 'fill' ? 1 : 0, b.amount * (def?.safetyScale ?? 1), refL], k * 4);
    });
    gl.uniform1i(U('u_nBlobs'), blobs.length);
    gl.uniform4fv(U('u_blobA'), A);
    gl.uniform4fv(U('u_blobB'), B);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.drawElements(gl.TRIANGLES, this.nIdx, gl.UNSIGNED_INT, 0);
    this.lastMs = performance.now() - t0;
    return this.canvas;
  }

  /** Libera o contexto WebGL (navegadores limitam o número de contextos simultâneos). */
  dispose() {
    if (!this.gl) return;
    for (const t of Object.values(this.tex)) this.gl.deleteTexture(t);
    for (const b of [this.posBuf, this.uvBuf, this.idxBuf]) if (b) this.gl.deleteBuffer(b);
    if (this.prog) this.gl.deleteProgram(this.prog);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = null;
  }

  /** Fallback: deformação por triângulos afins em Canvas 2D (sem efeitos de pele). */
  private render2D() {
    const g = this.canvas.getContext('2d')!;
    const src = this.src!;
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(src, 0, 0);
    const W = this.gridW;
    for (let j = 0; j < this.gridH - 1; j++)
      for (let i = 0; i < W - 1; i++) {
        const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
        for (const [p, q, r] of [[a, b, c], [b, d, c]]) {
          const moved = [p, q, r].some((k) => this.pos[k * 2] !== this.uv[k * 2] || this.pos[k * 2 + 1] !== this.uv[k * 2 + 1]);
          if (moved) this.tri2D(g, src, p, q, r);
        }
      }
  }

  private tri2D(g: CanvasRenderingContext2D, src: HTMLCanvasElement, p: number, q: number, r: number) {
    const s = (k: number) => [this.uv[k * 2], this.uv[k * 2 + 1]];
    const t = (k: number) => [this.pos[k * 2], this.pos[k * 2 + 1]];
    const [u0, v0] = s(p), [u1, v1] = s(q), [u2, v2] = s(r);
    const [x0, y0] = t(p), [x1, y1] = t(q), [x2, y2] = t(r);
    const den = u0 * (v2 - v1) - u1 * v2 + u2 * v1 + (u1 - u2) * v0;
    if (Math.abs(den) < 1e-9) return;
    const m11 = -(v0 * (x2 - x1) - v1 * x2 + v2 * x1 + (v1 - v2) * x0) / den;
    const m12 = (v1 * y2 + v0 * (y1 - y2) - v2 * y1 + (v2 - v1) * y0) / den;
    const m21 = (u0 * (x2 - x1) - u1 * x2 + u2 * x1 + (u1 - u2) * x0) / den;
    const m22 = -(u1 * y2 + u0 * (y1 - y2) - u2 * y1 + (u2 - u1) * y0) / den;
    const dx = (u0 * (v2 * x1 - v1 * x2) + v0 * (u1 * x2 - u2 * x1) + (u2 * v1 - u1 * v2) * x0) / den;
    const dy = (u0 * (v2 * y1 - v1 * y2) + v0 * (u1 * y2 - u2 * y1) + (u2 * v1 - u1 * v2) * y0) / den;
    g.save();
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.lineTo(x2, y2);
    g.closePath();
    g.clip();
    g.setTransform(m11, m12, m21, m22, dx, dy);
    g.drawImage(src, 0, 0);
    g.restore();
  }
}

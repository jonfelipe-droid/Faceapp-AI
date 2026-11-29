// Gera src/core/landmarks/canonicalMesh.ts a partir do canonical_face_model.obj do MediaPipe
// (Apache 2.0). Uso: node scripts/generate-canonical-mesh.mjs [caminho.obj]
// Saídas: vértices canônicos (cm), UV por vértice, triangulação (898 tri) e mapa espelho (simetria).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let text;
if (process.argv[2]) text = readFileSync(process.argv[2], 'utf8');
else {
  const r = await fetch(
    'https://raw.githubusercontent.com/google-ai-edge/mediapipe/master/mediapipe/modules/face_geometry/data/canonical_face_model.obj',
  );
  text = await r.text();
}
const V = [], VT = [], F = [];
for (const line of text.split('\n')) {
  const p = line.trim().split(/\s+/);
  if (p[0] === 'v') V.push(p.slice(1, 4).map(Number));
  else if (p[0] === 'vt') VT.push(p.slice(1, 3).map(Number));
  else if (p[0] === 'f') F.push(p.slice(1, 4).map((t) => t.split('/').map((n) => Number(n) - 1)));
}
if (V.length !== 468 || F.length !== 898) throw new Error(`OBJ inesperado: ${V.length} v, ${F.length} f`);
const uv = new Array(468).fill(null);
for (const f of F) for (const [vi, ti] of f) uv[vi] = VT[ti];
if (uv.some((u) => !u)) throw new Error('vértice sem UV');
// mapa espelho: vizinho mais próximo de (-x, y, z)
const mirror = [];
let maxErr = 0;
for (let i = 0; i < 468; i++) {
  const [x, y, z] = V[i];
  let best = -1, bd = Infinity;
  for (let j = 0; j < 468; j++) {
    const d = (V[j][0] + x) ** 2 + (V[j][1] - y) ** 2 + (V[j][2] - z) ** 2;
    if (d < bd) { bd = d; best = j; }
  }
  mirror.push(best);
  maxErr = Math.max(maxErr, Math.sqrt(bd));
}
for (let i = 0; i < 468; i++) if (mirror[mirror[i]] !== i) throw new Error(`espelho não involutivo em ${i}`);
console.log(`mirror max err = ${maxErr.toFixed(5)} cm; midline points = ${mirror.filter((m, i) => m === i).length}`);
// Íris (modelo de 478 pontos): 468 centro direito, 469-472 contorno; 473 centro esquerdo, 474-477.
// Contorno: 469/474 = +x, 470/475 = cima, 471/476 = -x, 472/477 = baixo (na imagem).
// Espelho: +x de uma íris corresponde a -x da outra. Validado por TTA espelhado (incerteza < 1 px).
const IRIS = [473, 476, 475, 474, 477, 468, 471, 470, 469, 472];
const fmt = (a, d) => a.map((n) => +n.toFixed(d)).join(',');
const out = `// ARQUIVO GERADO por scripts/generate-canonical-mesh.mjs — não editar manualmente.
// Fonte: MediaPipe canonical_face_model.obj (Apache License 2.0, Google LLC).

/** Vértices do modelo canônico (cm). x: lateral, y: para cima, z: em direção ao observador. */
export const CANONICAL_VERTICES = new Float32Array([${fmt(V.flat(), 6)}]);
/** UV por vértice (textura canônica). */
export const CANONICAL_UV = new Float32Array([${fmt(uv.flat(), 6)}]);
/** Triangulação da malha facial (índices de landmarks, 898 triângulos). */
export const FACE_TRIANGLES = new Uint16Array([${F.flatMap((f) => f.map((t) => t[0])).join(',')}]);
/** Índice do landmark simétrico (espelhado) para os 478 pontos; pontos da linha média mapeiam para si mesmos. */
export const MIRROR_MAP: readonly number[] = [${[...mirror, ...IRIS].join(',')}];
`;
writeFileSync(join(root, 'src/core/landmarks/canonicalMesh.ts'), out);
console.log('canonicalMesh.ts gerado');

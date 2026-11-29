// Prepara os assets de visão computacional servidos LOCALMENTE pelo app.
// - Copia o runtime WASM do MediaPipe de node_modules para public/mediapipe/wasm
// - Verifica (ou baixa, se ausente) o modelo face_landmarker.task com checksum SHA-256
// Nenhum asset é carregado de CDN em tempo de execução.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = join(root, 'public/mediapipe/wasm');
const modelPath = join(root, 'public/models/face_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const MODEL_SHA256 = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

mkdirSync(wasmDst, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  const src = join(wasmSrc, f);
  const dst = join(wasmDst, f);
  if (!existsSync(src)) {
    console.error(`[setup-assets] ausente: ${src}. Rode "npm install".`);
    process.exit(1);
  }
  if (!existsSync(dst) || statSync(dst).size !== statSync(src).size) copyFileSync(src, dst);
}

if (!existsSync(modelPath) || sha256(readFileSync(modelPath)) !== MODEL_SHA256) {
  console.log('[setup-assets] baixando modelo face_landmarker.task ...');
  const res = await fetch(MODEL_URL);
  if (!res.ok) {
    console.error(`[setup-assets] falha ao baixar modelo: HTTP ${res.status}`);
    process.exit(1);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== MODEL_SHA256) {
    console.error('[setup-assets] checksum do modelo não confere — abortando.');
    process.exit(1);
  }
  mkdirSync(dirname(modelPath), { recursive: true });
  writeFileSync(modelPath, buf);
}
console.log('[setup-assets] OK: wasm e modelo prontos (servidos localmente).');

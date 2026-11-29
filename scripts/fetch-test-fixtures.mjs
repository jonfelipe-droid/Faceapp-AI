// Baixa as imagens de teste oficiais do MediaPipe (não versionadas no repositório)
// e verifica checksums. Usadas apenas por testes automatizados locais.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'tests/fixtures/mediapipe');
const BASE = 'https://storage.googleapis.com/mediapipe-assets/';
const FILES = {
  'portrait.jpg': 'a6f11efaa834706db23f275b6115058fa87fc7f14362681e6abe14e82749de3e',
  'portrait_expected_face_landmarks.pbtxt': 'dae959456f001015278f3a1535bd03c9fa0990a3df951135645ce23293be0613',
  'portrait_expected_face_geometry.pbtxt': 'f1045ae7a479248d5c6729102401308c042068304f393934370be53587ccec9a',
  'portrait_expected_blendshapes.pbtxt': '3f8f698d8ed81346c6f13d1cc85190fd4a58b021e664d336997d29818b8ffbb6',
  'business-person.png': '1f61cf0603cef77ffca4e24848ddf8290b5651d03b957e93b742c9ef963b5c11',
  'face_stylizer_test_image.png': '219afdb5bb12f2b87726762ff484f478fd5fee1aa2df0811ae25ccb35be91b02',
  'man-woman-okay.jpg': '064bbf589dc1a2e05dff7e3fdddd00bbe5c5feadf4fd350f0e515f5a6bbfbbc4',
  'woman_hands.jpg': '70cbeb38e198c9862202e0979c21a99b40ca980d3e7b250176c85b1636a40f12',
};
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
mkdirSync(dir, { recursive: true });
let fetched = 0;
for (const [name, hash] of Object.entries(FILES)) {
  const p = join(dir, name);
  if (existsSync(p) && sha256(readFileSync(p)) === hash) continue;
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar ${name}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== hash) throw new Error(`checksum inválido: ${name}`);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, buf);
  fetched++;
}
console.log(`[fixtures] ${Object.keys(FILES).length} arquivos verificados (${fetched} baixados) em ${dir}`);

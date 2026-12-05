// Gera fixtures derivadas para testes (não versionadas): executa o detector REAL no Chromium.
//  - tests/fixtures/generated/<nome>.json      detecção com TTA (landmarks, incerteza, blendshapes, matriz)
//  - tests/fixtures/generated/<nome>.rgba.gz   pixels decodificados (RGBA) para testes em Node
//  - tests/fixtures/generated/synthetic/*.png  vistas sintéticas com rotação conhecida
//  - tests/fixtures/generated/fake-camera.y4m  vídeo para câmera simulada (varredura de cabeça)
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, existsSync, openSync, writeSync, closeSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tests/fixtures/generated');
const synth = join(out, 'synthetic');
mkdirSync(synth, { recursive: true });
const force = process.argv.includes('--force');
// --camera-only: regenera apenas o vídeo da câmera simulada (e o .webm), sem tocar nas demais fixtures
const cameraOnly = process.argv.includes('--camera-only');
if (!force && !cameraOnly && existsSync(join(out, 'DONE'))) {
  console.log('[fixtures] já geradas (use --force para regenerar)');
  process.exit(0);
}

const Z_SCALE = 1.5; // compensação da profundidade comprimida do modelo (ver docs/METODOLOGIA.md)
const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
const port = server.config.server.port ?? 5199;
const url = server.resolvedUrls?.local?.[0] ?? `http://localhost:${port}/`;
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto(`${url}dev/harness.html?delegate=cpu`);
await page.waitForFunction(() => window.harnessReady && window.harnessGen, null, { timeout: 90000 });

const save = (name, r) => {
  writeFileSync(join(out, `${name}.json`), JSON.stringify(r.det));
  writeFileSync(join(out, `${name}.rgba.gz`), gzipSync(Buffer.from(r.rgba.b64, 'base64')));
  writeFileSync(join(out, `${name}.meta.json`), JSON.stringify({ width: r.rgba.w, height: r.rgba.h }));
};

const sources = cameraOnly ? [] : ['portrait.jpg', 'business-person.png', 'face_stylizer_test_image.png', 'man-woman-okay.jpg', 'woman_hands.jpg'];
for (const f of sources) {
  const r = await page.evaluate((f) => window.harnessGen.fixture('/tests/fixtures/mediapipe/' + f), f);
  save(f.replace(/\.[a-z]+$/, ''), r);
  console.log('[fixtures]', f, r.det ? `faces=${r.det.faceCount} passes=${r.det.passes}` : 'sem rosto');
}
const truth = [];
for (const y of cameraOnly ? [] : [0, 20, -20, 45, -45, 60, -60]) {
  const r = await page.evaluate(([y, z]) => window.harnessGen.synthetic('/tests/fixtures/mediapipe/business-person.png', y, z), [y, Z_SCALE]);
  const name = `synthetic_yaw${y}`;
  writeFileSync(join(synth, `${name}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
  save(`synthetic/${name}`, r);
  // rotação Three.js +θ em Y mostra o lado DIREITO da pessoa → yaw FACEFORM = −θ
  truth.push({ name, renderRotY: y, expectedYawSign: -Math.sign(y) });
  console.log('[fixtures] sintética', name, r.det ? 'detectada' : 'sem rosto');
}
if (!cameraOnly) writeFileSync(join(synth, 'truth.json'), JSON.stringify(truth, null, 2));

// vídeo Y4M (C420jpeg) para --use-file-for-fake-video-capture: varredura 0 → +45 → +62 → +70 → 0 → −45 → −62 → −70 → 0,
// com pausas curtas em 45°, 62° e 70° — como uma pessoa que segue a orientação "gire devagar… segure".
const W = 480, H = 360, FPS = 10;
const seq = [];
const hold = (y, n) => { for (let i = 0; i < n; i++) seq.push(y); };
const ramp = (a, b, n) => { for (let i = 0; i < n; i++) seq.push(a + ((b - a) * i) / (n - 1)); };
// (62° é o maior giro em que o rosto sintético ainda é rastreado de forma estável)
hold(0, 25); ramp(0, 45, 15); hold(45, 14); ramp(45, 62, 7); hold(62, 16); ramp(62, 70, 3); hold(70, 6); ramp(70, 0, 20);
ramp(0, -45, 15); hold(-45, 14); ramp(-45, -62, 7); hold(-62, 16); ramp(-62, -70, 3); hold(-70, 6); ramp(-70, 0, 20); hold(0, 10);
const y4m = openSync(join(out, 'fake-camera.y4m'), 'w');
writeSync(y4m, `YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
for (const yaw of seq) {
  const fr = await page.evaluate(([y, z, w, h]) => window.harnessGen.frame('/tests/fixtures/mediapipe/business-person.png', y, z, w, h), [yaw, Z_SCALE, W, H]);
  const rgba = Buffer.from(fr.b64, 'base64');
  const Y = Buffer.alloc(W * H), U = Buffer.alloc((W / 2) * (H / 2)), V = Buffer.alloc((W / 2) * (H / 2));
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = (j * W + i) * 4;
      const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
      Y[j * W + i] = Math.max(0, Math.min(255, 0.299 * r + 0.587 * g + 0.114 * b));
      if (j % 2 === 0 && i % 2 === 0) {
        const o = (j / 2) * (W / 2) + i / 2;
        U[o] = Math.max(0, Math.min(255, -0.169 * r - 0.331 * g + 0.5 * b + 128));
        V[o] = Math.max(0, Math.min(255, 0.5 * r - 0.419 * g - 0.081 * b + 128));
      }
    }
  writeSync(y4m, 'FRAME\n');
  writeSync(y4m, Y);
  writeSync(y4m, U);
  writeSync(y4m, V);
}
closeSync(y4m);
console.log(`[fixtures] fake-camera.y4m: ${seq.length} quadros a ${FPS} fps`);
// vídeo WEBM (mesma varredura) para o teste de envio de vídeo
try {
  const { execFileSync } = await import('node:child_process');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', join(out, 'fake-camera.y4m'), '-c:v', 'libvpx', '-b:v', '1M', '-pix_fmt', 'yuv420p', join(out, 'sweep.webm')]);
  console.log('[fixtures] sweep.webm gerado');
} catch {
  console.warn('[fixtures] ffmpeg indisponível: teste de vídeo enviado será ignorado');
}
writeFileSync(join(out, 'DONE'), new Date().toISOString());
await browser.close();
await server.close();

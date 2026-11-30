import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { acceptConsent, frames, FX } from './helpers';

test('desempenho (Chromium headless, GPU emulada por software)', async ({ page }) => {
  await acceptConsent(page);
  const t0 = Date.now();
  await page.getByTestId('file-input').setInputFiles(FX('business-person.png'));
  await page.waitForFunction(() => !!(window as any).__faceform?.get().captures.frontal, null, { timeout: 90_000 });
  const uploadToAnalysisMs = Date.now() - t0;
  const recomputeMs = await page.evaluate(() => {
    const s = (window as any).__faceform.get();
    const a = performance.now();
    s.recompute();
    return performance.now() - a;
  });
  await page.goto('/#/simulador');
  await expect(page.getByTestId('render-info')).toContainText('WebGL2');
  const renders: number[] = [];
  for (const v of [0.2, 0.5, 0.8, 1]) {
    await page.getByTestId('slider-chin-projection').fill(String(v));
    await frames(page, 3);
    renders.push(Number((await page.getByTestId('render-info').innerText()).match(/(\d+) ms/)![1]));
  }
  const metrics = { uploadToAnalysisMs, harmonyAndSkinMs: Math.round(recomputeMs), simulatorRenderMs: renders, note: 'Chromium headless com SwiftShader (sem GPU real); dispositivos com GPU tendem a ser mais rápidos.' };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf.json', JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics));
  expect(uploadToAnalysisMs).toBeLessThan(30_000);
  expect(recomputeMs).toBeLessThan(5_000);
  expect(Math.max(...renders)).toBeLessThan(1_000);
});

test('arrasto contínuo: intervalo entre quadros, tarefas longas e reaproveitamento do contexto WebGL', async ({ page }) => {
  // conta contextos WebGL criados (vazamento = contexto novo a cada interação)
  await page.addInitScript(() => {
    (window as any).__glCount = 0;
    (window as any).__gls = [];
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      const ctx = (orig as any).call(this, type, ...rest);
      if (ctx && (type === 'webgl2' || type === 'webgl')) {
        (window as any).__glCount++;
        (window as any).__gls.push(ctx);
      }
      return ctx;
    } as any;
    (window as any).__long = [];
    try {
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (window as any).__long.push(Math.round(e.duration)))).observe({ entryTypes: ['longtask'] });
    } catch { /* longtask indisponível */ }
  });
  await acceptConsent(page);
  await page.getByTestId('file-input').setInputFiles(FX('business-person.png'));
  await page.waitForFunction(() => !!(window as any).__faceform?.get().captures.frontal, null, { timeout: 90_000 });
  await page.goto('/#/simulador');
  await expect(page.getByTestId('render-info')).toContainText('WebGL2');
  const glAfterOpen = await page.evaluate(() => (window as any).__glCount as number);

  // 120 atualizações de prévia, uma por quadro (como o RangeControl faz), com 3 procedimentos ativos
  const stats = await page.evaluate(async () => {
    const s = (window as any).__faceform.get();
    s.applySimParams({ jaw: { intensity: 0.6 }, malar: { intensity: 0.5 } });
    const dts: number[] = [];
    (window as any).__long.length = 0; // só tarefas longas DURANTE o arrasto (a análise inicial não conta)
    let last = performance.now();
    for (let i = 0; i < 120; i++) {
      const v = 0.5 + 0.5 * Math.sin(i / 6);
      (window as any).__faceform.get().setSimParam('chin', 'projection', v);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const now = performance.now();
      dts.push(now - last);
      last = now;
    }
    (window as any).__faceform.get().commitSim();
    return { dts, long: (window as any).__long as number[] };
  });
  const sorted = [...stats.dts].sort((a, b) => a - b);
  const q = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]);
  // navegar entre telas que criam renderizadores e voltar: o número de contextos não pode crescer sem limite
  for (let k = 0; k < 4; k++) {
    await page.goto('/#/future-face');
    await frames(page, 4);
    await page.goto('/#/simulador');
    await expect(page.getByTestId('render-info')).toContainText('WebGL2');
  }
  const glAfterNav = await page.evaluate(() => (window as any).__glCount as number);
  const glLive = await page.evaluate(() => ((window as any).__gls as WebGL2RenderingContext[]).filter((g) => !g.isContextLost()).length);
  const metrics = { quadros: stats.dts.length, intervaloMedianoMs: q(0.5), intervaloP95Ms: q(0.95), intervaloMaxMs: Math.round(sorted[sorted.length - 1]), tarefasLongas: stats.long.length, tarefaLongaMaxMs: Math.max(0, ...stats.long), contextosWebGLAoAbrir: glAfterOpen, contextosWebGLCriadosAposNavegar: glAfterNav, contextosWebGLVivos: glLive, nota: 'Chromium headless com SwiftShader (sem GPU real).' };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf-arrasto.json', JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics));
  expect(q(0.95), 'p95 do intervalo entre quadros').toBeLessThan(300);
  // cada tela cria o próprio renderizador e o libera ao sair (loseContext): só os da tela atual ficam vivos
  expect(glLive, 'contextos WebGL vivos após navegar 4× (sem vazamento)').toBeLessThanOrEqual(3);
  expect(Math.max(0, ...stats.long), 'tarefa longa durante o arrasto (ms)').toBeLessThan(500);
});

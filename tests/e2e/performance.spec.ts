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

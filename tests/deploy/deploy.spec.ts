/**
 * Validação do build PUBLICADO por HTTPS (ver playwright.deploy.config.ts). Cobre o que só o link real prova:
 * HTTPS e contexto seguro, cabeçalhos/CSP, carga do modelo e do WASM, análise de uma foto, WebGL2, simulador,
 * câmera (dispositivo simulado) e o modo de diagnóstico. Nenhuma requisição pode sair da origem publicada.
 */
import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';

const PHOTO = resolve('tests/fixtures/mediapipe/business-person.png');

test('app publicado: HTTPS, análise local, simulador, câmera e diagnóstico', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const errors: string[] = [];
  const foreign: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(origin) && !/^(data:|blob:)/.test(u)) foreign.push(u);
  });

  const resp = await page.goto('/?diag=1');
  expect(resp!.status()).toBe(200);
  expect(page.url().startsWith('https://')).toBe(true);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
  expect(resp!.headers()['permissions-policy']).toContain('camera=(self)');
  expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').count()).toBe(1);

  // consentimento → foto → análise (MediaPipe + WASM + modelo servidos pela própria origem)
  await page.getByTestId('entry-start').click();
  await page.getByTestId('voice-neutro').click();
  await page.getByTestId('voice-continue').click();
  await page.getByTestId('consent-processing').check();
  await page.getByTestId('consent-adult').check();
  await page.getByTestId('consent-accept').click();
  await page.getByTestId('file-input').setInputFiles(PHOTO);
  await page.waitForFunction(() => !!(window as any).__faceform?.get().captures.frontal, null, { timeout: 120_000 });
  const n = await page.evaluate(() => (window as any).__faceform.get().captures.frontal.analysis.measurements.length);
  expect(n).toBeGreaterThan(10);

  // simulador com WebGL2 + régua + diagnóstico (mesma página: a foto fica só na memória)
  await page.evaluate(() => (location.hash = '#/simulador'));
  await expect(page.getByTestId('render-info')).toContainText('WebGL2');
  await expect(page.getByTestId('diag-panel')).toBeVisible();
  await page.evaluate(() => (window as any).__faceform.get().applySimParams({ brow: { intensity: 1 } }));
  await page.waitForTimeout(400);
  await page.getByTestId('diag-measure').click();
  const txt = await page.getByTestId('diag-pixels').innerText();
  expect(Number(txt.match(/^([\d,]+)%/)![1].replace(',', '.'))).toBeGreaterThan(0.05);
  await page.getByTestId('slider-chin-projection').fill('0.8');
  await page.getByTestId('slider-chin-projection').blur();
  await expect(page.getByTestId('render-info')).toContainText('ms');

  // câmera (dispositivo simulado) sobre HTTPS
  const cam = await page.evaluate(async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true });
      const ok = s.getVideoTracks().length > 0;
      s.getTracks().forEach((t) => t.stop());
      return ok;
    } catch (e) {
      return String(e);
    }
  });
  expect(cam).toBe(true);

  // A Netlify injeta no HTML o script do "Drawer" (/.netlify/scripts/hud), recurso da plataforma que não se desliga pelo
  // netlify.toml; a CSP do app barra a parte inline dele e o navegador registra UM erro de console. Só esse caso é aceito,
  // e somente quando a injeção está de fato presente no HTML servido; qualquer outro erro continua reprovando o teste.
  const html = await (await page.request.get('/')).text();
  const injected = html.includes('/.netlify/scripts/hud');
  const known = (e: string) => injected && /Executing inline script violates the following Content Security Policy/.test(e);
  const unexpected = errors.filter((e) => !known(e));
  console.log(`[deploy] script do Drawer da Netlify injetado: ${injected}; erros de console conhecidos (CSP barrou o inline): ${errors.length - unexpected.length}`);
  expect(unexpected, `erros no console: ${unexpected.join(' | ')}`).toEqual([]);
  expect(foreign, `requisições fora da origem publicada: ${foreign.join(', ')}`).toEqual([]);
});

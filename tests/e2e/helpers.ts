import { expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';

export const FX = (f: string) => resolve('tests/fixtures/mediapipe', f);
export const GEN = (f: string) => resolve('tests/fixtures/generated', f);

/** Coleta erros de console, erros de página e requisições externas. */
export function guard(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('request', (r) => {
    const u = r.url();
    if (!/^(http:\/\/localhost:4173|data:|blob:)/.test(u)) external.push(u);
  });
  return {
    errors,
    external,
    assertClean() {
      expect(errors, `erros no console: ${errors.join(' | ')}`).toEqual([]);
      expect(external, `requisições externas: ${external.join(', ')}`).toEqual([]);
    },
  };
}

/** Percorre a entrada real a partir da apresentação: Começar → comunicação (neutra) → consentimento. */
export async function passOnboarding(page: Page, persist = false) {
  await page.getByTestId('entry-start').click();
  await page.getByTestId('voice-neutro').click();
  await page.getByTestId('voice-continue').click();
  await page.getByTestId('consent-processing').check();
  await page.getByTestId('consent-adult').check();
  if (persist) await page.getByTestId('consent-persistence').check();
  await page.getByTestId('consent-accept').click();
  await expect(page.getByTestId('scan-start')).toBeVisible();
}

export async function acceptConsent(page: Page, persist = false) {
  await page.goto('/');
  await passOnboarding(page, persist);
}

export async function uploadPhoto(page: Page, file: string, view = 'frontal') {
  await page.getByTestId('file-input').setInputFiles(file);
  await page.waitForFunction((v) => !!(window as any).__faceform?.get().captures[v], view, { timeout: 90_000 });
  await expect(page.getByTestId('busy')).toHaveCount(0);
}

export function state<T>(page: Page, fn: string): Promise<T> {
  return page.evaluate(`(${fn})((window).__faceform.get())`) as Promise<T>;
}

/** Amostra reduzida dos pixels do canvas de um palco (para comparar estados). */
export async function stagePixels(page: Page, testId: string): Promise<number[]> {
  return page.evaluate((id) => {
    const c = document.querySelector(`[data-testid="${id}"] canvas`) as HTMLCanvasElement;
    const g = c.getContext('2d')!;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const out: number[] = [];
    const step = Math.max(1, Math.floor((c.width * c.height) / 40000));
    for (let i = 0; i < c.width * c.height; i += step) out.push(d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]);
    return out;
  }, testId);
}

export function diffFraction(a: number[], b: number[], tol = 12): number {
  let n = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (Math.abs(a[i] - b[i]) > tol) n++;
  return n / Math.min(a.length, b.length);
}

/** Espera o próximo quadro de animação (desenho do palco). */
export async function frames(page: Page, n = 3) {
  for (let i = 0; i < n; i++) await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
}

/** Abre "Outras formas de captura" (importação, câmera guiada, varredura, vídeo e ajustes por vista). */
export async function openCaptureTools(page: Page) {
  const more = page.getByTestId('capture-more');
  if ((await more.getAttribute('open')) === null) await page.getByTestId('capture-more-toggle').click();
  await expect(more).toHaveAttribute('open', '');
}

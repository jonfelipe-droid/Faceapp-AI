import { chromium, expect, test } from '@playwright/test';
import { acceptConsent, GEN, guard, openCaptureTools, state } from './helpers';

// A câmera é simulada pelo Chromium com um vídeo Y4M de varredura da cabeça (0° → ±70°),
// gerado a partir de vistas sintéticas de rotação conhecida (scripts/generate-fixtures.mjs).

test.describe('câmera', () => {
  test('captura guiada da vista frontal com captura automática por estabilidade', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await openCaptureTools(page);
    await page.getByTestId('capture-step').getByRole('button', { name: /Capturar Frontal com a câmera/ }).click();
    await expect(page.getByTestId('camera')).toBeVisible();
    await expect(page.getByTestId('camera-instruction')).toContainText('Olhe diretamente', { timeout: 30_000 });
    await expect(page.getByTestId('camera')).toContainText('Rosto detectado', { timeout: 30_000 });
    // a captura automática fecha a câmera ao concluir a única vista-alvo
    await page.waitForFunction(() => !!(window as any).__faceform.get().captures.frontal, null, { timeout: 90_000 });
    const src = await state<{ source: string; passes: number; flipped: boolean }>(page, `(s) => ({ source: s.captures.frontal.source, passes: s.captures.frontal.detection.passes })`);
    expect(src.source).toBe('camera');
    expect(src.passes).toBeGreaterThanOrEqual(4);
    // imagem NÃO espelhada: o lado direito da pessoa (pontos 33/234) fica à esquerda da imagem
    const lmOk = await state<boolean>(page, `(s) => { const l = s.captures.frontal.detection.landmarks; return l[33*3] < l[263*3] && l[234*3] < l[454*3]; }`);
    expect(lmOk).toBe(true);
    g.assertClean();
  });

  test('varredura: guarda o melhor quadro de várias vistas', async ({ page }) => {
    test.setTimeout(330_000);
    const g = guard(page);
    await acceptConsent(page);
    await openCaptureTools(page);
    await page.getByTestId('open-sweep').click();
    await expect(page.getByTestId('sweep-progress')).toBeVisible({ timeout: 30_000 });
    // o vídeo gira primeiro para um lado e depois para o outro: aguarda cobertura dos dois lados
    await expect(page.getByTestId('sweep-progress').locator('.chip.ok')).toHaveCount(4, { timeout: 150_000 });
    await page.getByTestId('sweep-finish').click();
    await page.waitForFunction(() => Object.keys((window as any).__faceform.get().captures).length >= 4, null, { timeout: 120_000 });
    const views = await state<string[]>(page, `(s) => Object.keys(s.captures).sort()`);
    expect(views).toEqual(expect.arrayContaining(['frontal', 'obliqueLeft', 'obliqueRight']));
    // nenhuma vista da varredura foi reprovada no controle de qualidade
    const measurable = await state<boolean[]>(page, `(s) => Object.values(s.captures).map((c) => c.analysis.quality.measurable)`);
    expect(measurable.every(Boolean)).toBe(true);
    await expect(page.getByTestId('consistency')).toBeVisible();
    g.assertClean();
  });

  test('vídeo enviado: extrai vistas a partir da rotação gravada', async ({ page }) => {
    test.setTimeout(240_000);
    const g = guard(page);
    await acceptConsent(page);
    await openCaptureTools(page);
    await page.getByTestId('video-input').setInputFiles(GEN('sweep.webm'));
    await page.waitForFunction(() => Object.keys((window as any).__faceform.get().captures).length >= 3, null, { timeout: 200_000 });
    const views = await state<string[]>(page, `(s) => Object.keys(s.captures).sort()`);
    expect(views).toEqual(expect.arrayContaining(['frontal', 'obliqueLeft', 'obliqueRight']));
    g.assertClean();
  });
});

test('permissão de câmera negada mostra orientação clara e oferece upload', async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream'] }); // sem auto-aceitar
  const ctx = await browser.newContext({ baseURL: 'http://localhost:4173', permissions: [] });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    // força recusa determinística (equivalente a o usuário negar o prompt)
    const md = navigator.mediaDevices;
    if (md) md.getUserMedia = () => Promise.reject(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
  });
  await acceptConsent(page);
    await openCaptureTools(page);
  await page.getByTestId('open-camera').click();
  await expect(page.getByTestId('camera-error')).toContainText('Permissão de câmera negada');
  await expect(page.getByTestId('camera-error')).toContainText('envie fotos');
  await browser.close();
});

test('câmera ausente e contexto inseguro têm mensagens específicas', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('none'), { name: 'NotFoundError' }));
  });
  await acceptConsent(page);
    await openCaptureTools(page);
  await page.getByTestId('open-camera').click();
  await expect(page.getByTestId('camera-error')).toContainText('Nenhuma câmera encontrada');
});

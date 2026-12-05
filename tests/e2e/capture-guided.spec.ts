/**
 * E3 — Captura guiada: uma vista por vez (frontal → oblíquas → perfis), com ilustração da posição,
 * orientação de enquadramento/luz/expressão, indicador de qualidade (as mesmas verificações do motor),
 * confirmação, refazer e pular (só nas opcionais). Importação, câmera, vídeo e marcação manual preservados.
 */
import { expect, test, type Page } from '@playwright/test';
import { acceptConsent, FX, GEN, guard, openCaptureTools } from './helpers';

async function importForCurrentStep(page: Page, file: string, view: string) {
  await page.getByTestId('capture-step').getByTestId('step-import').click();
  await page.getByTestId('slot-file-input').setInputFiles(file);
  await page.waitForFunction((v) => !!(window as any).__faceform.get().captures[v], view, { timeout: 90_000 });
  await expect(page.getByTestId('busy')).toHaveCount(0);
}

test.describe('captura guiada (sequencial)', () => {
  test('uma vista por vez: orientação, importação, qualidade real, confirmar, pular e concluir', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await openCaptureTools(page);
    const step = page.getByTestId('capture-step');
    // 1ª etapa: frontal (obrigatória) — sem opção de pular, com ilustração e orientações
    await expect(step).toHaveAttribute('data-view', 'frontal');
    await expect(step).toContainText('Vista 1 de 5 · obrigatória');
    await expect(step.locator('svg.capture-guide')).toHaveAttribute('role', 'img');
    await expect(step).toContainText('Enquadramento');
    await expect(step).toContainText('Luz frontal');
    await expect(step).toContainText('Expressão neutra');
    await expect(page.getByTestId('step-skip')).toHaveCount(0);
    await expect(page.getByTestId('step-camera')).toBeVisible();
    // a grade de quadrantes não é mais a experiência principal: as vistas viram uma faixa de etapas
    await expect(page.getByTestId('slot-frontal')).toHaveAttribute('aria-current', 'step');

    await importForCurrentStep(page, FX('business-person.png'), 'frontal');
    // indicador de qualidade = o resultado real das verificações do motor
    const q = await page.evaluate(() => {
      const a = (window as any).__faceform.get().captures.frontal.analysis.quality;
      return { total: a.checks.length, ok: a.checks.filter((c: any) => c.status === 'ok').length };
    });
    expect(q.total).toBe(9); // 9 verificações técnicas + 8 detectores de expressão = as 17 do motor
    await expect(page.getByTestId('step-quality')).toContainText(`${q.ok} de ${q.total} verificações`);
    await expect(page.getByTestId('slot-status-frontal')).toBeVisible();
    await expect(page.getByTestId('capture-finish')).toContainText('1 de 5 vistas');

    // confirmar avança para a próxima vista que falta; pular só existe nas opcionais
    await page.getByTestId('step-confirm').click();
    await expect(step).toHaveAttribute('data-view', 'obliqueLeft');
    await expect(step).toContainText('opcional');
    await page.getByTestId('step-skip').click();
    await expect(step).toHaveAttribute('data-view', 'obliqueRight');
    await importForCurrentStep(page, GEN('synthetic/synthetic_yaw45.png'), 'obliqueRight');
    await expect(page.getByTestId('capture-finish')).toContainText('2 de 5 vistas');
    await page.getByTestId('step-confirm').click();
    await expect(step).toHaveAttribute('data-view', 'profileLeft');
    // perfis: câmera, importação e (depois da foto) marcação manual continuam disponíveis
    await expect(page.getByTestId('step-camera')).toBeVisible();
    await expect(page.getByTestId('step-import')).toBeVisible();
    // refazer/trocar uma vista já registrada substitui a foto daquela vista
    await page.getByTestId('slot-obliqueRight').click();
    await expect(step).toHaveAttribute('data-view', 'obliqueRight');
    await expect(page.getByTestId('step-retake')).toBeVisible();
    await page.getByTestId('go-analysis').click();
    await expect(page).toHaveURL(/#\/analisando$/);
    await expect(page).toHaveURL(/#\/analise$/, { timeout: 20_000 }); // abre sozinho ao terminar
    g.assertClean();
  });

  test('outras formas de enviar continuam disponíveis (várias fotos, câmera para todas as vistas, varredura, vídeo)', async ({ page }) => {
    await acceptConsent(page);
    await openCaptureTools(page);
    for (const id of ['upload-photos', 'open-camera', 'open-sweep', 'upload-video']) await expect(page.getByTestId(id)).toBeVisible();
    await page.getByTestId('file-input').setInputFiles([FX('business-person.png'), GEN('synthetic/synthetic_yaw45.png')]);
    await page.waitForFunction(() => Object.keys((window as any).__faceform.get().captures).length === 2, null, { timeout: 120_000 });
    await expect(page.getByTestId('slot-status-frontal')).toBeVisible();
    await expect(page.getByTestId('slot-status-obliqueRight')).toBeVisible();
  });

  test('a ilustração segue a preferência de comunicação; as instruções e a análise não mudam', async ({ page }) => {
    await acceptConsent(page);
    await openCaptureTools(page);
    const art = async () => page.getByTestId('capture-step').locator('svg.capture-guide').innerHTML();
    const text = async () => page.getByTestId('capture-step').locator('.cs-body').innerText();
    const neutral = [await art(), await text()];
    await page.evaluate(() => (window as any).__faceform.get().setVoice('feminino'));
    await expect.poll(art).not.toBe(neutral[0]);
    expect(await text()).toBe(neutral[1]);
  });

  test('celular (iPhone SE): faixa de vistas rola dentro dela, sem rolagem horizontal da página', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await acceptConsent(page);
    await openCaptureTools(page);
    await expect(page.getByTestId('capture-step')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - 375)).toBeLessThanOrEqual(1);
    await page.getByTestId('slot-profileRight').scrollIntoViewIfNeeded();
    await page.getByTestId('slot-profileRight').tap();
    await expect(page.getByTestId('capture-step')).toHaveAttribute('data-view', 'profileRight');
    await ctx.close();
  });
});

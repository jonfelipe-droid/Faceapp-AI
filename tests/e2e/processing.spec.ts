/**
 * E4 — "Analisando seu rosto": etapas reais (cada uma com tempo medido), progresso 0→100%, os pontos
 * detectados sobre a própria foto, resultados idênticos aos da análise já feita (motor determinístico),
 * abertura automática do diagnóstico ao final — com opção de permanecer.
 */
import { expect, test } from '@playwright/test';
import { acceptConsent, FX, guard, uploadPhoto } from './helpers';

test.describe('processamento real', () => {
  test('etapas reais com tempo medido, 100% ao final e diagnóstico aberto em seguida', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    const before = await page.evaluate(() => {
      const s = (window as any).__faceform.get();
      return JSON.stringify({ h: s.harmony.opportunities.map((o: any) => [o.procedureId, o.confidence]), k: s.skin.findings.map((f: any) => [f.id, f.value]) });
    });
    await page.getByTestId('go-analysis').click();
    await expect(page).toHaveURL(/#\/analisando$/);
    await expect(page.getByTestId('processing')).toBeVisible();
    await expect(page.locator('.proc-face circle')).not.toHaveCount(0); // pontos reais da detecção sobre a foto
    for (const id of ['consistency', 'harmony', 'skin', 'viewer3d']) {
      await expect(page.getByTestId(`proc-${id}`)).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
      await expect(page.getByTestId(`proc-${id}`)).toContainText(/\d+ ms/);
    }
    await expect(page.getByTestId('proc-views')).toContainText('na captura'); // honesto: a detecção já aconteceu
    await expect(page.getByTestId('processing-pct')).toHaveText('100%');
    const after = await page.evaluate(() => {
      const s = (window as any).__faceform.get();
      return JSON.stringify({ h: s.harmony.opportunities.map((o: any) => [o.procedureId, o.confidence]), k: s.skin.findings.map((f: any) => [f.id, f.value]) });
    });
    expect(after).toBe(before);
    await expect(page).toHaveURL(/#\/analise$/, { timeout: 10_000 });
    g.assertClean();
  });

  test('"Ficar nesta tela" interrompe a abertura automática; "Ver diagnóstico" abre na hora', async ({ page }) => {
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.evaluate(() => (location.hash = '#/analisando'));
    await page.getByTestId('processing-stay').click();
    await page.waitForTimeout(3500);
    await expect(page).toHaveURL(/#\/analisando$/);
    await page.getByTestId('processing-continue').click();
    await expect(page).toHaveURL(/#\/analise$/);
  });

  test('sem foto frontal a tela pede a captura em vez de simular trabalho', async ({ page }) => {
    await acceptConsent(page);
    await page.evaluate(() => (location.hash = '#/analisando'));
    await expect(page.getByTestId('processing')).toHaveCount(0);
    await expect(page.getByTestId('need-frontal')).toBeVisible();
  });
});

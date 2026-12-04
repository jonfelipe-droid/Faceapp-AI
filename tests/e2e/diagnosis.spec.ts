/**
 * E5 — Diagnóstico facial em cartões: indicadores reais (iguais aos do motor), sem nota geral; atalhos para
 * simetria, pele, 3D e estrutura; harmonização sem o "equilíbrio de base".
 */
import { expect, test } from '@playwright/test';
import { acceptConsent, FX, guard, uploadPhoto } from './helpers';

test.describe('diagnóstico facial', () => {
  test('cartões com valores reais, origem das medidas e nenhuma nota de beleza', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.evaluate(() => (location.hash = '#/analise'));
    const dx = page.getByTestId('diagnosis-summary');
    await expect(dx).toBeVisible();
    for (const id of ['dx-quality', 'dx-thirds', 'dx-symmetry', 'dx-structure', 'dx-skin', 'dx-3d']) await expect(page.getByTestId(id)).toBeVisible();
    // contagem de origem = a das medidas calculadas pelo motor
    const prov = await page.evaluate(() => {
      const ms = (window as any).__faceform.get().captures.frontal.analysis.measurements;
      const c: Record<string, number> = { observed: 0, estimated: 0, manual: 0, unavailable: 0 };
      for (const m of ms) c[m.provenance]++;
      return c;
    });
    await expect(page.getByTestId('dx-provenance')).toHaveText(`${prov.observed} observadas · ${prov.estimated} estimadas · ${prov.manual} manuais · ${prov.unavailable} indisponíveis`);
    // simetria = valor do motor (% da DIP, 1 casa)
    const sym = await page.evaluate(() => {
      const o = (window as any).__faceform.get().captures.frontal.analysis.symmetry.overall;
      return (o.corrected ?? o.raw).toFixed(1).replace('.', ',');
    });
    await expect(page.getByTestId('dx-symmetry')).toContainText(`${sym}%`);
    // nenhuma nota geral
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/\/\s?100|pontuação|nota de beleza:|score/i);
    // atalhos para os módulos
    await page.getByTestId('dx-open-simetria').click();
    await expect(page.getByTestId('tab-simetria')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('dx-open-pele').click();
    await expect(page.getByTestId('tab-pele')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('dx-open-3d').click();
    await expect(page.getByTestId('tab-3d')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('see-recommendations').click();
    await expect(page).toHaveURL(/#\/harmonizacao$/);
    await expect(page.locator('main')).not.toContainText('Equilíbrio de base');
    await expect(page.getByTestId('harmony-counts')).toBeVisible();
    g.assertClean();
  });
});

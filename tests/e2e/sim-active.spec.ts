/** E6 — o simulador diz, em texto, o que está sendo simulado; restaurar volta à imagem original. */
import { expect, test } from '@playwright/test';
import { acceptConsent, frames, FX, uploadPhoto } from './helpers';

test('resumo do que está sendo simulado acompanha as réguas e o restaurar', async ({ page }) => {
  await acceptConsent(page);
  await uploadPhoto(page, FX('business-person.png'));
  await page.evaluate(() => (location.hash = '#/simulador'));
  await expect(page.getByTestId('render-info')).toContainText('WebGL2');
  await expect(page.getByTestId('sim-active')).toContainText('Imagem original');
  await page.getByTestId('slider-chin-projection').fill('0.4');
  await page.getByTestId('slider-chin-projection').blur();
  await frames(page, 3);
  await expect(page.getByTestId('sim-active-chin')).toContainText('projeção do mento 40%');
  await page.getByTestId('reset').click();
  await expect(page.getByTestId('sim-active')).toContainText('Imagem original');
});

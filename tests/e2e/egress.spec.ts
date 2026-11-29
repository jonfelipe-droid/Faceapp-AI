import { expect, test } from '@playwright/test';
import { acceptConsent, FX, guard, uploadPhoto } from './helpers';

// A biblioteca MediaPipe tenta enviar telemetria a cada 60 s (achado de auditoria).
// Este teste mantém o app aberto por mais de um ciclo e verifica que NADA sai do dispositivo.
test('nenhuma requisição externa após >60 s com o modelo ativo; tentativa bloqueada localmente', async ({ page }) => {
  test.setTimeout(150_000);
  const g = guard(page);
  const infos: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'info') infos.push(m.text());
  });
  await acceptConsent(page);
  await uploadPhoto(page, FX('business-person.png'));
  await page.goto('/#/analise');
  await page.waitForTimeout(70_000);
  // guarda de saída: fetch externo é recusado sem chegar à rede
  const rejected = await page.evaluate(async () => {
    try {
      await fetch('https://example.com/collect', { method: 'POST', body: 'x' });
      return false;
    } catch (e) {
      return String(e).includes('bloqueado');
    }
  });
  expect(rejected).toBe(true);
  expect(infos.some((t) => t.includes('Envio externo bloqueado') && t.includes('odml.pa.googleapis.com'))).toBe(true);
  g.assertClean(); // sem erro de CSP no console e zero requisições externas
});

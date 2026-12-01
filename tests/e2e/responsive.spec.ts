import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { acceptConsent, FX, guard, uploadPhoto } from './helpers';

const SIZES = [
  { name: 'iphone-se', width: 375, height: 667, mobile: true },
  { name: 'iphone-14', width: 390, height: 844, mobile: true },
  { name: 'android', width: 412, height: 915, mobile: true },
  { name: 'tablet', width: 768, height: 1024, mobile: true },
  { name: 'desktop', width: 1440, height: 900, mobile: false },
];
const ROUTES = ['meu-rosto', 'analise', 'proporcoes', 'harmonizacao', 'simulador', 'future-face', 'relatorio', 'privacidade', 'como-funciona'];

for (const sz of SIZES) {
  test(`responsividade ${sz.name} (${sz.width}×${sz.height}): sem rolagem horizontal, navegação adequada`, async ({ browser }) => {
    test.setTimeout(180_000);
    const ctx = await browser.newContext({ viewport: { width: sz.width, height: sz.height }, deviceScaleFactor: 1, isMobile: sz.mobile && sz.width < 700, hasTouch: sz.mobile });
    const page = await ctx.newPage();
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    mkdirSync('test-results/screens', { recursive: true });
    for (const r of ROUTES) {
      await page.goto(`/#/${r}`);
      await expect(page.locator('main.page')).toBeVisible();
      if (r === 'simulador') {
        // estado com efeitos ativos (tabela de medidas) para verificar o layout completo
        await page.evaluate(() => (window as any).__faceform.get().applySimParams({ chin: { length: 1 } }));
      }
      await page.waitForTimeout(500);
      // compara com a largura REAL do aparelho: na emulação móvel o viewport de layout se alarga
      // para caber conteúdo transbordado (innerWidth esconderia o defeito)
      const overflow = await page.evaluate((w) => document.documentElement.scrollWidth - w, sz.width);
      expect(overflow, `rolagem horizontal em ${r}`).toBeLessThanOrEqual(1);
      // nenhum cartão/painel ultrapassa a borda da tela (o overflow do body pode esconder isso)
      const clipped = await page.evaluate((w) =>
        [...document.querySelectorAll('.card, .opp, .stage, .notice, table, .seg, .mitem')]
          .filter((el) => (el as HTMLElement).offsetParent !== null && !el.closest('.scroll-x, .seg, .compare-grid'))
          .map((el) => el.getBoundingClientRect())
          .filter((b) => b.width > 0 && (b.right > w + 1 || b.left < -1)).length,
        sz.width,
      );
      expect(clipped, `elementos cortados na borda em ${r}`).toBe(0);
      if (sz.width < 960) await expect(page.locator('nav.bottomnav')).toBeVisible();
      else await expect(page.locator('nav.sidenav')).toBeVisible();
      await page.screenshot({ path: `test-results/screens/${sz.name}-${r}.png` });
    }
    // alvos de toque da navegação inferior com altura adequada (≥ 44 px)
    if (sz.width < 960) {
      const h = await page.locator('nav.bottomnav a').first().evaluate((el) => el.getBoundingClientRect().height);
      expect(h).toBeGreaterThanOrEqual(44);
    }
    g.assertClean();
    await ctx.close();
  });
}

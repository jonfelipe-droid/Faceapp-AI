/**
 * Apresentação "Como funciona" (6 passos): opcional, acessível pela entrada (antes do consentimento) e pelo menu.
 * Verifica conteúdo, navegação (mouse e teclado), pausa/retomada, respeito a "menos movimento", ausência de
 * rolagem horizontal no celular, a passagem para o consentimento e que nada sai da origem.
 */
import { expect, test } from '@playwright/test';
import { acceptConsent, guard } from './helpers';

const TITLES = [
  'Fotos guiadas, feitas no seu aparelho',
  'Pontos de referência viram medidas',
  'Camadas que você liga e desliga',
  'Harmonia sem nota de beleza',
  'Mova as réguas e compare',
  'Tudo fica no seu aparelho',
];

test.describe('apresentação inicial', () => {
  test('acessível pela entrada, percorre os 6 passos e leva à personalização (sem rede nem erros)', async ({ page }) => {
    const g = guard(page);
    await page.goto('/');
    await page.getByTestId('entry-how').click();
    await expect(page.getByTestId('how-it-works')).toBeVisible();
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[0]);
    await expect(page.getByTestId('hiw-kicker')).toContainText('Passo 1');

    for (let i = 1; i < TITLES.length; i++) {
      await page.getByTestId('hiw-next').click();
      await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[i]);
      await expect(page.getByTestId(`hiw-dot-${i}`)).toHaveAttribute('aria-current', 'step');
      await expect(page.locator('.hiw-stage svg')).toHaveAttribute('role', 'img'); // toda ilustração tem texto alternativo
      expect(await page.locator('.hiw-stage svg').getAttribute('aria-label')).toBeTruthy();
    }
    // volta ao início ciclicamente e por pontos
    await page.getByTestId('hiw-next').click();
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[0]);
    await page.getByTestId('hiw-prev').click();
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[5]);
    await page.getByTestId('hiw-dot-2').click();
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[2]);

    // "Começar" leva à personalização e depois ao consentimento; o fluxo segue normal
    await page.getByTestId('intro-start').click();
    await page.getByTestId('voice-neutro').click();
    await page.getByTestId('voice-continue').click();
    await expect(page.getByTestId('consent')).toBeInViewport();
    await page.getByTestId('consent-processing').check();
    await page.getByTestId('consent-adult').check();
    await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('upload-photos')).toBeVisible();
    g.assertClean();
  });

  test('teclado: setas trocam o passo; Pausar/Reproduzir controla o avanço automático', async ({ page }) => {
    await page.goto('/#/como-funciona');
    await page.getByTestId('hiw-next').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[1]);
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[0]);
    // depois de uma interação o avanço automático fica desligado: o botão oferece "Reproduzir"
    await expect(page.getByTestId('hiw-play')).toHaveText('Reproduzir');
    await page.getByTestId('hiw-play').click();
    await expect(page.getByTestId('hiw-play')).toHaveText('Pausar');
    await page.getByTestId('hiw-play').click();
    await expect(page.getByTestId('hiw-play')).toHaveText('Reproduzir');
  });

  test('avança sozinho quando o movimento é permitido e NÃO avança com "reduzir movimento"', async ({ browser }) => {
    const motion = await browser.newContext({ reducedMotion: 'no-preference' });
    const p1 = await motion.newPage();
    await p1.goto('/#/como-funciona');
    await expect(p1.getByTestId('hiw-title')).toHaveText(TITLES[0]);
    await expect(p1.getByTestId('hiw-title')).toHaveText(TITLES[1], { timeout: 12_000 }); // ≈ 7 s por passo
    await motion.close();

    const calm = await browser.newContext({ reducedMotion: 'reduce' });
    const p2 = await calm.newPage();
    await p2.goto('/#/como-funciona');
    await expect(p2.getByTestId('hiw-play')).toHaveText('Reproduzir'); // começa parado
    await p2.waitForTimeout(8_500);
    await expect(p2.getByTestId('hiw-title')).toHaveText(TITLES[0]);
    await calm.close();
  });

  test('celular: sem rolagem horizontal, ilustração cabe na largura e os 6 passos funcionam', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/#/como-funciona');
    for (let i = 0; i < TITLES.length; i++) {
      await page.getByTestId(`hiw-dot-${i}`).click();
      await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[i]);
      const m = await page.evaluate(() => {
        const stage = document.querySelector('.hiw-stage') as HTMLElement;
        return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, stageW: stage.getBoundingClientRect().width };
      });
      expect(m.sw, `passo ${i + 1}: rolagem horizontal`).toBeLessThanOrEqual(m.cw + 1);
      expect(m.stageW).toBeLessThanOrEqual(m.cw - 16);
    }
    // o toque nos controles é grande o bastante (≥ 28 px) e o botão Começar existe
    const box = await page.getByTestId('hiw-dot-0').boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(28);
    await expect(page.getByTestId('intro-start')).toBeVisible();
    await ctx.close();
  });

  test('depois do consentimento: "Como funciona" abre a mesma apresentação e "Ir para Meu rosto" volta ao app', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await page.getByTestId('open-how-side').click(); // desktop: rodapé do menu lateral
    await expect(page).toHaveURL(/#\/como-funciona$/);
    await expect(page.getByTestId('how-it-works')).toBeVisible();
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[0]);
    await page.getByTestId('hiw-dot-4').click();
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[4]);
    await page.getByTestId('intro-start').click();
    await expect(page).toHaveURL(/#\/meu-rosto$/);
    await expect(page.getByTestId('upload-photos')).toBeVisible();
    // a entrada NÃO reaparece para quem já consentiu
    await page.reload();
    await expect(page.getByTestId('upload-photos')).toBeVisible();
    await expect(page.getByTestId('entry')).toHaveCount(0);
    g.assertClean();
  });

  test('celular: o botão "Como funciona" do topo abre a apresentação', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByTestId('entry-start').click();
    await page.getByTestId('voice-neutro').click();
    await page.getByTestId('voice-continue').click();
    await page.getByTestId('consent-processing').check();
    await page.getByTestId('consent-adult').check();
    await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('upload-photos')).toBeVisible();
    await page.getByTestId('open-how').tap();
    await expect(page).toHaveURL(/#\/como-funciona$/);
    await expect(page.getByTestId('hiw-title')).toHaveText(TITLES[0]);
    await ctx.close();
  });
});

/**
 * E2 — Entrada do Aesthetic: apresentação → personalização → consentimento (antes da primeira captura).
 * Prova: nenhuma foto é acessada antes da autorização; consentimento separado em 4 partes; privacidade
 * acessível desde a entrada; a preferência de comunicação muda só a linguagem e NÃO altera nenhum resultado.
 */
import { expect, test, type Page } from '@playwright/test';
import { FX, guard, passOnboarding, uploadPhoto } from './helpers';

async function spyCamera(page: Page) {
  await page.addInitScript(() => {
    (window as any).__gumCalls = 0;
    const md = navigator.mediaDevices;
    if (md?.getUserMedia) {
      const orig = md.getUserMedia.bind(md);
      md.getUserMedia = (c: MediaStreamConstraints) => {
        (window as any).__gumCalls++;
        return orig(c);
      };
    }
  });
}

test.describe('entrada do Aesthetic', () => {
  test('apresentação curta: marca, mensagem, composição, Começar, Privacidade e Como funciona — sem carrossel obrigatório', async ({ page }) => {
    const g = guard(page);
    await page.goto('/');
    const entry = page.getByTestId('entry');
    await expect(entry).toBeVisible();
    await expect(entry).toContainText('Aesthetic');
    await expect(entry).toContainText('Análise, simulação e planejamento estético facial');
    await expect(page.getByTestId('entry-visual')).toBeVisible();
    await expect(page.getByTestId('entry-start')).toBeInViewport();
    await expect(page.getByTestId('how-it-works')).toHaveCount(0); // a apresentação de 6 passos é opcional
    await expect(page).toHaveTitle('Aesthetic');
    // privacidade e "como funciona" acessíveis antes de qualquer autorização
    await page.getByTestId('entry-privacy').click();
    await expect(page.getByTestId('privacy-info')).toBeVisible();
    for (const id of ['finalidade', 'processamento', 'armazenamento', 'compartilhamento', 'exclusao', 'exportacao', 'limites']) {
      await expect(page.getByTestId(`pn-${id}`)).toBeVisible();
    }
    await page.getByTestId('onb-how').click();
    await expect(page.getByTestId('how-it-works')).toBeVisible();
    await page.getByTestId('intro-start').click();
    await expect(page.getByTestId('voice-step')).toBeVisible();
    g.assertClean();
  });

  test('nenhuma foto é acessada antes da autorização: sem câmera, sem seletor de arquivo, rotas internas levam à entrada', async ({ page }) => {
    await spyCamera(page);
    for (const r of ['meu-rosto', 'simulador', 'relatorio', 'analise']) {
      await page.goto(`/#/${r}`);
      await expect(page.getByTestId('entry')).toBeVisible();
      await expect(page.locator('input[type="file"]')).toHaveCount(0);
    }
    await page.getByTestId('entry-start').click();
    await page.getByTestId('voice-neutro').click();
    await page.getByTestId('voice-continue').click();
    await expect(page.getByTestId('consent')).toBeVisible();
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__gumCalls)).toBe(0);
  });

  test('personalização: escolha obrigatória para seguir, salva no aparelho e altera a linguagem', async ({ page }) => {
    await page.goto('/#/perfil');
    await expect(page.getByTestId('voice-continue')).toBeDisabled();
    await page.getByTestId('voice-feminino').click();
    await expect(page.getByTestId('voice-feminino')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('voice-confirm')).toContainText('feminino');
    await page.getByTestId('voice-continue').click();
    await expect(page.getByTestId('consent')).toContainText('fique tranquila');
    expect(await page.evaluate(() => localStorage.getItem('faceform.voice.v1'))).toBe('feminino');
    await page.getByRole('button', { name: 'Voltar' }).click();
    await page.getByTestId('voice-masculino').click();
    await page.getByTestId('voice-continue').click();
    await expect(page.getByTestId('consent')).toContainText('fique tranquilo');
  });

  test('consentimento separado: idade e processamento obrigatórios, armazenamento opcional, compartilhamento a cada envio', async ({ page }) => {
    const g = guard(page);
    await page.goto('/#/consentimento');
    const accept = page.getByTestId('consent-accept');
    await expect(accept).toBeDisabled();
    await page.getByTestId('consent-processing').check();
    await expect(accept).toBeDisabled(); // falta a idade
    await page.getByTestId('consent-processing').uncheck();
    await page.getByTestId('consent-adult').check();
    await expect(accept).toBeDisabled(); // falta o processamento
    await page.getByTestId('consent-processing').check();
    await expect(accept).toBeEnabled();
    await expect(page.getByTestId('consent-persistence')).not.toBeChecked(); // opcional e desligado por padrão
    await expect(page.getByTestId('consent-sharing')).toContainText('a cada envio');
    await accept.click();
    await expect(page).toHaveURL(/#\/meu-rosto$/);
    await expect(page.getByTestId('upload-photos')).toBeVisible();
    const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('faceform.consent.v1') || '{}'));
    expect(rec).toMatchObject({ processing: true, persistence: false, ageConfirmed: true, version: 2 });
    // nada foi gravado sem o consentimento de armazenamento
    const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(dbs).not.toContain('faceform-secure');
    g.assertClean();
  });

  test('a preferência de comunicação não altera nenhum resultado (mesma foto, preferências diferentes)', async ({ browser }) => {
    const results: Record<string, unknown>[] = [];
    for (const v of ['feminino', 'masculino']) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto('/');
      await page.getByTestId('entry-start').click();
      await page.getByTestId(`voice-${v}`).click();
      await page.getByTestId('voice-continue').click();
      await page.getByTestId('consent-processing').check();
      await page.getByTestId('consent-adult').check();
      await page.getByTestId('consent-accept').click();
      await uploadPhoto(page, FX('business-person.png'));
      results.push(await page.evaluate(() => {
        const s = (window as any).__faceform.get();
        const a = s.captures.frontal.analysis;
        return {
          measurements: a.measurements.map((m: any) => [m.id, m.value, m.provenance]),
          quality: a.quality.overall,
          harmony: s.harmony?.opportunities.map((o: any) => [o.procedureId, o.confidence]),
          skin: s.skin?.findings.map((f: any) => [f.id, f.value]),
        };
      }));
      await ctx.close();
    }
    expect(results[1]).toEqual(results[0]);
  });

  test('depois do consentimento a entrada não se repete; a preferência pode ser alterada em Privacidade', async ({ page }) => {
    await page.goto('/');
    await passOnboarding(page);
    await page.reload();
    await expect(page.getByTestId('upload-photos')).toBeVisible();
    await expect(page.getByTestId('entry')).toHaveCount(0);
    await page.goto('/#/privacidade');
    await expect(page.getByTestId('privacy-voice')).toContainText('Neutro');
    await page.getByTestId('change-voice').click();
    await expect(page.getByTestId('voice-step')).toBeVisible();
    await page.getByTestId('voice-feminino').click();
    await page.getByTestId('voice-continue').click();
    await expect(page.getByTestId('privacy-voice')).toContainText('Feminino');
    // excluir tudo revoga o consentimento, apaga a preferência e volta à entrada
    await page.getByTestId('delete-all').click();
    await page.getByTestId('delete-all-confirm').click();
    await expect(page.getByTestId('entry')).toBeVisible();
    expect(await page.evaluate(() => [localStorage.getItem('faceform.voice.v1'), localStorage.getItem('faceform.consent.v1')])).toEqual([null, null]);
  });

  test('celular (iPhone SE): entrada sem rolagem horizontal e com o botão Começar visível', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.getByTestId('entry-start')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - 375)).toBeLessThanOrEqual(1);
    for (const step of ['perfil', 'consentimento', 'privacidade']) {
      await page.goto(`/#/${step}`);
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - 375), step).toBeLessThanOrEqual(1);
    }
    await ctx.close();
  });
});

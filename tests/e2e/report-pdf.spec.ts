import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { acceptConsent, FX, guard, uploadPhoto } from './helpers';

/** Conta objetos de imagem no PDF (dicionários não são comprimidos pelo gerador). */
const imageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Subtype \/Image/g) ?? []).length;
const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

async function openReport(page: Page) {
  await acceptConsent(page);
  await uploadPhoto(page, FX('business-person.png'));
  await page.goto('/#/relatorio');
  await expect(page.getByTestId('report')).toContainText('Principais medidas');
}

test.describe('relatório PDF', () => {
  test('baixar PDF: sem fotos por padrão; com fotos só quando escolhido; tudo gerado no aparelho', async ({ page }) => {
    const g = guard(page);
    await openReport(page);

    await page.getByTestId('export-pdf').click();
    const dlg = page.getByTestId('pdf-dialog');
    await expect(dlg).toHaveAttribute('data-mode', 'download');
    await expect(page.getByTestId('pdf-photos-no')).toBeChecked();
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.getByTestId('pdf-generate').click()]);
    expect(dl.suggestedFilename()).toMatch(/^aesthetic-relatorio-\d{4}-\d{2}-\d{2}\.pdf$/);
    const pdf = readFileSync((await dl.path())!);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(4);
    expect(imageCount(pdf)).toBe(0);
    await expect(page.getByTestId('pdf-ready')).toBeVisible();
    await expect(page.getByTestId('pdf-size')).toContainText('sem fotografias');
    await page.getByTestId('pdf-close').click();
    await expect(dlg).toHaveCount(0);

    // nova abertura: a escolha volta para "sem fotos" (decisão a cada envio)
    await page.getByTestId('export-pdf').click();
    await expect(page.getByTestId('pdf-photos-no')).toBeChecked();
    await page.getByTestId('pdf-photos-yes').check();
    const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.getByTestId('pdf-generate').click()]);
    const pdf2 = readFileSync((await dl2.path())!);
    expect(imageCount(pdf2)).toBeGreaterThanOrEqual(2); // foto frontal + mapa de análise
    expect(pdf2.length).toBeGreaterThan(pdf.length);
    await expect(page.getByTestId('pdf-size')).toContainText('com fotografias');
    g.assertClean();
  });

  test('compartilhar: entrega o PDF à folha nativa do aparelho (WhatsApp, e-mail…) num segundo toque', async ({ page }) => {
    const g = guard(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __shared: { name: string; type: string; size: number; title?: string }[] };
      w.__shared = [];
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d: ShareData) => !!d.files?.length && d.files.every((f) => f.type === 'application/pdf') });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (d: ShareData) => {
          for (const f of d.files ?? []) w.__shared.push({ name: f.name, type: f.type, size: f.size, title: d.title });
        },
      });
    });
    await openReport(page);
    await page.getByTestId('share-report').click();
    await expect(page.getByTestId('pdf-dialog')).toHaveAttribute('data-mode', 'share');
    await page.getByTestId('pdf-generate').click();
    await expect(page.getByTestId('pdf-send')).toBeVisible({ timeout: 30_000 });
    // nada foi compartilhado antes do toque da pessoa
    expect(await page.evaluate(() => (window as any).__shared.length)).toBe(0);
    await page.getByTestId('pdf-send').click();
    await expect(page.getByTestId('pdf-sent')).toBeVisible();
    const shared = await page.evaluate(() => (window as any).__shared);
    expect(shared).toHaveLength(1);
    expect(shared[0].type).toBe('application/pdf');
    expect(shared[0].name).toMatch(/\.pdf$/);
    expect(shared[0].size).toBeGreaterThan(20_000);
    g.assertClean();
  });

  test('sem suporte a compartilhar arquivos: oferece baixar o PDF', async ({ page }) => {
    const g = guard(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    });
    await openReport(page);
    await page.getByTestId('share-report').click();
    await page.getByTestId('pdf-generate').click();
    await expect(page.getByTestId('pdf-share-unsupported')).toBeVisible({ timeout: 30_000 });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('pdf-download').click()]);
    expect(dl.suggestedFilename()).toMatch(/\.pdf$/);
    g.assertClean();
  });
});

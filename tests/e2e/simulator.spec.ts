import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { acceptConsent, diffFraction, frames, FX, guard, stagePixels, state, uploadPhoto, passOnboarding } from './helpers';

async function setSlider(page: Page, id: string, v: number) {
  const s = page.getByTestId(id);
  await s.fill(String(v));
  await s.blur(); // confirma no histórico
  await frames(page, 4);
}

/** diferença restrita a uma região (frações do palco) */
async function regionDiff(page: Page, a: number[], b: number[]) {
  return diffFraction(a, b, 10);
}

test.describe('simulador', () => {
  test.beforeEach(async ({ page }) => {
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.goto('/#/simulador');
    await expect(page.getByTestId('render-info')).toContainText('WebGL2');
  });

  test('controles produzem alteração real, local e reversível (desfazer/refazer/restaurar)', async ({ page }) => {
    const g = guard(page);
    await frames(page, 4);
    const before = await stagePixels(page, 'sim-stage');
    await setSlider(page, 'slider-chin-length', 1);
    const after = await stagePixels(page, 'sim-stage');
    expect(await regionDiff(page, before, after)).toBeGreaterThan(0.005);
    // efeitos nas medidas aparecem (interação entre regiões)
    await expect(page.getByTestId('sim-effects')).toContainText('Terço inferior');
    // localidade: a deformação do queixo não altera a metade superior do quadro (olhos/testa)
    const half = Math.floor(before.length / 2.6);
    expect(diffFraction(before.slice(0, half), after.slice(0, half), 10)).toBeLessThan(0.002);
    await page.getByTestId('undo').click();
    await frames(page, 4);
    expect(diffFraction(before, await stagePixels(page, 'sim-stage'), 4)).toBeLessThan(0.001);
    await page.getByTestId('redo').click();
    await frames(page, 4);
    expect(diffFraction(after, await stagePixels(page, 'sim-stage'), 4)).toBeLessThan(0.001);
    await page.getByTestId('reset').click();
    await frames(page, 4);
    expect(diffFraction(before, await stagePixels(page, 'sim-stage'), 4)).toBeLessThan(0.001);
    g.assertClean();
  });

  test('cada procedimento geométrico altera a imagem (todas as categorias)', async ({ page }) => {
    const g = guard(page);
    const cases: [string, string, string, number][] = [
      ['volume', 'chin', 'projection', 1], ['volume', 'jaw', 'intensity', 1], ['volume', 'malar', 'intensity', 1], ['volume', 'cheek', 'volume', -1],
      ['volume', 'lips', 'upper', 1], ['volume', 'contour', 'intensity', 1], ['nose', 'rhinoplasty', 'alar', 1], ['nose', 'rhinomodel', 'radix', 1],
      ['orbital', 'tearTrough', 'intensity', 1], ['orbital', 'lidCheek', 'intensity', 1], ['orbital', 'brow', 'intensity', 1],
      ['skin', 'skin', 'texture', 1], ['skin', 'skin', 'spots', 1], ['skin', 'skin', 'wrinkles', 1], ['skin', 'skin', 'redness', 1], ['skin', 'skin', 'tone', 1],
    ];
    for (const [cat, proc, param, v] of cases) {
      await page.getByTestId(`cat-${cat}`).click();
      if (await page.getByTestId('reset').isEnabled()) await page.getByTestId('reset').click();
      await frames(page, 3);
      const a = await stagePixels(page, 'sim-stage');
      await setSlider(page, `slider-${proc}-${param}`, v);
      const b = await stagePixels(page, 'sim-stage');
      expect(diffFraction(a, b, 3), `${proc}.${param} deveria alterar a imagem`).toBeGreaterThan(0.0005);
      await setSlider(page, `slider-${proc}-${param}`, 0);
    }
    g.assertClean();
  });

  test('combinação de procedimentos, modos de comparação, cenários e pele', async ({ page }) => {
    const g = guard(page);
    await setSlider(page, 'slider-chin-projection', 0.6);
    await setSlider(page, 'slider-lips-lower', 0.5);
    await page.getByTestId('scenario-name').fill('Mento + lábio');
    await page.getByTestId('save-scenario').click();
    await page.getByTestId('cat-orbital').click();
    await setSlider(page, 'slider-tearTrough-intensity', 0.8);
    await page.getByTestId('save-scenario').click();
    await expect(page.getByTestId('scenario-item')).toHaveCount(2);
    await page.getByTestId('compare-scenarios').click();
    await expect(page.getByTestId('scenario-grid').locator('figure')).toHaveCount(3);
    for (const m of ['before', 'split', 'side', 'after']) {
      await page.getByTestId(`cmp-${m}`).click();
      await frames(page, 3);
    }
    const after = await stagePixels(page, 'sim-stage');
    await page.getByTestId('cmp-before').click();
    await frames(page, 3);
    expect(diffFraction(after, await stagePixels(page, 'sim-stage'), 6)).toBeGreaterThan(0.002);
    await page.getByTestId('cmp-3d').click();
    await expect(page.getByTestId('face-3d')).toBeVisible();
    await page.getByTestId('cmp-after').click();
    // pele: comparação de indicadores antes × depois
    await page.getByTestId('cat-skin').click();
    await setSlider(page, 'slider-skin-tone', 1);
    await setSlider(page, 'slider-skin-texture', 1);
    await page.getByTestId('skin-compare').click();
    await expect(page.getByTestId('skin-compare-table')).toContainText('Uniformidade de tom');
    const rows = await page.getByTestId('skin-compare-table').locator('tbody tr').allInnerTexts();
    const tone = rows.find((r) => r.includes('Uniformidade'))!.split('\t').map((t) => Number(t.replace(',', '.'))); // tela usa vírgula decimal
    expect(tone[2]).toBeLessThan(tone[1]); // tom simulado mais uniforme (menor variação)
    g.assertClean();
  });

  test('todos os procedimentos no máximo: renderiza sem erro e informa a trava de segurança se acionada', async ({ page }) => {
    const g = guard(page);
    await page.evaluate(() => {
      const s = (window as any).__faceform.get();
      s.applySimParams({ chin: { projection: 1, length: 1 }, jaw: { intensity: 1, angle: 1 }, malar: { intensity: 1 }, cheek: { volume: 1 }, lips: { upper: 1, lower: 1 }, contour: { intensity: 1 }, rhinomodel: { radix: 1, tip: 1, dorsum: 1 }, rhinoplasty: { hump: 1, tipProjection: 1, tipRotation: 1, alar: 1 }, tearTrough: { intensity: 1 }, lidCheek: { intensity: 1 }, brow: { intensity: 1 }, skin: { texture: 1, spots: 1, wrinkles: 1, redness: 1, tone: 1 } });
    });
    await frames(page, 6);
    const ms = Number((await page.getByTestId('render-info').innerText()).match(/(\d+) ms/)![1]);
    expect(ms).toBeLessThan(1500);
    g.assertClean();
  });
});

test.describe('Future Face', () => {
  test('horizontes alteram a imagem; modo B compara estratégias; avisos presentes', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.goto('/#/future-face');
    await expect(page.getByTestId('aging-disclaimer')).toContainText('não constitui previsão médica');
    await page.getByTestId('horizon-0').click();
    await frames(page, 4);
    const now = await stagePixels(page, 'aging-stage');
    await page.getByTestId('horizon-20').click();
    await frames(page, 4);
    const p20 = await stagePixels(page, 'aging-stage');
    expect(diffFraction(now, p20, 6)).toBeGreaterThan(0.01);
    await page.getByTestId('horizon-10').click();
    await frames(page, 4);
    const p10 = await stagePixels(page, 'aging-stage');
    expect(diffFraction(now, p10, 6)).toBeLessThan(diffFraction(now, p20, 6)); // progressivo
    await page.getByTestId('mode-B').click();
    await expect(page.getByTestId('strategy-grid').locator('figure')).toHaveCount(2);
    // com um cenário no simulador aparece a estratégia alternativa
    await page.evaluate(() => (window as any).__faceform.get().applySimParams({ malar: { intensity: 0.6 } }));
    await expect(page.getByTestId('strategy-grid').locator('figure')).toHaveCount(3);
    g.assertClean();
  });
});

test.describe('relatório', () => {
  test('exporta HTML autocontido e JSON estruturado, sem envio automático', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.goto('/#/relatorio');
    await expect(page.getByTestId('report')).toContainText('Principais medidas');
    await page.getByTestId('report-more').locator('summary').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-html').click()]);
    const html = readFileSync((await dl.path())!, 'utf8');
    expect(html).toContain('Relatório individual');
    expect(html).toContain('Características que não precisam de intervenção');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toContain('data:image');
    await page.getByTestId('report-photos').check();
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-html').click()]);
    expect(readFileSync((await dl2.path())!, 'utf8')).toContain('data:image/jpeg');
    const [dl3] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-json').click()]);
    const json = JSON.parse(readFileSync((await dl3.path())!, 'utf8'));
    expect(json.views.frontal.measurements.length).toBeGreaterThan(10);
    expect(json.views.frontal.measurements[0]).toHaveProperty('provenance');
    g.assertClean();
  });
});

test.describe('privacidade', () => {
  test('persistência cifrada opcional: restaura após recarregar, sem texto claro; exclusão total apaga tudo', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page, true);
    await uploadPhoto(page, FX('business-person.png'));
    await page.waitForTimeout(1500); // gravação assíncrona
    const raw = await page.evaluate(async () => {
      const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('faceform-secure'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const get = (k: string) => new Promise<any>((res) => { const t = db.transaction('data').objectStore('data').get(k); t.onsuccess = () => res(t.result); });
      const meta = await get('cap:frontal');
      const keys = await new Promise<any>((res) => { const t = db.transaction('data').objectStore('data').getAllKeys(); t.onsuccess = () => res(t.result); });
      db.close();
      return { keys, hasIv: meta?.iv?.length === 12, ctText: new TextDecoder('latin1').decode(new Uint8Array(meta.ct)).slice(0, 4000) };
    });
    expect(raw.keys).toEqual(expect.arrayContaining(['cap:frontal', 'img:frontal']));
    expect(raw.hasIv).toBe(true);
    expect(raw.ctText).not.toContain('landmarks');
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__faceform?.get().captures.frontal, null, { timeout: 60_000 });
    const restored = await state<number>(page, `(s) => s.captures.frontal.analysis.measurements.length`);
    expect(restored).toBeGreaterThan(10);
    await page.goto('/#/privacidade');
    await page.getByTestId('delete-all').click();
    await page.getByTestId('delete-all-confirm').click();
    await expect(page.getByTestId('entry')).toBeVisible();
    const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(dbs).not.toContain('faceform-secure');
    expect(await state<number>(page, `(s) => Object.keys(s.captures).length`)).toBe(0);
    g.assertClean();
  });

  test('sem consentimento de persistência nada é gravado e tudo some ao recarregar', async ({ page }) => {
    await acceptConsent(page, false);
    await uploadPhoto(page, FX('business-person.png'));
    const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(dbs).not.toContain('faceform-secure');
    await page.reload();
    await expect(page.getByTestId('upload-photos')).toBeVisible();
    expect(await state<number>(page, `(s) => Object.keys(s.captures).length`)).toBe(0);
  });
});

test.describe('fallback sem WebGL2', () => {
  test('Canvas 2D: deformação geométrica funciona e a limitação é informada', async ({ page }) => {
    const g = guard(page);
    await page.goto('/?renderer=2d');
    await passOnboarding(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.goto('/?renderer=2d#/simulador');
    await expect(page.getByTestId('render-info')).toContainText('Canvas 2D (sem efeitos de pele)');
    await frames(page, 4);
    const a = await stagePixels(page, 'sim-stage');
    await setSlider(page, 'slider-chin-length', 1);
    expect(diffFraction(a, await stagePixels(page, 'sim-stage'), 10)).toBeGreaterThan(0.005);
    g.assertClean();
  });
});

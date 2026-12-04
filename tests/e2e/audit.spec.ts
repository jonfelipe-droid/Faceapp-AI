import { expect, test, type Page } from '@playwright/test';
import { acceptConsent, diffFraction, frames, FX, GEN, guard, stagePixels, state, uploadPhoto, passOnboarding } from './helpers';

/** Imagem sem rosto gerada no próprio navegador (gradiente). */
async function noFacePng(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 800;
    const g = c.getContext('2d')!;
    const gr = g.createLinearGradient(0, 0, 600, 800);
    gr.addColorStop(0, '#8a7a6a');
    gr.addColorStop(1, '#2a2420');
    g.fillStyle = gr;
    g.fillRect(0, 0, 600, 800);
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

test.describe('auditoria: todos os controles', () => {
  test('captura: ângulo intermediário → decisão manual; upload por vista; exclusão individual', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    // yaw ≈ 17°: entre as vistas → pendente, atribuído manualmente
    await page.getByTestId('file-input').setInputFiles(GEN('synthetic/synthetic_yaw-20.png'));
    await expect(page.getByTestId('pending')).toContainText('entre as vistas', { timeout: 60_000 });
    await page.getByTestId('pending').getByRole('button', { name: 'Oblíqua esquerda' }).click();
    await page.waitForFunction(() => !!(window as any).__faceform.get().captures.obliqueLeft, null, { timeout: 60_000 });
    // upload forçado numa vista incompatível: registrado, mas reprovado no controle de pose (não mede)
    await page.getByTestId('slot-profileLeft').click();
    await page.getByTestId('capture-step').getByRole('button', { name: /Enviar foto para Perfil esquerdo/ }).click();
    await page.getByTestId('slot-file-input').setInputFiles(GEN('synthetic/synthetic_yaw45.png'));
    await page.waitForFunction(() => !!(window as any).__faceform.get().captures.profileLeft, null, { timeout: 60_000 });
    await expect(page.getByTestId('slot-status-profileLeft')).toContainText('Reprovada');
    expect(await state<boolean>(page, `(s) => s.captures.profileLeft.analysis.measurements.every((m) => m.value === null)`)).toBe(true);
    await page.getByTestId('delete-profileLeft').click();
    await expect(page.getByTestId('slot-status-profileLeft')).toHaveCount(0);
    await page.getByTestId('slot-obliqueLeft').click();
    await page.getByTestId('delete-obliqueLeft').click();
    expect(await state<string[]>(page, `(s) => Object.keys(s.captures)`)).toEqual(['frontal']);
    g.assertClean();
  });

  test('perfil sem detecção → marcação manual guiada → medidas com proveniência manual', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await page.getByTestId('file-input').setInputFiles({ name: 'perfil.png', mimeType: 'image/png', buffer: await noFacePng(page) });
    await expect(page.getByTestId('pending')).toContainText('Nenhum rosto detectado', { timeout: 60_000 });
    await page.getByTestId('pending').getByRole('button', { name: 'Perfil direito' }).click();
    await expect(page.getByTestId('profile-annotator')).toBeVisible();
    const st = page.getByTestId('annotator-stage');
    await st.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = (await st.boundingBox())!;
    const pts = [[0.55, 0.25], [0.52, 0.32], [0.68, 0.45], [0.62, 0.5], [0.56, 0.52], [0.5, 0.48], [0.58, 0.58], [0.57, 0.65], [0.55, 0.75], [0.5, 0.8], [0.42, 0.84], [0.4, 0.95]];
    for (const [x, y] of pts) {
      await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
      await frames(page, 1);
    }
    await page.getByTestId('annotator-save').click();
    const ms = await state<{ id: string; prov: string; v: number | null }[]>(page, `(s) => s.captures.profileRight.analysis.measurements.map((m) => ({ id: m.id, prov: m.provenance, v: m.value }))`);
    const byId = Object.fromEntries(ms.map((m) => [m.id, m]));
    for (const id of ['nasolabialAngle', 'nasofrontalAngle', 'facialConvexity', 'nasalProjection', 'cervicomentalAngle']) {
      expect(byId[id].prov, id).toBe('manual');
      expect(byId[id].v, id).not.toBeNull();
    }
    await expect(page.getByTestId('slot-status-profileRight')).toContainText('Marcação manual');
    g.assertClean();
  });

  test('análise: comparar ângulos, ajustar linha do cabelo (vira manual), camadas e opacidade', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.getByTestId('file-input').setInputFiles(GEN('synthetic/synthetic_yaw45.png'));
    await page.waitForFunction(() => !!(window as any).__faceform.get().captures.obliqueRight, null, { timeout: 60_000 });
    await page.goto('/#/analise');
    await page.getByLabel('Comparar ângulos').check();
    await expect(page.getByTestId('compare-frontal')).toBeVisible();
    await expect(page.getByTestId('compare-obliqueRight')).toBeVisible();
    await page.getByLabel('Comparar ângulos').uncheck();
    await page.getByTestId('view-obliqueRight').click();
    await page.getByTestId('view-frontal').click();
    // opacidade altera o desenho
    await frames(page);
    const a = await stagePixels(page, 'face-viewer');
    await page.getByLabel('Transparência de Eixo central').fill('0.1');
    await frames(page);
    expect(diffFraction(a, await stagePixels(page, 'face-viewer'), 4)).toBeGreaterThan(0.0003);
    // arrasta a linha do cabelo
    await page.getByTestId('edit-hairline').check();
    const st = page.getByTestId('face-viewer');
    const t = await st.evaluate((el) => ({ s: Number(el.dataset.scale), tx: Number(el.dataset.tx), ty: Number(el.dataset.ty) }));
    const p = await page.evaluate(() => { const lm = (window as any).__faceform.get().captures.frontal.detection.landmarks; return { x: lm[30], y: lm[31] - 40 }; });
    const box = (await st.boundingBox())!;
    const sx = box.x + t.tx + p.x * t.s, sy = box.y + t.ty + p.y * t.s;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx, sy - 25, { steps: 5 });
    await page.mouse.up();
    expect(await state<string>(page, `(s) => s.captures.frontal.analysis.trichion.provenance`)).toBe('manual');
    expect(await state<string>(page, `(s) => s.captures.frontal.analysis.measurements.find((m) => m.id === 'upperThird').provenance`)).toBe('manual');
    await page.getByRole('button', { name: 'Limpar' }).click();
    expect(await state<boolean>(page, `(s) => Object.values(s.layers).every((l) => !l.on)`)).toBe(true);
    g.assertClean();
  });

  test('harmonização com caso de controle: card completo e pré-visualização no simulador', async ({ page }) => {
    const g = guard(page);
    await page.goto('/?testhooks=1');
    await passOnboarding(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.waitForFunction(() => !!(window as any).__faceform.debug);
    await page.evaluate(() => (window as any).__faceform.debug.modifyFrontal({ chin: { projection: -1, length: -0.9 } }));
    await page.goto('/?testhooks=1#/harmonizacao');
    const card = page.getByTestId('opp-chin');
    await expect(card).toBeVisible();
    await card.locator('summary').click();
    for (const k of ['1 · Característica observada', '2 · Por que influencia', '3 · Alternativas', '4 · Regiões afetadas', '5 · Benefícios potenciais', '6 · Limitações', '7 · Avaliação profissional'])
      await expect(card).toContainText(k);
    await expect(card).toContainText('Riscos relevantes');
    await expect(card).not.toContainText(/\d+\s?(ml|mL|unidades)/);
    await page.getByTestId('preview-chin').click();
    await expect(page.getByTestId('render-info')).toBeVisible();
    const v = await state<number>(page, `(s) => (s.sim.params.chin.projection ?? 0) + (s.sim.params.chin.length ?? 0)`);
    expect(v).toBeGreaterThan(0);
    g.assertClean();
  });

  test('simulador: carregar/excluir cenário e trocar de vista', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.getByTestId('file-input').setInputFiles(GEN('synthetic/synthetic_yaw45.png'));
    await page.waitForFunction(() => !!(window as any).__faceform.get().captures.obliqueRight, null, { timeout: 60_000 });
    await page.goto('/#/simulador');
    await page.getByTestId('slider-chin-projection').fill('0.8');
    await page.getByTestId('slider-chin-projection').blur();
    await page.getByTestId('save-scenario').click();
    await page.getByTestId('reset').click();
    expect(await state<number>(page, `(s) => s.sim.params.chin?.projection ?? 0`)).toBe(0);
    await page.getByTestId('scenario-item').getByRole('button', { name: 'Carregar' }).click();
    expect(await state<number>(page, `(s) => s.sim.params.chin.projection`)).toBeCloseTo(0.8);
    // projeção do mento é visível na vista oblíqua (deslocamento 3D projetado pela pose)
    await page.getByRole('button', { name: 'Obl. direita' }).click();
    await frames(page, 4);
    const after = await stagePixels(page, 'sim-stage');
    await page.getByTestId('cmp-before').click();
    await frames(page, 4);
    expect(diffFraction(after, await stagePixels(page, 'sim-stage'), 8)).toBeGreaterThan(0.002);
    await page.getByTestId('scenario-item').getByRole('button', { name: /Excluir/ }).click();
    await expect(page.getByTestId('scenario-item')).toHaveCount(0);
    g.assertClean();
  });

  test('Future Face: fatores informados alteram a projeção; comparação lado a lado', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.goto('/#/future-face');
    await page.getByTestId('horizon-10').click();
    await frames(page, 4);
    const a = await stagePixels(page, 'aging-stage');
    await page.getByRole('combobox').selectOption('alta');
    await page.getByLabel('Tabagismo').check();
    await page.getByTestId('aging-age').fill('62');
    await frames(page, 6);
    expect(diffFraction(a, await stagePixels(page, 'aging-stage'), 4)).toBeGreaterThan(0.002);
    await page.getByLabel('Comparar com o atual (lado a lado)').check();
    await frames(page, 3);
    g.assertClean();
  });

  test('relatório: imprimir chama a impressão do navegador; privacidade: ligar/desligar persistência', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.goto('/#/relatorio');
    await page.evaluate(() => { (window as any).__printed = 0; window.print = () => { (window as any).__printed++; }; });
    await page.getByTestId('report-more').locator('summary').click();
    await page.getByTestId('print').click();
    expect(await page.evaluate(() => (window as any).__printed)).toBe(1);
    await page.goto('/#/privacidade');
    await page.getByTestId('toggle-persist').check();
    await expect(page.getByTestId('toast')).toContainText('cifrada');
    const keys = await page.evaluate(async () => {
      const db: IDBDatabase = await new Promise((r) => { const q = indexedDB.open('faceform-secure'); q.onsuccess = () => r(q.result); });
      const k = await new Promise<any>((r) => { const t = db.transaction('data').objectStore('data').getAllKeys(); t.onsuccess = () => r(t.result); });
      db.close();
      return k;
    });
    expect(keys).toEqual(expect.arrayContaining(['cap:frontal', 'img:frontal']));
    await page.getByTestId('toggle-persist').uncheck();
    await expect(page.getByTestId('toast')).toContainText('apagados');
    const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(dbs).not.toContain('faceform-secure');
    g.assertClean();
  });
});

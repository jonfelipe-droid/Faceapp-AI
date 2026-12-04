import { expect, test } from '@playwright/test';
import { acceptConsent, diffFraction, frames, FX, GEN, guard, stagePixels, state, uploadPhoto } from './helpers';

test.describe('fluxo principal', () => {
  test('consentimento é obrigatório antes de qualquer processamento', async ({ page }) => {
    const g = guard(page);
    await page.goto('/');
    await expect(page.getByTestId('entry')).toBeVisible();
    await page.getByTestId('entry-start').click();
    await page.getByTestId('voice-neutro').click();
    await page.getByTestId('voice-continue').click();
    await expect(page.getByTestId('consent')).toBeVisible();
    await expect(page.getByTestId('consent-accept')).toBeDisabled();
    await page.getByTestId('consent-processing').check();
    await expect(page.getByTestId('consent-accept')).toBeDisabled(); // falta confirmar maioridade
    await page.getByTestId('consent-adult').check();
    await expect(page.getByTestId('consent-accept')).toBeEnabled();
    await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('upload-photos')).toBeVisible();
    g.assertClean();
  });

  test('upload frontal → detecção, qualidade, atribuição automática e análise desenhada', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await expect(page.getByTestId('slot-status-frontal')).toBeVisible();
    await expect(page.getByTestId('quality-panel')).toContainText('Mensurável');
    await expect(page.getByTestId('check-faceCount')).toContainText('OK');
    const info = await state<{ passes: number; n: number; view: string }>(page, `(s) => ({ passes: s.captures.frontal.detection.passes, n: s.captures.frontal.detection.landmarks.length, view: s.captures.frontal.view })`);
    expect(info.n).toBe(478 * 3);
    expect(info.passes).toBeGreaterThanOrEqual(4); // TTA executado
    await page.getByTestId('go-analysis').click();
    await page.getByTestId('processing-continue').click(); // habilita quando as etapas reais terminam
    await expect(page.getByTestId('face-viewer')).toBeVisible();
    await frames(page);
    const withLayers = await stagePixels(page, 'face-viewer');
    await page.getByTestId('toggle-analysis').uncheck();
    await frames(page);
    const original = await stagePixels(page, 'face-viewer');
    expect(diffFraction(withLayers, original, 6)).toBeGreaterThan(0.002); // camadas desenham algo
    await page.getByTestId('toggle-analysis').check();
    // cada camada produz alteração real e independente
    await frames(page);
    const before = await stagePixels(page, 'face-viewer');
    await page.getByTestId('layer-mesh').check();
    await frames(page);
    const mesh = await stagePixels(page, 'face-viewer');
    expect(diffFraction(before, mesh, 6)).toBeGreaterThan(0.01);
    await page.getByTestId('layer-mesh').uncheck();
    await frames(page);
    expect(diffFraction(before, await stagePixels(page, 'face-viewer'), 6)).toBeLessThan(0.001);
    g.assertClean();
  });

  test('pontos acompanham a imagem sob zoom e arrasto (seleção pelo landmark exato)', async ({ page }) => {
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.goto('/#/analise');
    await page.getByTestId('layer-points').check();
    const stage = page.getByTestId('face-viewer');
    const lmScreen = async (i: number) => {
      const t = await stage.evaluate((el) => ({ s: Number(el.dataset.scale), tx: Number(el.dataset.tx), ty: Number(el.dataset.ty) }));
      const p = await page.evaluate((i) => {
        const lm = (window as any).__faceform.get().captures.frontal.detection.landmarks;
        return { x: lm[i * 3], y: lm[i * 3 + 1] };
      }, i);
      const box = (await stage.boundingBox())!;
      return { x: box.x + t.tx + p.x * t.s, y: box.y + t.ty + p.y * t.s };
    };
    const clickAndCheck = async (i: number, name: string) => {
      await frames(page);
      const p = await lmScreen(i);
      await page.mouse.click(p.x, p.y);
      await expect(page.getByTestId('point-card')).toContainText(name);
    };
    await clickAndCheck(1, 'Pronasal');
    await clickAndCheck(152, 'Mento');
    // zoom com a roda do mouse sobre o rosto
    const c = await lmScreen(1);
    await page.mouse.move(c.x, c.y);
    await page.mouse.wheel(0, -300);
    await page.mouse.wheel(0, -300);
    await clickAndCheck(33, 'Canto externo do olho direito');
    // arrasto (pan)
    const p0 = await lmScreen(168);
    await page.mouse.move(p0.x + 40, p0.y + 40);
    await page.mouse.down();
    await page.mouse.move(p0.x - 30, p0.y + 10, { steps: 6 });
    await page.mouse.up();
    await clickAndCheck(168, 'Násio');
    // o ponto desenhado está exatamente sob a coordenada calculada: pixel muda ao ligar/desligar a camada
    const q = await lmScreen(468);
    const px = async () => stage.evaluate((el, q) => {
      const cv = el.querySelector('canvas') as HTMLCanvasElement;
      const r = el.getBoundingClientRect();
      const dpr = cv.width / r.width;
      const d = cv.getContext('2d')!.getImageData(Math.round((q.x - r.left) * dpr), Math.round((q.y - r.top) * dpr), 1, 1).data;
      return [d[0], d[1], d[2]];
    }, q);
    await frames(page);
    const on = await px();
    await page.getByTestId('layer-points').uncheck();
    await frames(page);
    const off = await px();
    expect(Math.abs(on[0] - off[0]) + Math.abs(on[1] - off[1]) + Math.abs(on[2] - off[2])).toBeGreaterThan(40);
  });

  test('recusa imagem com duas pessoas e não guarda dados do rosto', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await page.getByTestId('file-input').setInputFiles(FX('man-woman-okay.jpg'));
    await expect(page.getByTestId('toast')).toContainText('Mais de uma pessoa', { timeout: 60_000 });
    const n = await state<number>(page, `(s) => Object.keys(s.captures).length`);
    expect(n).toBe(0);
    g.assertClean();
  });

  test('vista oblíqua é atribuída automaticamente pela pose', async ({ page }) => {
    await acceptConsent(page);
    await page.getByTestId('file-input').setInputFiles(GEN('synthetic/synthetic_yaw45.png'));
    await page.waitForFunction(() => Object.keys((window as any).__faceform.get().captures).length > 0, null, { timeout: 60_000 });
    const views = await state<string[]>(page, `(s) => Object.keys(s.captures)`);
    expect(views).toEqual(['obliqueRight']);
  });

  test('proporções: proveniência explícita e seleção desenha a medida', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('portrait.jpg'));
    await page.goto('/#/proporcoes');
    await expect(page.getByTestId('prov-intercanthal')).toHaveText('Observado');
    await expect(page.getByTestId('prov-lipRatio')).toHaveText('Indisponível'); // sorriso
    await expect(page.getByTestId('m-lipRatio')).toContainText('sorriso');
    await expect(page.getByTestId('prov-cervicomentalAngle')).toHaveCount(0); // só em perfil
    await frames(page);
    const a = await stagePixels(page, 'proportions-viewer');
    await page.getByTestId('m-noseWidth').locator('.mitem-select').click();
    await frames(page);
    expect(diffFraction(a, await stagePixels(page, 'proportions-viewer'), 6)).toBeGreaterThan(0.0005);
    g.assertClean();
  });

  test('harmonização: categorias, preservação e mapa de dependências interativo', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    await page.goto('/#/harmonizacao');
    for (const t of ['Oportunidades de baixo impacto', 'Possibilidades de tratamento não invasivo', 'Possibilidades de procedimentos minimamente invasivos', 'Possibilidades cirúrgicas', 'Cuidados dermatológicos', 'Características que não precisam de intervenção'])
      await expect(page.getByText(t, { exact: true })).toBeVisible();
    await expect(page.getByTestId('preserve')).toContainText('dentro da faixa');
    await page.getByTestId('dependency-map').getByText('Região malar').click();
    await expect(page.getByTestId('dependency-map')).toContainText('transição olheira–bochecha');
    const body = await page.locator('main').innerText();
    expect(body).not.toMatch(/\b\d+\s?(ml|mL|unidades|UI)\b/);
    g.assertClean();
  });

  test('todas as telas abrem sem erros e sem requisições externas', async ({ page }) => {
    const g = guard(page);
    await acceptConsent(page);
    await uploadPhoto(page, FX('business-person.png'));
    for (const r of ['analise', 'proporcoes', 'harmonizacao', 'simulador', 'future-face', 'relatorio', 'privacidade', 'meu-rosto']) {
      await page.goto(`/#/${r}`);
      await expect(page.locator('main.page')).toBeVisible();
      await page.waitForTimeout(400);
    }
    await page.goto('/#/analise');
    await page.getByTestId('tab-simetria').click();
    await expect(page.getByTestId('symmetry-panel')).toBeVisible();
    await page.getByTestId('tab-pele').click();
    await expect(page.getByTestId('skin-panel')).toContainText('Manchas pigmentares aparentes');
    await page.getByTestId('tab-3d').click();
    await expect(page.getByTestId('face-3d')).toBeVisible();
    g.assertClean();
  });
});

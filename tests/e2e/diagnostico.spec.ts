/**
 * Fase F — modo de diagnóstico (?diag=1) e verificação por pixels no navegador real (WebGL2):
 * progressão 0/25/50/75/100% de cada parâmetro geométrico, paridade WebGL × CPU, reprodutibilidade e
 * exportação JSON sem fotografias. "100%" = limite superior da faixa operacional (não milímetros).
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CALIBRATION } from '../../src/core/simulation/calibration';
import { PROCEDURES } from '../../src/core/simulation/operators';
import { diffFraction, frames, FX, guard, stagePixels, uploadPhoto } from './helpers';

const GEO = PROCEDURES.filter((p) => p.kind === 'geometric' && p.category !== 'aging');
const LEVELS = [0, 0.25, 0.5, 0.75, 1];
const num = (s: string) => Number(s.replace('.', '').replace(',', '.'));

async function apply(page: Page, params: Record<string, Record<string, number>>) {
  await page.evaluate((p) => (window as any).__faceform.get().applySimParams(p), params);
  await frames(page, 3);
}

/** pixels alterados (fração, 0–1) e campo máx. (px) medidos pelo painel de diagnóstico, no render real */
async function measure(page: Page) {
  await page.getByTestId('diag-measure').click();
  const txt = await page.getByTestId('diag-pixels').innerText();
  const m = txt.match(/^([\d,]+)%/);
  const fraction = m ? num(m[1]) / 100 : NaN;
  let field = 0;
  const rows = page.getByTestId('diag-table').locator('tbody tr');
  if (await rows.count()) field = num((await rows.first().locator('td').nth(5).innerText()).split('·')[0].trim());
  return { fraction, field, safety: (await page.getByTestId('diag-safety').count()) ? num(await page.getByTestId('diag-safety').innerText()) : 1 };
}

/** consentimento + upload em uma URL com query (?diag=1 / ?renderer=…), sem recarregar depois */
async function startAt(page: Page, query: string) {
  await page.goto(`/${query}`);
  await page.getByTestId('consent-processing').check();
  await page.getByTestId('consent-adult').check();
  await page.getByTestId('consent-accept').click();
  await expect(page.getByTestId('upload-photos')).toBeVisible();
  await uploadPhoto(page, FX('business-person.png'));
  await page.evaluate(() => (location.hash = '#/simulador'));
}

test.describe('modo de diagnóstico', () => {
  test('sem ?diag=1 não há painel nem camadas de diagnóstico', async ({ page }) => {
    await startAt(page, '');
    await expect(page.getByTestId('render-info')).toContainText('WebGL2');
    await expect(page.getByTestId('diag-panel')).toHaveCount(0);
  });

  test('com ?diag=1: camadas desenham sobre o palco; JSON sem fotos nem coordenadas absolutas', async ({ page }) => {
    const g = guard(page);
    await startAt(page, '?diag=1');
    await expect(page.getByTestId('render-info')).toContainText('WebGL2');
    await expect(page.getByTestId('diag-panel')).toBeVisible();

    await apply(page, { brow: { intensity: 1 }, chin: { projection: 0.8 } });
    for (const id of ['anchors', 'controls', 'vectors', 'radii', 'meshOriginal', 'meshDeformed', 'landmarks', 'indices'] as const) {
      const cb = page.getByTestId(`diag-layer-${id}`);
      const wasOn = await cb.isChecked();
      const a = await stagePixels(page, 'sim-stage');
      await cb.setChecked(!wasOn);
      await frames(page, 3);
      const b = await stagePixels(page, 'sim-stage');
      expect(diffFraction(a, b, 3), `camada ${id} deve alterar o desenho do palco`).toBeGreaterThan(0.0003);
      await cb.setChecked(wasOn);
    }
    await expect(page.getByTestId('diag-table')).toContainText('brow');
    await expect(page.getByTestId('diag-table')).toContainText('chin');
    expect(await page.getByTestId('diag-render-ms').innerText()).toMatch(/\d/);

    const px = await measure(page);
    expect(px.fraction).toBeGreaterThan(0.001);

    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('diag-export').click()]);
    const raw = readFileSync((await dl.path())!, 'utf8');
    const json = JSON.parse(raw);
    expect(json.operators.map((o: { id: string }) => o.id)).toEqual(expect.arrayContaining(['brow', 'chin']));
    expect(json.safetyScale).toBeGreaterThan(0);
    expect(json.pixelDiff.changedFraction).toBeGreaterThan(0);
    expect(raw).not.toContain('data:image');
    expect(raw).not.toMatch(/https?:\/\//);
    expect(raw.length).toBeLessThan(200_000);
    expect(raw).not.toContain('"landmarks": ['); // nenhuma lista de coordenadas do rosto
    g.assertClean();
  });
});

test.describe('verificação por pixels no WebGL2 — progressão 0/25/50/75/100%', () => {
  test.beforeEach(async ({ page }) => {
    await startAt(page, '?diag=1');
    await expect(page.getByTestId('diag-panel')).toBeVisible();
    await expect(page.getByTestId('render-info')).toContainText('WebGL2');
  });

  const groups: Record<string, string[]> = {
    'rosto e contorno': ['brow', 'chin', 'jaw', 'contour'],
    'volume': ['malar', 'cheek', 'lips'],
    'nariz e olhar': ['rhinomodel', 'rhinoplasty', 'tearTrough', 'lidCheek'],
  };
  for (const [name, ids] of Object.entries(groups)) {
    test(`${name}: 0% = original; pixels e campo crescem a cada passo; sem erros`, async ({ page }) => {
      test.setTimeout(300_000);
      const g = guard(page);
      for (const p of GEO.filter((x) => ids.includes(x.id))) {
        for (const q of p.params) {
          for (const sign of q.min < 0 ? [1, -1] : [1]) {
            const peak = sign > 0 ? q.max : q.min;
            const rows: { t: number; fraction: number; field: number; safety: number }[] = [];
            for (const t of LEVELS) {
              await apply(page, t === 0 ? {} : { [p.id]: { [q.id]: peak * t } });
              rows.push({ t, ...(await measure(page)) });
            }
            const tag = `${p.id}.${q.id}${sign > 0 ? '+' : '−'}`;
            expect(rows[0].fraction, `${tag} 0% deve ser idêntico ao original`).toBe(0);
            for (let i = 1; i < rows.length; i++) {
              expect(rows[i].fraction, `${tag} pixels em ${rows[i].t * 100}%`).toBeGreaterThanOrEqual(rows[i - 1].fraction - 1e-6);
              if (i >= 2) expect(rows[i].field, `${tag} campo em ${rows[i].t * 100}%`).toBeGreaterThanOrEqual(rows[i - 1].field * (rows[i].safety < 1 ? 0.99 : 1.0001));
            }
            // de frente só se exige efeito onde a vista-alvo da calibração é a frontal; operadores de projeção
            // (raiz/ponta/dorso, olheira) aparecem de lado — a verificação deles em ±45° está em tests/unit/progression.test.ts
            const frontalTarget = CALIBRATION[p.id]?.[q.id]?.target.view === 'frontal';
            if (frontalTarget) expect(rows[4].fraction, `${tag} 100% deve ser perceptível de frente`).toBeGreaterThan(0.0004);
            expect(rows[4].fraction, `${tag} 100% >= 25%`).toBeGreaterThanOrEqual(rows[1].fraction * 0.999);
          }
        }
      }
      g.assertClean();
    });
  }

  test('paridade WebGL × CPU e reprodutibilidade (mesmos parâmetros → mesmos pixels)', async ({ page }) => {
    test.setTimeout(240_000);
    const g = guard(page);
    const combos: Record<string, Record<string, number>>[] = [{ brow: { intensity: 1 } }, { chin: { projection: 1, length: 0.6 } }, { malar: { intensity: 1 } }, { rhinoplasty: { alar: 1 } }];
    for (const P of combos) {
      await apply(page, P);
      await page.getByTestId('diag-parity-run').click();
      const txt = await page.getByTestId('diag-parity').innerText();
      const frac = num(txt.match(/^([\d,]+)%/)![1]) / 100;
      expect(frac, `${JSON.stringify(P)}: WebGL × CPU — ${txt}`).toBeLessThan(0.02);
    }
    const P = { chin: { projection: 0.7 }, lips: { upper: 0.5 } };
    await apply(page, P);
    const a = await stagePixels(page, 'sim-stage');
    await apply(page, {});
    await apply(page, P);
    expect(diffFraction(a, await stagePixels(page, 'sim-stage'), 0)).toBe(0);
    g.assertClean();
  });

  test('combinação de todos os procedimentos no máximo: sem erro, com trava informada e estado restaurável', async ({ page }) => {
    const g = guard(page);
    await apply(page, {});
    const base = await stagePixels(page, 'sim-stage');
    const all = Object.fromEntries(GEO.map((p) => [p.id, Object.fromEntries(p.params.map((q) => [q.id, q.max]))]));
    await apply(page, all);
    expect(num(await page.getByTestId('diag-jacobian').innerText())).toBeGreaterThanOrEqual(0.35);
    expect(diffFraction(base, await stagePixels(page, 'sim-stage'), 6)).toBeGreaterThan(0.01);
    await page.getByTestId('undo').click();
    await frames(page, 4);
    expect(diffFraction(base, await stagePixels(page, 'sim-stage'), 3)).toBeLessThan(0.001);
    await page.getByTestId('redo').click();
    await frames(page, 4);
    await page.getByTestId('reset').click();
    await frames(page, 4);
    expect(diffFraction(base, await stagePixels(page, 'sim-stage'), 3)).toBeLessThan(0.001);
    g.assertClean();
  });
});

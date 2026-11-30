import { expect, test, type BrowserContext, type CDPSession, type Locator, type Page } from '@playwright/test';
import { FX, guard } from './helpers';

/**
 * Regressão: os controles do simulador não podem sair do lugar, nem a página rolar, enquanto o dedo
 * arrasta. Causa original: o painel "Efeitos nas medidas" aparecia ACIMA dos controles no layout de
 * uma coluna e empurrava tudo para baixo. O Chromium compensa rolando a página (scroll anchoring); o
 * Safari/iPhone não compensa — por isso cada teste roda com e sem a compensação.
 */

const PHONES = [
  { name: 'iphone-14', viewport: { width: 390, height: 844 } },
  { name: 'iphone-se', viewport: { width: 375, height: 667 } },
];

async function openSimulator(ctx: BrowserContext, anchoring: boolean) {
  const page = await ctx.newPage();
  const g = guard(page);
  await page.goto('/');
  await page.getByTestId('consent-processing').check();
  await page.getByTestId('consent-adult').check();
  await page.getByTestId('consent-accept').click();
  await page.getByTestId('file-input').setInputFiles(FX('business-person.png'));
  await page.waitForFunction(() => !!(window as any).__faceform?.get().captures.frontal, null, { timeout: 90_000 });
  await expect(page.getByTestId('busy')).toHaveCount(0);
  await page.goto('/#/simulador');
  await expect(page.getByTestId('render-info')).toContainText('WebGL2');
  if (!anchoring) await page.addStyleTag({ content: '*{overflow-anchor:none !important}' });
  return { page, g };
}

interface Sample {
  step: number;
  fingerX: number;
  top: number;
  scrollY: number;
  value: number;
}

/** Rola a página até o controle ficar logo abaixo do visualizador fixo (como uma pessoa faria). */
async function reveal(page: Page, slider: Locator) {
  await slider.scrollIntoViewIfNeeded();
  for (let k = 0; k < 3; k++) {
    await page.evaluate((sel) => {
      const viewer = document.querySelector('.sticky-mobile')?.getBoundingClientRect().bottom ?? 0;
      const el = document.querySelector(sel)!.getBoundingClientRect();
      window.scrollBy(0, el.top - (viewer + 70));
    }, await slider.evaluate((e) => `[data-testid="${e.getAttribute('data-testid')}"]`));
    await page.waitForTimeout(200);
  }
}

class Touch {
  constructor(private cdp: CDPSession) {}
  async start(x: number, y: number) { await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); }
  async move(x: number, y: number) { await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); }
  async end() { await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
}

async function sample(slider: Locator, page: Page, step: number, fingerX: number): Promise<Sample> {
  return {
    step,
    fingerX,
    top: await slider.evaluate((e) => Math.round(e.getBoundingClientRect().top * 10) / 10),
    scrollY: await page.evaluate(() => Math.round(scrollY * 10) / 10),
    value: await slider.evaluate((e) => Number((e as HTMLInputElement).value)),
  };
}

/**
 * Arrasta com toque real (CDP). O dedo começa SOBRE O POLEGAR (posição atual do valor), como numa
 * pessoa de verdade, e segue até a fração `to` da trilha. Devolve amostras por passo.
 */
async function drag(page: Page, touch: Touch, slider: Locator, to: number, steps: number, pauseMs: number): Promise<Sample[]> {
  const box = (await slider.boundingBox())!;
  const { min, max, value } = await slider.evaluate((e) => ({ min: Number((e as HTMLInputElement).min), max: Number((e as HTMLInputElement).max), value: Number((e as HTMLInputElement).value) }));
  const frac = (v: number) => (v - min) / (max - min);
  const x = (f: number) => box.x + 12 + (box.width - 24) * f; // margem do polegar
  const y = box.y + box.height / 2;
  const from = frac(value);
  const out: Sample[] = [];
  await touch.start(x(from), y);
  for (let i = 1; i <= steps; i++) {
    const f = from + ((to - from) * i) / steps;
    await touch.move(x(f), y);
    if (pauseMs) await page.waitForTimeout(pauseMs);
    const smp = await sample(slider, page, i, f);
    out.push({ ...smp, value: frac(smp.value) });
  }
  return out;
}

function assertStable(samples: Sample[], base: { top: number; scrollY: number }, label: string) {
  const topDev = Math.max(...samples.map((s) => Math.abs(s.top - base.top)));
  const scrollDev = Math.max(...samples.map((s) => Math.abs(s.scrollY - base.scrollY)));
  expect(topDev, `${label}: o controle saiu ${topDev}px da posição inicial na tela`).toBeLessThanOrEqual(2);
  expect(scrollDev, `${label}: a página rolou ${scrollDev}px durante o arrasto`).toBeLessThanOrEqual(2);
}

for (const phone of PHONES) {
  for (const anchoring of [true, false]) {
    const tag = `${phone.name} ${anchoring ? '(com scroll anchoring: Chrome/Android)' : '(sem scroll anchoring: Safari/iPhone)'}`;
    test.describe(`sliders no celular — ${tag}`, () => {

      test('arrasto contínuo: posição vertical e rolagem estáveis; valor acompanha o dedo', async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: phone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, baseURL: 'http://localhost:4173' });
        const { page, g } = await openSimulator(ctx, anchoring);
        const slider = page.getByTestId('slider-chin-length');
        await reveal(page, slider);
        const touch = new Touch(await ctx.newCDPSession(page));
        const base = await sample(slider, page, 0, 0);
        const s = await drag(page, touch, slider, 0.98, 40, 15);
        await touch.end();
        assertStable(s, base, 'contínuo →');
        // o valor segue o dedo sem saltos: depois que o gesto é reconhecido, erro ≤ 8% da trilha em toda amostra
        const first = s.findIndex((m) => m.value > 0.001);
        expect(first, 'o gesto nunca foi reconhecido').toBeGreaterThanOrEqual(0);
        expect(first, 'o valor demorou demais para começar a seguir o dedo').toBeLessThanOrEqual(6);
        for (const m of s.slice(first)) expect(Math.abs(m.value - m.fingerX), `valor ${m.value.toFixed(2)} vs dedo ${m.fingerX.toFixed(2)}`).toBeLessThanOrEqual(0.08);
        for (let i = 1; i < s.length; i++) expect(s[i].value).toBeGreaterThanOrEqual(s[i - 1].value - 0.01);
        expect(s[s.length - 1].value).toBeGreaterThan(0.9);
        g.assertClean();
        await ctx.close();
      });

      test('arrasto rápido, lento, nos dois sentidos, nas extremidades, com interrupção e retomada', async ({ browser }) => {
        test.setTimeout(150_000);
        const ctx = await browser.newContext({ viewport: phone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, baseURL: 'http://localhost:4173' });
        const { page, g } = await openSimulator(ctx, anchoring);
        const slider = page.getByTestId('slider-chin-length');
        await reveal(page, slider);
        const touch = new Touch(await ctx.newCDPSession(page));
        const base = await sample(slider, page, 0, 0);
        // rápido (poucos passos, sem pausa)
        assertStable(await drag(page, touch, slider, 0.95, 5, 0), base, 'rápido');
        await touch.end();
        // lento, de volta (sentido oposto)
        assertStable(await drag(page, touch, slider, 0.05, 30, 40), base, 'lento ←');
        await touch.end();
        // extremidades
        assertStable(await drag(page, touch, slider, 1.0, 12, 10), base, 'extremidade máxima');
        await touch.end();
        expect((await sample(slider, page, 0, 1)).value, 'deve alcançar o máximo').toBeGreaterThan(0.97);
        assertStable(await drag(page, touch, slider, 0.0, 12, 10), base, 'extremidade mínima');
        await touch.end();
        expect((await sample(slider, page, 0, 0)).value, 'deve alcançar o mínimo').toBeLessThan(0.03);
        // interrupção e retomada: solta no meio, espera, toca de novo e continua
        assertStable(await drag(page, touch, slider, 0.5, 15, 15), base, 'antes da pausa');
        await touch.end();
        await page.waitForTimeout(500);
        assertStable(await drag(page, touch, slider, 0.9, 15, 15), base, 'após retomada');
        await touch.end();
        // o histórico só recebe UM registro por gesto concluído (commit no fim do arrasto)
        const past = await page.evaluate(() => (window as any).__faceform.get().sim.past.length);
        expect(past, 'cada gesto deve gerar no máximo um item de histórico').toBeLessThanOrEqual(6);
        g.assertClean();
        await ctx.close();
      });

      test('trocar de categoria e rolar a página no meio do uso não desloca o controle em uso', async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: phone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, baseURL: 'http://localhost:4173' });
        const { page, g } = await openSimulator(ctx, anchoring);
        let slider = page.getByTestId('slider-chin-length');
        await reveal(page, slider);
        const touch = new Touch(await ctx.newCDPSession(page));
        await drag(page, touch, slider, 0.6, 12, 10);
        await touch.end();
        // muda de categoria e usa outro controle
        await page.getByTestId('cat-orbital').click();
        slider = page.getByTestId('slider-brow-intensity');
        await reveal(page, slider);
        const base = await sample(slider, page, 0, 0);
        const s = await drag(page, touch, slider, 0.98, 30, 15);
        await touch.end();
        assertStable(s, base, 'outra categoria');
        // rolagem manual da página volta a funcionar normalmente (o gesto sobre a trilha não a bloqueia permanentemente)
        const y0 = await page.evaluate(() => scrollY);
        await page.mouse.wheel(0, 300);
        await page.waitForTimeout(250);
        expect(await page.evaluate(() => scrollY)).not.toBe(y0);
        g.assertClean();
        await ctx.close();
      });
    });
  }
}

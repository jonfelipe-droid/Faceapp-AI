/**
 * Leitura facial contínua (scanner) com a câmera SIMULADA do Chromium (vídeo Y4M de varredura da cabeça,
 * gerado por scripts/generate-fixtures.mjs). A simulação prova o encadeamento (câmera ao vivo → validações →
 * melhor quadro → motor de análise), mas NÃO substitui o teste em aparelhos reais (iPhone/Android).
 *
 * Limite conhecido da simulação: o rosto sintético só alcança ≈62° de giro medido; perto de 70° o detector
 * perde o rosto. Por isso os perfis (faixa padrão 60–100°) são cobertos de dois jeitos: (1) com a
 * configuração padrão, "seguir sem esta vista" registra a limitação; (2) com faixas de perfil ajustadas
 * ao que o vídeo alcança (configuração explícita, só no teste), a leitura completa as cinco vistas sozinha.
 */
import { chromium, expect, test, type Page } from '@playwright/test';
import { acceptConsent, guard, state } from './helpers';

const VIEWS = ['frontal', 'obliqueRight', 'obliqueLeft', 'profileRight', 'profileLeft'];

async function setScanConfig(page: Page, cfg: Record<string, unknown>) {
  await page.evaluate((c) => ((window as any).__faceform.scanConfig = c), cfg);
}

async function stepState(page: Page, v: string) {
  return page.getByTestId(`scan-step-${v}`).getAttribute('data-state');
}

test.describe('leitura facial contínua', () => {
  test('modo individual: câmera frontal aberta o tempo todo, vistas registradas sozinhas, perfis com limitação explícita, entrega ao motor', async ({ page }) => {
    test.setTimeout(240_000);
    const g = guard(page);
    await acceptConsent(page);
    await expect(page.getByTestId('scan-modes')).toBeVisible();
    // perfis inalcançáveis no vídeo sintético: oferta de "seguir sem" mais cedo (só no teste)
    await setScanConfig(page, { offerSkipAfterMs: 4000 });
    await page.getByTestId('scan-mode-self').click();
    const sc = page.getByTestId('face-scanner');
    await expect(sc).toHaveAttribute('data-mode', 'self');
    await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
    // câmera real (não ilustração) e prévia espelhada no modo individual
    const vid = page.getByTestId('scan-video');
    await expect.poll(() => vid.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
    expect(await vid.evaluate((v) => getComputedStyle(v).transform)).toContain('-1');
    await expect(page.getByTestId('scan-instruction')).toContainText('Olhe diretamente');
    await expect(page.getByTestId('scan-step-frontal')).toHaveAttribute('data-state', 'current');
    for (const k of ['position', 'framing', 'quality']) await expect(page.getByTestId(`scan-gate-${k}`)).toBeVisible();

    // nenhum toque: frontal → oblíqua D → oblíqua E
    await expect(page.getByTestId('scan-step-frontal')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
    await expect(sc).toHaveAttribute('data-target', 'obliqueRight');
    await expect(page.getByTestId('scan-instruction')).toContainText('para a sua esquerda');
    // a seta aponta para onde a pessoa deve girar NA PRÉVIA espelhada (esquerda da pessoa = esquerda da tela)
    await expect.poll(async () => {
      const [yaw] = ((await sc.getAttribute('data-pose')) ?? '').split(',').map(Number);
      const dir = await page.getByTestId('scan-arrow').getAttribute('data-dir').catch(() => null);
      return yaw > -20 && dir !== null ? dir : 'esperando';
    }, { timeout: 60_000, intervals: [200] }).toBe('left');
    await expect(page.getByTestId('scan-step-obliqueRight')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
    await expect(page.getByTestId('scan-step-obliqueLeft')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
    expect(await page.getByTestId('scan-step-frontal').getAttribute('data-state')).toBe('done');

    // perfis: seguir sem a vista exige escolha explícita e registra a limitação
    await expect(sc).toHaveAttribute('data-target', 'profileRight');
    await page.getByTestId('scan-skip').click({ timeout: 30_000 });
    await expect(page.getByTestId('scan-step-profileRight')).toHaveAttribute('data-state', 'skipped');
    await page.getByTestId('scan-skip').click({ timeout: 30_000 });
    await expect(sc).toHaveAttribute('data-phase', 'review');
    await expect(page.getByTestId('scan-limitations')).toContainText('Perfil direito');
    await expect(page.getByTestId('scan-limitations')).toContainText('Perfil esquerdo');
    // a câmera foi desligada ao concluir
    expect(await page.evaluate(() => document.querySelector('[data-testid=scan-video]'))).toBeNull();

    await page.getByTestId('scan-use').click();
    await expect(sc).toHaveCount(0, { timeout: 120_000 });
    await page.waitForFunction(() => Object.keys((window as any).__faceform.get().captures).length >= 3, null, { timeout: 120_000 });
    await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 120_000 });
    const caps = await state<Record<string, { source: string; measurable: boolean; lmOk: boolean }>>(page, `(s) => Object.fromEntries(Object.entries(s.captures).map(([v, c]) => [v, { source: c.source, measurable: c.analysis.quality.measurable, lmOk: !!c.detection && c.detection.landmarks.length === 478 * 3 }]))`);
    expect(Object.keys(caps).sort()).toEqual(['frontal', 'obliqueLeft', 'obliqueRight']);
    for (const c of Object.values(caps)) expect(c).toEqual({ source: 'camera', measurable: true, lmOk: true });
    // mesmo formato de antes: a imagem guardada NÃO é espelhada (lado direito da pessoa à esquerda da imagem)
    expect(await state<boolean>(page, `(s) => { const l = s.captures.frontal.detection.landmarks; return l[33*3] < l[263*3]; }`)).toBe(true);
    await expect(page.getByTestId('scan-limits')).toContainText('Perfil direito');
    // integração com o motor existente: a análise abre normalmente
    await page.getByTestId('go-analysis').click();
    await expect(page).toHaveURL(/#\/analise$/, { timeout: 60_000 });
    // nada gravado sem o consentimento de armazenamento; nenhuma requisição externa
    const dbs = await page.evaluate(async () => ((await indexedDB.databases?.()) ?? []).map((d) => d.name));
    expect(dbs).not.toContain('faceform-secure');
    g.assertClean();
  });

  test('modo profissional: câmera traseira solicitada, prévia sem espelho, cinco vistas automáticas sem duplicatas', async ({ page }) => {
    test.setTimeout(300_000);
    const g = guard(page);
    await page.addInitScript(() => {
      const md = navigator.mediaDevices;
      const orig = md.getUserMedia.bind(md);
      (window as any).__gumCalls = [];
      md.getUserMedia = (c) => {
        (window as any).__gumCalls.push(JSON.parse(JSON.stringify(c)));
        return orig(c);
      };
    });
    await acceptConsent(page);
    // faixas de perfil ajustadas ao que o rosto sintético alcança (−62° / +57° medidos); separação mínima entre
    // vistas reduzida na mesma proporção. Os valores padrão (perfil 60–100°, separação 15°) estão nos testes unitários.
    await setScanConfig(page, {
      yawWindows: {
        frontal: { min: -8, max: 8, target: 0 },
        obliqueLeft: { min: 28, max: 46, target: 40 },
        obliqueRight: { min: -50, max: -28, target: -45 },
        profileLeft: { min: 51, max: 100, target: 57 },
        profileRight: { min: -100, max: -54, target: -62 },
      },
      minYawSeparation: 6,
      holdMs: 500,
    });
    await page.getByTestId('scan-mode-pro').click();
    const sc = page.getByTestId('face-scanner');
    await expect(sc).toHaveAttribute('data-mode', 'pro');
    await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
    const calls = await page.evaluate(() => (window as any).__gumCalls);
    expect(calls.at(-1).video.facingMode).toEqual({ ideal: 'environment' });
    expect(await page.getByTestId('scan-video').evaluate((v) => getComputedStyle(v).transform)).toBe('none');
    await expect(page.getByTestId('scan-instruction')).toContainText('Peça para a pessoa olhar');
    await expect(sc).toHaveAttribute('data-phase', 'review', { timeout: 260_000 });
    for (const v of VIEWS) expect(await stepState(page, v)).toBe('done');
    await expect(page.getByTestId('scan-limitations')).toHaveCount(0);
    await page.getByTestId('scan-use').click();
    await page.waitForFunction(() => Object.keys((window as any).__faceform.get().captures).length === 5, null, { timeout: 180_000 });
    await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 120_000 });
    // cada vista com um quadro diferente e no ângulo certo (sem duplicatas)
    const yaws = await state<Record<string, number>>(page, `(s) => Object.fromEntries(Object.entries(s.captures).map(([v, c]) => [v, c.analysis.pose.yaw]))`);
    expect(yaws.frontal).toBeGreaterThan(-10);
    expect(yaws.frontal).toBeLessThan(10);
    expect(yaws.obliqueRight).toBeLessThan(-20);
    expect(yaws.obliqueLeft).toBeGreaterThan(20);
    expect(yaws.profileRight).toBeLessThan(yaws.obliqueRight);
    expect(yaws.profileLeft).toBeGreaterThan(yaws.obliqueLeft);
    const ids = await state<string[]>(page, `(s) => Object.values(s.captures).map((c) => c.id)`);
    expect(new Set(ids).size).toBe(5);
    g.assertClean();
  });

  test('interrupção da câmera e retomada: mantém as vistas registradas e recomeça a estabilidade', async ({ page }) => {
    test.setTimeout(240_000);
    await acceptConsent(page);
    await page.getByTestId('scan-mode-self').click();
    const sc = page.getByTestId('face-scanner');
    await expect(page.getByTestId('scan-step-frontal')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
    // o sistema encerra a câmera (outro app, bloqueio de tela…)
    await page.getByTestId('scan-video').evaluate((v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0].dispatchEvent(new Event('ended')));
    await expect(sc).toHaveAttribute('data-phase', 'interrupted');
    await expect(page.getByTestId('scan-interrupted')).toContainText('1 de 5');
    await page.getByTestId('scan-resume').click();
    await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
    expect(await stepState(page, 'frontal')).toBe('done');
    await expect(sc).toHaveAttribute('data-target', 'obliqueRight');
    // página em segundo plano: a câmera é desligada (privacidade/iOS)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(sc).toHaveAttribute('data-phase', 'interrupted');
    const live = await page.evaluate(() => (document.querySelector('[data-testid=scan-video]') as HTMLVideoElement | null)?.srcObject ?? null);
    expect(live).toBeNull();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    });
    await page.getByTestId('scan-resume').click();
    await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
    await expect(page.getByTestId('scan-step-obliqueRight')).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
    // fechar desliga tudo e não registra nada
    await page.getByTestId('scan-close').click();
    await expect(sc).toHaveCount(0);
    expect(await state<number>(page, `(s) => Object.keys(s.captures).length`)).toBe(0);
  });

  test('celular (iPhone SE): scanner cabe na tela, sem rolagem horizontal; escolha de modo visível', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await acceptConsent(page);
    await expect(page.getByTestId('scan-mode-self')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.getByTestId('scan-mode-self').tap();
    await expect(page.getByTestId('face-scanner')).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
    for (const id of ['scan-instruction', 'scan-video', 'scan-hint', 'scan-step-profileLeft']) await expect(page.getByTestId(id)).toBeInViewport();
    const sc = await page.getByTestId('face-scanner').evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(sc.sw - sc.cw).toBeLessThanOrEqual(1);
    await ctx.close();
  });
});

test('scanner: permissão negada orienta e oferece importar fotos', async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ baseURL: 'http://localhost:4173', permissions: [] });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
  });
  await acceptConsent(page);
  await page.getByTestId('scan-mode-self').click();
  await expect(page.getByTestId('scan-error')).toContainText('Permissão de câmera negada');
  await expect(page.getByTestId('scan-retry')).toBeVisible();
  // "Importar fotos" fecha o scanner e abre o seletor de arquivos existente
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('scan-import').click();
  await chooser;
  await expect(page.getByTestId('face-scanner')).toHaveCount(0);
  await browser.close();
});

test('scanner: sem câmera (e câmera traseira ausente) tem mensagem específica', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('none'), { name: 'NotFoundError' }));
  });
  await acceptConsent(page);
  await page.getByTestId('scan-mode-pro').click();
  await expect(page.getByTestId('scan-error')).toContainText('Nenhuma câmera encontrada');
});

test('scanner: aparelho só com câmera frontal no modo profissional avisa e segue com a câmera disponível', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = MediaStreamTrack.prototype.getSettings;
    MediaStreamTrack.prototype.getSettings = function () {
      return { ...orig.call(this), facingMode: 'user' };
    };
  });
  await acceptConsent(page);
  await page.getByTestId('scan-mode-pro').click();
  await expect(page.getByTestId('scan-rear-note')).toContainText('Câmera traseira não encontrada');
  await expect(page.getByTestId('face-scanner')).toHaveAttribute('data-phase', 'running');
});

test('importação de fotos profissionais continua disponível a partir da escolha de modo', async ({ page }) => {
  await acceptConsent(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('scan-import-photos').click();
  const fc = await chooser;
  expect(fc.isMultiple()).toBe(true);
});

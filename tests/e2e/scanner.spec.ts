/**
 * Leitura facial (preparação → scanner em tela cheia → revisão) com a câmera SIMULADA do Chromium (vídeo Y4M
 * de varredura da cabeça, gerado por scripts/generate-fixtures.mjs). A simulação prova o encadeamento (câmera
 * ao vivo → validações → melhor quadro → motor de análise), mas NÃO substitui o teste em aparelhos reais.
 *
 * Ordem da leitura: frontal → oblíqua esquerda (a pessoa gira para a DIREITA dela) → perfil esquerdo →
 * oblíqua direita (gira para a ESQUERDA) → perfil direito.
 *
 * Limite conhecido da simulação: o rosto sintético alcança ≈57° (um lado) e ≈62° (outro) de giro medido; perto
 * de 70° o detector perde o rosto. Com as faixas padrão o perfil esquerdo (60–100°) é inalcançável — a
 * pessoa escolhe pular e a limitação fica registrada; com faixas ajustadas ao vídeo (configuração explícita,
 * só no teste), a leitura completa as cinco vistas sozinha.
 */
import { chromium, expect, test, type Page } from '@playwright/test';
import { acceptConsent, guard, openCaptureTools, state } from './helpers';

const VIEWS = ['frontal', 'obliqueLeft', 'profileLeft', 'obliqueRight', 'profileRight'];

async function setScanConfig(page: Page, cfg: Record<string, unknown>) {
  await page.evaluate((c) => ((window as any).__faceform.scanConfig = c), cfg);
}

async function stepState(page: Page, v: string) {
  return page.getByTestId(`scan-step-${v}`).getAttribute('data-state');
}

async function startScan(page: Page, mode: 'self' | 'pro') {
  await page.getByTestId(`scan-mode-${mode}`).click();
  await expect(page.getByTestId(`scan-mode-${mode}`)).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('scan-start').click();
  const sc = page.getByTestId('face-scanner');
  await expect(sc).toHaveAttribute('data-mode', mode);
  await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
  return sc;
}

/** Pula a vista atual quando a oferta aparece (vistas inalcançáveis no vídeo sintético). */
async function skipWhenOffered(page: Page, view: string) {
  await expect(page.getByTestId('face-scanner')).toHaveAttribute('data-target', view, { timeout: 120_000 });
  await page.getByTestId('scan-skip').click({ timeout: 60_000 });
  await expect(page.getByTestId(`scan-step-${view}`)).toHaveAttribute('data-state', 'skipped');
}

/** Direção da seta + instrução, lidas juntas (só quando a seta está na tela). */
async function arrowAndText(page: Page) {
  const dir = await page.getByTestId('scan-arrow').getAttribute('data-dir', { timeout: 100 }).catch(() => null);
  const txt = await page.getByTestId('scan-instruction').innerText().catch(() => '');
  return { dir, txt };
}

test.describe('leitura facial', () => {
  test('preparação: texto, ilustração, modalidade e um único botão principal; nada de cartões de ângulo', async ({ page }) => {
    await acceptConsent(page);
    const prep = page.getByTestId('scan-prep');
    await expect(prep.getByRole('heading', { level: 1 })).toHaveText('Vamos fazer a leitura do seu rosto.');
    await expect(prep).toContainText('Em um ambiente bem iluminado, mantenha o celular na altura dos olhos e siga as orientações na tela. Nosso sistema fará as capturas automaticamente.');
    await expect(prep.locator('.sp-art svg')).toBeVisible();
    await expect(page.getByTestId('scan-start')).toHaveText(/Começar leitura facial/);
    await expect(page.getByTestId('scan-mode-self')).toHaveAttribute('aria-checked', 'true');
    // ferramentas antigas (cartões por vista, câmera guiada, varredura) ficam recolhidas, não removidas
    await expect(page.getByTestId('capture-more')).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('capture-step')).toBeHidden();
    await openCaptureTools(page);
    for (const id of ['capture-step', 'upload-photos', 'open-camera', 'open-sweep', 'upload-video']) await expect(page.getByTestId(id)).toBeVisible();
  });

  test('modo pessoal: câmera frontal, setas coerentes, indicadores reais, captura automática, revisão e aceitar → análise', async ({ page }) => {
    test.setTimeout(420_000);
    const g = guard(page);
    await acceptConsent(page);
    await setScanConfig(page, { offerSkipAfterMs: 4000 });
    const sc = await startScan(page, 'self');
    // câmera real em tela cheia, prévia espelhada (só a apresentação)
    const vid = page.getByTestId('scan-video');
    await expect.poll(() => vid.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
    expect(await vid.evaluate((v) => getComputedStyle(v).transform)).toContain('-1');
    expect(await page.getByTestId('scan-overlay').evaluate((c) => getComputedStyle(c).transform)).toContain('-1');
    const box = await sc.boundingBox();
    const vp = page.viewportSize()!;
    expect(box).toMatchObject({ x: 0, y: 0, width: vp.width, height: vp.height });
    // sem cartões nem botões de foto manual
    await expect(sc.getByRole('button', { name: /fotografar|capturar/i })).toHaveCount(0);
    await expect(page.getByTestId('scan-step-frontal')).toHaveAttribute('data-state', 'current');
    await expect(sc).toContainText(/A captura acontece automaticamente|Capturando automaticamente/);

    // indicadores ligados ao motor: estados válidos e aprovação real com o rosto bem posicionado
    for (const k of ['position', 'light', 'sharpness']) expect(['waiting', 'adjusting', 'ok']).toContain(await page.getByTestId(`scan-ind-${k}`).getAttribute('data-state'));
    await expect.poll(async () => Promise.all(['position', 'light', 'sharpness'].map((k) => page.getByTestId(`scan-ind-${k}`).getAttribute('data-state'))), { timeout: 60_000, intervals: [100] }).toEqual(['ok', 'ok', 'ok']);

    // a linha central e os contornos são desenhados sobre o rosto (o canvas não fica vazio)
    await expect.poll(() => page.getByTestId('scan-overlay').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 64) if (d[i] > 0) n++;
      return n;
    }), { timeout: 20_000 }).toBeGreaterThan(50);

    // frontal registrada sozinha → oblíqua esquerda: girar para a DIREITA da pessoa; espelhado = direita da tela
    await expect(page.getByTestId('scan-step-frontal')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
    await expect(sc).toHaveAttribute('data-target', /obliqueLeft|profileLeft/);
    await expect.poll(async () => {
      const { dir, txt } = await arrowAndText(page);
      return dir && (await sc.getAttribute('data-target')) === 'obliqueLeft' ? `${dir}|${/para a direita|para a esquerda/.exec(txt)?.[0]}` : 'esperando';
    }, { timeout: 60_000, intervals: [100] }).toMatch(/^(right\|para a direita|left\|para a esquerda)$/);
    await expect(page.getByTestId('scan-step-obliqueLeft')).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
    // perfil esquerdo inalcançável no vídeo sintético: pular é escolha explícita
    await skipWhenOffered(page, 'profileLeft');
    // oblíqua direita: girar para a ESQUERDA da pessoa = esquerda da tela espelhada
    await expect(sc).toHaveAttribute('data-target', 'obliqueRight');
    await expect.poll(async () => {
      const [yaw] = ((await sc.getAttribute('data-pose')) ?? '').split(',').map(Number);
      const { dir, txt } = await arrowAndText(page);
      return dir && yaw > -20 ? `${dir}|${/para a esquerda/.test(txt)}` : 'esperando';
    }, { timeout: 90_000, intervals: [100] }).toBe('left|true');
    await expect(page.getByTestId('scan-step-obliqueRight')).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
    // perfil direito: registrado sozinho se o vídeo alcançar a faixa; senão, pular
    await expect.poll(async () => {
      if ((await sc.getAttribute('data-phase')) === 'review') return 'review';
      const skip = page.getByTestId('scan-skip');
      if (await skip.isVisible().catch(() => false)) await skip.click({ timeout: 1000 }).catch(() => {});
      return await sc.getAttribute('data-phase');
    }, { timeout: 120_000, intervals: [500] }).toBe('review');

    // revisão: fotos reais, qualidade por vista; câmera desligada
    expect(await page.evaluate(() => document.querySelector('[data-testid=scan-video]'))).toBeNull();
    const rv = page.getByTestId('scan-review');
    await expect(rv).toContainText('Leitura concluída');
    for (const v of ['frontal', 'obliqueLeft', 'obliqueRight']) {
      await expect(page.getByTestId(`scan-review-${v}`)).toHaveAttribute('data-state', 'done');
      expect(await page.getByTestId(`scan-review-${v}`).locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100);
      await expect(page.getByTestId(`scan-quality-${v}`)).toHaveText(/Qualidade boa|Com alertas/);
    }
    await expect(page.getByTestId('scan-review-profileLeft')).toHaveAttribute('data-state', 'missing');
    await expect(page.getByTestId('scan-limitations')).toContainText('Perfil esquerdo');
    await expect(page.getByTestId('scan-redo')).toHaveText(/Refazer leitura/);
    await expect(page.getByTestId('scan-accept')).toHaveText(/Aceitar e continuar/);

    // aceitar: entrega ao MESMO pipeline e segue para a análise existente
    await page.getByTestId('scan-accept').click();
    await expect(page).toHaveURL(/#\/(analisando|analise)$/, { timeout: 180_000 });
    await expect(page).toHaveURL(/#\/analise$/, { timeout: 120_000 });
    const caps = await state<Record<string, { source: string; measurable: boolean; lmOk: boolean }>>(page, `(s) => Object.fromEntries(Object.entries(s.captures).map(([v, c]) => [v, { source: c.source, measurable: c.analysis.quality.measurable, lmOk: !!c.detection && c.detection.landmarks.length === 478 * 3 }]))`);
    expect(Object.keys(caps)).toEqual(expect.arrayContaining(['frontal', 'obliqueLeft', 'obliqueRight']));
    expect(caps.profileLeft).toBeUndefined();
    for (const c of Object.values(caps)) expect(c).toEqual({ source: 'camera', measurable: true, lmOk: true });
    // a imagem guardada NÃO é espelhada (lado direito da pessoa à esquerda da imagem)
    expect(await state<boolean>(page, `(s) => { const l = s.captures.frontal.detection.landmarks; return l[33*3] < l[263*3]; }`)).toBe(true);
    // nada gravado sem o consentimento de armazenamento; nenhuma requisição externa
    const dbs = await page.evaluate(async () => ((await indexedDB.databases?.()) ?? []).map((d) => d.name));
    expect(dbs).not.toContain('faceform-secure');
    g.assertClean();
  });

  test('encerrar antes e refazer leitura: revisão só com o que foi aprovado; refazer recomeça do zero', async ({ page }) => {
    test.setTimeout(240_000);
    await acceptConsent(page);
    const sc = await startScan(page, 'self');
    await expect(page.getByTestId('scan-step-frontal')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
    await page.getByTestId('scan-help').click();
    await expect(page.getByTestId('scan-help-sheet')).toBeVisible();
    await page.getByTestId('scan-finish-early').click();
    await expect(sc).toHaveAttribute('data-phase', 'review');
    await expect(page.getByTestId('scan-review-frontal')).toHaveAttribute('data-state', 'done');
    // vistas não aprovadas não são "completadas" com imagens ruins
    expect(await page.locator('[data-testid^=scan-review-][data-state=missing]').count()).toBeGreaterThanOrEqual(3);
    await page.getByTestId('scan-redo').click();
    await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
    await expect(page.getByTestId('scan-step-obliqueLeft')).not.toHaveAttribute('data-state', 'done');
    expect(await state<number>(page, `(s) => Object.keys(s.captures).length`)).toBe(0);
    await page.getByTestId('scan-close').click();
    await expect(sc).toHaveCount(0);
  });

  test('modo profissional: câmera traseira, prévia sem espelho, seta no sentido da tela, cinco vistas automáticas sem duplicatas', async ({ page }) => {
    test.setTimeout(360_000);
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
    // faixas de perfil ajustadas ao que o rosto sintético alcança; separação mínima entre vistas reduzida na
    // mesma proporção. Os valores padrão (perfil 60–100°, separação 15°) estão nos testes unitários.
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
    const sc = await startScan(page, 'pro');
    const calls = await page.evaluate(() => (window as any).__gumCalls);
    expect(calls.at(-1).video.facingMode).toEqual({ ideal: 'environment' });
    expect(await page.getByTestId('scan-video').evaluate((v) => getComputedStyle(v).transform)).toBe('none');
    await expect(page.getByTestId('scan-step-frontal')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
    // girar para a direita do PACIENTE: sem espelho, aparece à esquerda da tela do operador (e vice-versa)
    await expect.poll(async () => {
      const { dir, txt } = await arrowAndText(page);
      if (!dir) return 'esperando';
      const side = /direita do paciente/i.test(txt) ? 'right' : /esquerda do paciente/i.test(txt) ? 'left' : null;
      return side ? (side === 'right' ? dir === 'left' : dir === 'right') : 'esperando';
    }, { timeout: 60_000, intervals: [100] }).toBe(true);
    await expect(sc).toHaveAttribute('data-phase', 'review', { timeout: 300_000 });
    for (const v of VIEWS) await expect(page.getByTestId(`scan-review-${v}`)).toHaveAttribute('data-state', 'done');
    await expect(page.getByTestId('scan-limitations')).toHaveCount(0);
    await page.getByTestId('scan-accept').click();
    await page.waitForFunction(() => Object.keys((window as any).__faceform.get().captures).length === 5, null, { timeout: 180_000 });
    await expect(page).toHaveURL(/#\/(analisando|analise)$/, { timeout: 120_000 });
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

  test('perda da câmera e retomada: mantém as vistas registradas; voltar libera a câmera', async ({ page }) => {
    test.setTimeout(240_000);
    await acceptConsent(page);
    const sc = await startScan(page, 'self');
    await expect(page.getByTestId('scan-step-frontal')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
    // o sistema encerra a câmera (outro app, bloqueio de tela…)
    await page.getByTestId('scan-video').evaluate((v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0].dispatchEvent(new Event('ended')));
    await expect(sc).toHaveAttribute('data-phase', 'interrupted');
    await expect(page.getByTestId('scan-interrupted')).toContainText('1 de 5');
    await page.getByTestId('scan-resume').click();
    await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
    expect(await stepState(page, 'frontal')).toBe('done');
    await expect(sc).toHaveAttribute('data-target', 'obliqueLeft');
    // página em segundo plano: a câmera é desligada (privacidade/iOS)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(sc).toHaveAttribute('data-phase', 'interrupted');
    expect(await page.evaluate(() => document.querySelector('[data-testid=scan-video]'))).toBeNull();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    });
    await page.getByTestId('scan-resume').click();
    await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
    await expect(page.getByTestId('scan-step-obliqueLeft')).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
    // voltar desliga a câmera, não registra nada e devolve a rolagem da página
    const track = await page.getByTestId('scan-video').evaluateHandle((v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0]);
    await page.getByTestId('scan-close').click();
    await expect(sc).toHaveCount(0);
    expect(await track.evaluate((t: MediaStreamTrack) => t.readyState)).toBe('ended');
    expect(await state<number>(page, `(s) => Object.keys(s.captures).length`)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.style.overflow)).not.toBe('hidden');
  });

  for (const [name, vp] of [['iPhone SE', { width: 375, height: 667 }], ['iPhone 14', { width: 390, height: 844 }], ['Android compacto', { width: 360, height: 640 }]] as const) {
    test(`celular (${name}): preparação e scanner cabem na tela, sem rolagem`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      await acceptConsent(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      await page.getByTestId('scan-start').scrollIntoViewIfNeeded();
      await page.getByTestId('scan-start').tap();
      const sc = page.getByTestId('face-scanner');
      await expect(sc).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
      await expect(page.getByTestId('scan-ind-light')).not.toHaveAttribute('data-state', 'waiting', { timeout: 30_000 });
      for (const id of ['scan-close', 'scan-help', 'scan-instruction', 'scan-gates', 'scan-hint']) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
      // prévia: cobre a largura da tela e mostra pelo menos 60% da imagem em cada eixo (o excedente é cortado)
      const v = (await page.getByTestId('scan-video').boundingBox())!;
      expect(v.x).toBeLessThanOrEqual(0.5);
      expect(v.x + v.width).toBeGreaterThanOrEqual(vp.width - 0.5);
      expect(Math.min(vp.width, v.width) / v.width).toBeGreaterThanOrEqual(0.59);
      expect(Math.min(vp.height, v.height) / v.height).toBeGreaterThanOrEqual(0.59);
      const m = await sc.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth, h: el.getBoundingClientRect().height }));
      expect(m.sh - m.ch).toBeLessThanOrEqual(1);
      expect(m.sw - m.cw).toBeLessThanOrEqual(1);
      expect(Math.abs(m.h - vp.height)).toBeLessThanOrEqual(1);
      // instrução e indicadores não se sobrepõem
      const a = (await page.getByTestId('scan-instruction').boundingBox())!;
      const b = (await page.getByTestId('scan-gates').boundingBox())!;
      expect(a.y + a.height).toBeLessThanOrEqual(b.y + 1);
      await ctx.close();
    });
  }
});

test('scanner: permissão negada orienta e oferece importar fotos', async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ baseURL: 'http://localhost:4173', permissions: [] });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
  });
  await acceptConsent(page);
  await page.getByTestId('scan-start').click();
  await expect(page.getByTestId('scan-error')).toContainText('Permissão de câmera negada');
  await expect(page.getByTestId('scan-retry')).toBeVisible();
  // "Importar fotos" fecha o scanner e abre o seletor de arquivos existente
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('scan-import').click();
  await chooser;
  await expect(page.getByTestId('face-scanner')).toHaveCount(0);
  await browser.close();
});

test('scanner: sem câmera tem mensagem específica', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('none'), { name: 'NotFoundError' }));
  });
  await acceptConsent(page);
  await page.getByTestId('scan-mode-pro').click();
  await page.getByTestId('scan-start').click();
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
  await page.getByTestId('scan-start').click();
  await expect(page.getByTestId('scan-rear-note')).toContainText('Câmera traseira não encontrada');
  await expect(page.getByTestId('face-scanner')).toHaveAttribute('data-phase', 'running');
});

test('ajuda do scanner e importação de fotos profissionais continuam disponíveis', async ({ page }) => {
  await acceptConsent(page);
  await page.getByTestId('scan-start').click();
  await expect(page.getByTestId('face-scanner')).toHaveAttribute('data-phase', 'running', { timeout: 30_000 });
  await page.getByTestId('scan-help').click();
  await expect(page.getByTestId('scan-help-sheet')).toContainText('Como funciona a leitura');
  await page.getByTestId('scan-help-close').click();
  await expect(page.getByTestId('scan-help-sheet')).toHaveCount(0);
  await page.getByTestId('scan-close').click();
  await openCaptureTools(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('upload-photos').click();
  const fc = await chooser;
  expect(fc.isMultiple()).toBe(true);
});

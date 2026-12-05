/**
 * Leitura facial contínua — máquina de estados (sem câmera): sequências de quadros com landmarks e
 * relatórios de qualidade REAIS do motor (fixture business-person), variando pose, movimento, nitidez e luz.
 */
import { describe, expect, it } from 'vitest';
import { assessQuality, type QualityReport } from '../../src/core/capture/quality';
import { DEFAULT_SCAN_CONFIG, frameMotion, SCAN_ORDER, ScanSession, VIEW_TOLERANCE, type ScanObservation } from '../../src/core/capture/scanSession';
import type { HeadPose, ViewId } from '../../src/core/types';
import { VIEW_YAW_WINDOWS } from '../../src/core/capture/pose';
import { blurImage, loadFixture, scaleBrightness, transformLandmarks } from './helpers';

const { detection, image } = loadFixture('business-person');
const lm0 = detection.landmarks;
const pose = (yaw: number, pitch = 0, roll = 0): HeadPose => ({ yaw, pitch, roll, source: 'geometric' });
// as fotos de referência sorriem; o relatório "neutro" é o MESMO relatório real sem os sinais de expressão
const neutral = { ...detection, blendshapes: {} };
const qOf = (img = image, p = pose(0)): QualityReport => assessQuality({ detection: neutral, pose: p, image: img });
const Q_OK = qOf();
const Q_SMILE = assessQuality({ detection, pose: pose(0), image });
const Q_BLUR = qOf(blurImage(image, 6));
const Q_DARK = qOf(scaleBrightness(image, 0.18));

let fid = 0;
/** Observação de um quadro; `quality` calculado a cada `qEvery` quadros, como na interface. */
function obs(t: number, yaw: number, opts: { lm?: Float64Array; q?: QualityReport | null; faces?: number; pitch?: number; roll?: number } = {}): ScanObservation {
  return {
    frameId: ++fid,
    t,
    faceCount: opts.faces ?? 1,
    landmarks: opts.lm ?? lm0,
    pose: pose(yaw, opts.pitch ?? 0, opts.roll ?? 0),
    imageWidth: image.width,
    imageHeight: image.height,
    quality: opts.q === undefined ? Q_OK : opts.q,
  };
}

/** Segura a pose por `ms`, um quadro a cada 80 ms. Devolve todas as respostas. */
function hold(s: ScanSession, t0: number, ms: number, yaw: number, o: Parameters<typeof obs>[2] = {}) {
  const out = [];
  for (let t = t0; t <= t0 + ms; t += 80) out.push(s.push(obs(t, yaw, o)));
  return out;
}

const targetYaw = (v: ViewId) => VIEW_YAW_WINDOWS[v].target;

describe('leitura contínua: sequência e captura automática', () => {
  it('ordem padrão e captura automática das cinco vistas, sem nenhum toque, cada uma com o melhor quadro', () => {
    const s = new ScanSession();
    expect(SCAN_ORDER).toEqual(['frontal', 'obliqueLeft', 'profileLeft', 'obliqueRight', 'profileRight']);
    let t = 0;
    for (const v of SCAN_ORDER) {
      expect(s.target).toBe(v);
      const fbs = hold(s, t, 1200, targetYaw(v));
      const cap = fbs.find((f) => f.captured);
      expect(cap?.captured?.view).toBe(v);
      t += 1400;
    }
    expect(s.done).toBe(true);
    expect(Object.keys(s.result.captured).sort()).toEqual([...SCAN_ORDER].sort());
    expect(s.result.limitations).toEqual([]);
    // cada vista guardou um quadro diferente
    const ids = Object.values(s.result.captured).map((c) => c!.frameId);
    expect(new Set(ids).size).toBe(5);
  });

  it('só registra depois de sustentar a posição (sem captura num quadro isolado)', () => {
    const s = new ScanSession();
    const fb = s.push(obs(0, 0));
    expect(fb.captured).toBeNull();
    expect(fb.hint).toBe('hold');
    const fb2 = s.push(obs(DEFAULT_SCAN_CONFIG.holdMs - 100, 0));
    expect(fb2.captured).toBeNull();
    expect(fb2.hold).toBeGreaterThan(0);
    expect(fb2.hold).toBeLessThan(1);
    expect(s.push(obs(DEFAULT_SCAN_CONFIG.holdMs + 20, 0)).captured?.view).toBe('frontal');
  });

  it('escolhe o melhor candidato (mais perto do ângulo-alvo), não o primeiro', () => {
    const s = new ScanSession({ holdMs: 800, minCandidates: 3 });
    s.push(obs(0, 3));
    s.push(obs(300, 0.5));
    s.push(obs(600, 2.5));
    const fb = s.push(obs(900, 2));
    expect(fb.captured).not.toBeNull();
    expect(s.result.captured.frontal!.yaw).toBe(0.5);
  });

  it('não avança enquanto a vista atual não for aprovada; orienta o sentido do giro', () => {
    const s = new ScanSession();
    hold(s, 0, 1000, 0);
    expect(s.target).toBe('obliqueLeft'); // yaw alvo +45 → girar para a DIREITA da pessoa
    const fb = s.push(obs(1100, 10));
    expect(fb.hint).toBe('turn');
    expect(fb.turn).toBe(1);
    // ângulos de outras vistas (ex.: oblíqua direita) não são aproveitados fora de ordem
    hold(s, 1200, 1500, -45);
    expect(s.target).toBe('obliqueLeft');
    expect(s.result.captured.obliqueRight).toBeUndefined();
    expect(s.push(obs(2900, -20)).turn).toBe(1);
    // passou do ponto: "volte um pouco"
    const back = s.push(obs(3000, 75));
    expect(back.hint).toBe('turnBack');
    expect(back.turn).toBe(-1);
  });
});

describe('leitura contínua: validações de qualidade', () => {
  it('imagem borrada nunca é capturada (orienta a firmar o aparelho)', () => {
    const s = new ScanSession();
    const fbs = hold(s, 0, 3000, 0, { q: Q_BLUR });
    expect(Q_BLUR.checks.find((c) => c.id === 'sharpness')!.status).toBe('fail');
    expect(fbs.some((f) => f.captured)).toBe(false);
    expect(fbs.at(-1)!.hint).toBe('blur');
    expect(fbs.at(-1)!.gates.quality).toBe('bad');
  });

  it('iluminação inadequada não é capturada (orienta a procurar luz)', () => {
    const s = new ScanSession();
    const fbs = hold(s, 0, 3000, 0, { q: Q_DARK });
    expect(fbs.some((f) => f.captured)).toBe(false);
    expect(fbs.at(-1)!.hint).toBe('dark');
  });

  it('movimento rápido: giro acima do limite zera a contagem; nada é capturado durante o giro', () => {
    const s = new ScanSession();
    const out = [];
    // oscila dentro da faixa frontal a ~75°/s
    for (let t = 0, k = 0; t < 2500; t += 80, k++) out.push(s.push(obs(t, k % 2 ? 6 : 0)));
    expect(out.some((f) => f.captured)).toBe(false);
    expect(out.some((f) => f.hint === 'tooFast')).toBe(true);
  });

  it('deslocamento rápido do rosto (aparelho tremendo) é recusado', () => {
    const s = new ScanSession();
    const out = [];
    for (let t = 0, k = 0; t < 2500; t += 80, k++) out.push(s.push(obs(t, 0, { lm: transformLandmarks(lm0, 0, 1, k % 2 ? 40 : 0, 0) })));
    expect(out.some((f) => f.captured)).toBe(false);
    expect(out.some((f) => f.hint === 'tooFast')).toBe(true);
  });

  it('pontos "saltando" (oclusão parcial / perda de rastreio) são recusados como instáveis', () => {
    const noisy = (seed: number) => {
      const l = Float64Array.from(lm0);
      for (let i = 0; i < 468; i++) {
        l[i * 3] += Math.sin(i * 12.9898 + seed) * 16;
        l[i * 3 + 1] += Math.cos(i * 78.233 + seed) * 16;
      }
      return l;
    };
    expect(frameMotion(lm0, noisy(1), 80).jitter).toBeGreaterThan(DEFAULT_SCAN_CONFIG.maxJitter);
    expect(frameMotion(lm0, transformLandmarks(lm0, 0.5, 1.02, 3, 2), 80).jitter).toBeLessThan(0.01);
    const s = new ScanSession();
    const out = [];
    for (let t = 0, k = 0; t < 2500; t += 80, k++) out.push(s.push(obs(t, 0, { lm: noisy(k) })));
    expect(out.some((f) => f.captured)).toBe(false);
    expect(out.some((f) => f.hint === 'unstable')).toBe(true);
  });

  it('expressão não neutra (sorriso forte) não é capturada', () => {
    expect(Q_SMILE.expressionFlags.some((f) => f.id === 'smile' && f.status === 'fail')).toBe(true);
    const s = new ScanSession();
    const fbs = hold(s, 0, 3000, 0, { q: Q_SMILE });
    expect(fbs.some((f) => f.captured)).toBe(false);
    expect(fbs.at(-1)!.hint).toBe('expression');
  });

  it('cabeça inclinada, rosto ausente e mais de um rosto geram orientações específicas', () => {
    // pitch > 0 = queixo para cima → abaixar; pitch < 0 → levantar
    const down = new ScanSession().push(obs(0, 0, { pitch: 25 }));
    expect([down.hint, down.vturn]).toEqual(['lookDown', -1]);
    const up = new ScanSession().push(obs(0, 0, { pitch: -25 }));
    expect([up.hint, up.vturn]).toEqual(['lookUp', 1]);
    expect(new ScanSession().push(obs(0, 0, { roll: 20 })).hint).toBe('straighten');
    expect(new ScanSession().push({ ...obs(0, 0), landmarks: null, pose: null, faceCount: 0 }).hint).toBe('noFace');
    expect(new ScanSession().push(obs(0, 0, { faces: 2 })).hint).toBe('multipleFaces');
    const small = transformLandmarks(lm0, 0, 0.15, image.width * 0.4, image.height * 0.4);
    expect(new ScanSession().push(obs(0, 0, { lm: small })).hint).toBe('tooFar');
  });

  it('falha momentânea (um quadro) dentro da tolerância não zera a contagem', () => {
    const s = new ScanSession();
    s.push(obs(0, 0));
    s.push(obs(200, 0));
    s.push({ ...obs(280, 0), landmarks: null, pose: null, faceCount: 0 });
    s.push(obs(360, 0));
    s.push(obs(520, 0));
    expect(s.push(obs(720, 0)).captured?.view).toBe('frontal');
  });
});

describe('leitura contínua: duplicatas, limitações, interrupção', () => {
  it('não usa o mesmo quadro nem o mesmo ângulo para duas vistas', () => {
    const s = new ScanSession({
      order: ['obliqueRight', 'profileRight'],
      yawWindows: { ...VIEW_YAW_WINDOWS, profileRight: { min: -70, max: -40, target: -60 } }, // faixas sobrepostas (configuração)
    });
    hold(s, 0, 1000, -45);
    expect(s.result.captured.obliqueRight).toBeDefined();
    // −45° serviria para as duas faixas: recusado como duplicata
    const fbs = hold(s, 1100, 2000, -45);
    expect(fbs.some((f) => f.captured)).toBe(false);
    expect(fbs.some((f) => f.candidate)).toBe(false);
    hold(s, 3200, 1000, -65);
    expect(s.result.captured.profileRight!.yaw).toBe(-65);
  });

  it('frontal é obrigatória; nas demais, "seguir sem esta vista" só aparece após um tempo e registra a limitação', () => {
    const s = new ScanSession({ offerSkipAfterMs: 5000 });
    expect(s.skip()).toBeNull(); // frontal não pode ser pulada
    expect(s.finishEarly()).toBe(false);
    hold(s, 0, 1000, 0);
    expect(s.target).toBe('obliqueLeft');
    expect(s.push(obs(1100, 10)).canSkip).toBe(false);
    const fbs = hold(s, 1200, 5200, 10, { q: Q_BLUR });
    expect(fbs.at(-1)!.canSkip).toBe(true);
    const lim = s.skip();
    expect(lim).toEqual({ view: 'obliqueLeft', reason: 'ângulo da vista não alcançado' });
    expect(s.target).toBe('profileLeft');
    expect(s.finishEarly()).toBe(true);
    expect(s.done).toBe(true);
    expect(s.result.limitations.map((l) => l.view)).toEqual(['obliqueLeft', 'profileLeft', 'obliqueRight', 'profileRight']);
    expect(Object.keys(s.result.captured)).toEqual(['frontal']);
  });

  it('interrupção da câmera: descarta estabilidade e candidatos, mantém as vistas já registradas', () => {
    const s = new ScanSession();
    hold(s, 0, 1000, 0);
    s.push(obs(1100, 45));
    s.push(obs(1300, 45));
    expect(s.liveCandidateIds.length).toBeGreaterThan(0);
    s.interrupt();
    expect(s.liveCandidateIds).toEqual([]);
    expect(s.result.captured.frontal).toBeDefined();
    expect(s.target).toBe('obliqueLeft');
    // depois de retomar, precisa sustentar de novo
    expect(s.push(obs(5000, 45)).captured).toBeNull();
    const fbs = hold(s, 5080, 1000, 45);
    expect(fbs.some((f) => f.captured?.view === 'obliqueLeft')).toBe(true);
  });

  it('quadros sem relatório de qualidade contam para a estabilidade, mas não viram candidatos', () => {
    const s = new ScanSession();
    const fbs = hold(s, 0, 3000, 0, { q: null });
    expect(fbs.some((f) => f.candidate || f.captured)).toBe(false);
    expect(fbs.at(-1)!.hold).toBe(0);
  });
});

describe('leitura contínua: centralização e indicadores Posição / Luz / Nitidez', () => {
  it('rosto fora do centro da área visível: orienta a centralizar e não captura', () => {
    const s = new ScanSession();
    // a área visível na tela é a metade esquerda da imagem; o rosto está à direita dela
    const visible = { x: 0, y: 0, w: image.width * 0.62, h: image.height };
    const out = [];
    for (let t = 0; t < 2000; t += 80) out.push(s.push({ ...obs(t, 0), visible }));
    expect(out.some((f) => f.captured)).toBe(false);
    expect(out.at(-1)!.hint).toBe('center');
    expect(out.at(-1)!.indicators.position).toBe('adjusting');
    // com a área inteira visível, o mesmo rosto está centralizado e é capturado
    const s2 = new ScanSession();
    expect(hold(s2, 0, 1200, 0).some((f) => f.captured)).toBe(true);
  });

  it('indicadores independentes e ligados às métricas reais do motor', () => {
    // sem rosto: tudo aguardando
    const none = new ScanSession().push({ ...obs(0, 0), landmarks: null, pose: null, faceCount: 0 });
    expect(none.indicators).toEqual({ position: 'waiting', light: 'waiting', sharpness: 'waiting' });
    // rosto bem posicionado, imagem borrada: posição ok, luz ok, nitidez ajustando
    const blur = new ScanSession().push(obs(0, 0, { q: Q_BLUR }));
    expect(blur.indicators).toEqual({ position: 'ok', light: 'ok', sharpness: 'adjusting' });
    // escuro: luz ajustando (a nitidez segue a medida real, independente)
    const dark = new ScanSession().push(obs(0, 0, { q: Q_DARK }));
    expect(dark.indicators.light).toBe('adjusting');
    expect(dark.indicators.position).toBe('ok');
    // fora do ângulo pedido: posição ajustando, luz e nitidez continuam valendo
    const turn = new ScanSession().push(obs(0, 30));
    expect(turn.indicators).toEqual({ position: 'adjusting', light: 'ok', sharpness: 'ok' });
    // tudo certo
    expect(new ScanSession().push(obs(0, 0)).indicators).toEqual({ position: 'ok', light: 'ok', sharpness: 'ok' });
  });

  it('luz e nitidez voltam a "aguardando" quando a última medida fica antiga', () => {
    const s = new ScanSession();
    s.push(obs(0, 0));
    expect(s.push(obs(1000, 0, { q: null })).indicators.light).toBe('ok');
    expect(s.push(obs(1000 + DEFAULT_SCAN_CONFIG.indicatorStaleMs + 200, 0, { q: null })).indicators.light).toBe('waiting');
  });
});

describe('leitura contínua: tolerância por vista', () => {
  /** área visível deslocada para que o centro do rosto fique a `off` (fração da largura) do centro dela */
  const shifted = (off: number) => {
    let cx = 0;
    for (let i = 0; i < 468; i++) cx += lm0[i * 3];
    cx /= 468;
    const w = image.width;
    return { x: cx - w / 2 - off * w, y: 0, w, h: image.height };
  };

  it('frontal usa os valores gerais; oblíquas e perfis têm +10% de centralização e deslocamento', () => {
    const s = new ScanSession();
    expect(s.configFor('frontal').maxCenterOffset).toBe(DEFAULT_SCAN_CONFIG.maxCenterOffset);
    expect(s.configFor('frontal').maxTranslation).toBe(DEFAULT_SCAN_CONFIG.maxTranslation);
    for (const v of ['obliqueLeft', 'obliqueRight', 'profileLeft', 'profileRight'] as const) {
      const c = s.configFor(v);
      expect(c.maxCenterOffset).toBeCloseTo(DEFAULT_SCAN_CONFIG.maxCenterOffset * 1.1, 6);
      expect(c.maxTranslation).toBeCloseTo(DEFAULT_SCAN_CONFIG.maxTranslation * 1.1, 6);
      // o restante não muda
      for (const k of ['maxPitch', 'maxRoll', 'maxYawSpeed', 'maxJitter', 'holdMs', 'minCandidates'] as const) expect(c[k]).toBe(DEFAULT_SCAN_CONFIG[k]);
    }
    expect(DEFAULT_SCAN_CONFIG.viewTolerance).toBe(VIEW_TOLERANCE);
  });

  it('mesmo rosto 21% fora do centro: frontal pede para centralizar; oblíqua aceita e captura', () => {
    const s = new ScanSession();
    const visible = shifted(0.21);
    const front: ReturnType<ScanSession['push']>[] = [];
    for (let t = 0; t < 1600; t += 80) front.push(s.push({ ...obs(t, 0), visible }));
    expect(front.some((f) => f.captured)).toBe(false);
    expect(front.at(-1)!.hint).toBe('center');
    // frontal registrada com o rosto centralizado
    let t = 2000;
    for (; t < 3400 && s.target === 'frontal'; t += 80) s.push(obs(t, 0));
    expect(s.target).toBe('obliqueLeft');
    const obl: ReturnType<ScanSession['push']>[] = [];
    for (const end = t + 1600; t < end; t += 80) obl.push(s.push({ ...obs(t, targetYaw('obliqueLeft')), visible }));
    expect(obl.some((f) => f.captured?.view === 'obliqueLeft')).toBe(true);
  });

  it('cada vista pode ser ajustada separadamente pela configuração', () => {
    const s = new ScanSession({ viewTolerance: { profileLeft: { holdMs: 1500 } } });
    expect(s.configFor('profileLeft').holdMs).toBe(1500);
    expect(s.configFor('obliqueLeft').holdMs).toBe(DEFAULT_SCAN_CONFIG.holdMs);
    expect(s.configFor('frontal')).toEqual(s.cfg);
  });
});

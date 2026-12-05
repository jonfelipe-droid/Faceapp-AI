/**
 * Leitura facial contínua (scanner): máquina de estados PURA, sem DOM nem câmera.
 *
 * Recebe, quadro a quadro, o que o detector já produz (rosto, landmarks, pose, e — a cada poucos quadros —
 * o relatório de qualidade completo do motor) e decide:
 *  - qual vista está sendo pedida e que orientação mostrar;
 *  - se o quadro é um CANDIDATO para essa vista (todas as validações aprovadas);
 *  - quando a vista está garantida (posição sustentada + candidatos suficientes) → escolhe o MELHOR candidato;
 *  - quando avançar (somente depois da vista atual aprovada, ou por escolha explícita de seguir sem ela,
 *    registrando a limitação).
 *
 * As validações reaproveitam o motor existente: pose (estimatePose/VIEW_YAW_WINDOWS) e as verificações de
 * qualidade (assessQuality: rostos, resolução, enquadramento, luz, nitidez, expressão). A leitura acrescenta o
 * que só existe em vídeo: estabilidade (velocidade de giro e deslocamento dos pontos) e coerência do
 * rastreamento (tremor não rígido dos pontos — sinal típico de oclusão parcial ou perda de rastreio).
 */
import { LM } from '../landmarks/anatomy';
import type { HeadPose, LandmarkArray, ViewId } from '../types';
import { geometricYaw, poseScoreForView, VIEW_YAW_WINDOWS } from './pose';
import type { QualityReport } from './quality';

/**
 * Ordem padrão da leitura — um movimento contínuo e natural: de frente, gira para a DIREITA da pessoa
 * (oblíqua → perfil, que mostram o lado ESQUERDO do rosto), volta e gira para a ESQUERDA (oblíqua → perfil,
 * lado DIREITO do rosto). Os IDs seguem a convenção anatômica do app (a vista leva o nome do lado mostrado).
 */
export const SCAN_ORDER: ViewId[] = ['frontal', 'obliqueLeft', 'profileLeft', 'obliqueRight', 'profileRight'];

export interface ScanConfig {
  order: ViewId[];
  /** faixas de giro por vista (graus); padrão = as mesmas do restante do app */
  yawWindows: Record<ViewId, { min: number; max: number; target: number }>;
  /** inclinação (queixo) e rotação (cabeça de lado) máximas aceitas, em graus */
  maxPitch: number;
  maxRoll: number;
  /** velocidade máxima de giro (°/s) e de deslocamento do rosto (distâncias interpupilares por segundo) */
  maxYawSpeed: number;
  maxTranslation: number;
  /** tremor não rígido máximo dos pontos entre quadros (fração da distância interpupilar) */
  maxJitter: number;
  /** tempo mínimo sustentando a posição correta antes de registrar (ms) */
  holdMs: number;
  /** candidatos com qualidade completa necessários para escolher o melhor */
  minCandidates: number;
  /** tolerância para pequenas falhas momentâneas sem zerar a contagem (ms) */
  graceMs: number;
  /** depois deste tempo numa vista não obrigatória, oferece "seguir sem esta vista" (ms) */
  offerSkipAfterMs: number;
  /** separação mínima de giro entre vistas registradas (evita duas vistas do mesmo ângulo) */
  minYawSeparation: number;
  /** vistas sem as quais a leitura não pode ser concluída */
  required: ViewId[];
  /** deslocamento máximo do centro do rosto em relação ao centro da área visível (fração da área) */
  maxCenterOffset: number;
  /** altura do centro-alvo do rosto na área visível (0 = topo, 1 = base); o enquadramento da tela usa o mesmo */
  centerY: number;
  /** tempo após o qual uma medida de luz/nitidez deixa de valer para os indicadores (ms) */
  indicatorStaleMs: number;
  /**
   * Ajustes de tolerância POR VISTA, aplicados por cima dos valores gerais acima (só os campos informados mudam).
   * Ver VIEW_TOLERANCE.
   */
  viewTolerance: Partial<Record<ViewId, Partial<ViewTolerance>>>;
}

/** Tolerâncias que podem ser ajustadas separadamente em cada vista. */
export type ViewTolerance = Pick<ScanConfig, 'maxCenterOffset' | 'maxTranslation' | 'maxPitch' | 'maxRoll' | 'maxYawSpeed' | 'maxJitter' | 'holdMs' | 'minCandidates'>;

/**
 * ===== TOLERÂNCIAS POR VISTA — ponto único de ajuste =====
 * Cada vista usa os valores gerais de DEFAULT_SCAN_CONFIG, trocando só o que estiver listado aqui.
 * Para ajustar uma vista, edite (ou acrescente) o campo dela; vista ausente = valores gerais.
 *
 *   maxCenterOffset  centralização: quanto o rosto pode fugir do centro da área visível (fração da tela)
 *   maxTranslation   deslocamento: quanto o rosto pode se mover (distâncias interpupilares por segundo)
 *   maxPitch/maxRoll inclinação do queixo / cabeça de lado (graus)
 *   maxYawSpeed      velocidade máxima de giro (°/s)
 *   maxJitter        tremor dos pontos entre quadros
 *   holdMs           tempo sustentando a posição antes da foto (ms)
 *   minCandidates    quadros bons necessários para escolher o melhor
 *
 * Luz, nitidez e expressão NÃO estão aqui: são verificações do motor de análise (assessQuality).
 *
 * Histórico:
 *  - C3 (teste em aparelho real): frontal inalterada; oblíquas e perfis +10% de tolerância de posicionamento
 *    (centralização 0,20 → 0,22; deslocamento 0,90 → 0,99).
 */
export const VIEW_TOLERANCE: Partial<Record<ViewId, Partial<ViewTolerance>>> = {
  frontal: {},
  obliqueLeft: { maxCenterOffset: 0.22, maxTranslation: 0.99 },
  obliqueRight: { maxCenterOffset: 0.22, maxTranslation: 0.99 },
  profileLeft: { maxCenterOffset: 0.22, maxTranslation: 0.99 },
  profileRight: { maxCenterOffset: 0.22, maxTranslation: 0.99 },
};

export const DEFAULT_SCAN_CONFIG: ScanConfig = {
  order: SCAN_ORDER,
  yawWindows: VIEW_YAW_WINDOWS,
  maxPitch: 20,
  maxRoll: 12,
  maxYawSpeed: 28,
  maxTranslation: 0.9,
  maxJitter: 0.08,
  holdMs: 700,
  minCandidates: 2,
  graceMs: 250,
  offerSkipAfterMs: 12_000,
  minYawSeparation: 15,
  required: ['frontal'],
  maxCenterOffset: 0.2,
  centerY: 0.42,
  indicatorStaleMs: 1500,
  viewTolerance: VIEW_TOLERANCE,
};

/** Observação de um quadro. `quality` só vem nos quadros em que o relatório completo foi calculado. */
export interface ScanObservation {
  frameId: number;
  t: number;
  faceCount: number;
  landmarks: LandmarkArray | null;
  pose: HeadPose | null;
  imageWidth: number;
  imageHeight: number;
  quality: QualityReport | null;
  /**
   * Área da imagem efetivamente visível na tela (a prévia corta o vídeo para preencher a tela). Centralização e
   * enquadramento são avaliados nela — o rosto precisa estar onde a pessoa o vê. Ausente = imagem inteira.
   */
  visible?: { x: number; y: number; w: number; h: number };
}

export type HintCode =
  | 'noFace'
  | 'multipleFaces'
  | 'tooFar'
  | 'framing'
  | 'center'
  | 'turn'
  | 'turnBack'
  | 'lookUp'
  | 'lookDown'
  | 'straighten'
  | 'tooFast'
  | 'unstable'
  | 'dark'
  | 'bright'
  | 'blur'
  | 'expression'
  | 'hold'
  | 'captured'
  | 'done';

export type GateStatus = 'ok' | 'warn' | 'bad' | 'pending';

/** Estado de um indicador da interface: aguardando (sem dado) · ajustando · aprovado. */
export type IndicatorState = 'waiting' | 'adjusting' | 'ok';

export interface ScanFeedback {
  target: ViewId | null;
  hint: HintCode;
  /** sentido do giro que falta (+1 = aumentar o yaw, isto é, para a DIREITA da pessoa; −1 = esquerda) */
  turn: -1 | 0 | 1;
  /** quanto falta, em graus (para animar a seta) */
  yawError: number;
  /** movimento vertical pedido (+1 = levantar o rosto, −1 = abaixar) */
  vturn: -1 | 0 | 1;
  /**
   * Indicadores POSIÇÃO / LUZ / NITIDEZ, ligados às mesmas regras que liberam a captura:
   *  posição = rosto presente, enquadrado, centralizado e na orientação pedida (giro, inclinação, rotação);
   *  luz = verificação "lighting" do motor sem reprovação; nitidez = verificação "sharpness" sem reprovação.
   * Luz e nitidez vêm do último relatório completo (válido por `indicatorStaleMs`).
   */
  indicators: { position: IndicatorState; light: IndicatorState; sharpness: IndicatorState };
  /** progresso da vista atual (0..1): posição sustentada × candidatos */
  hold: number;
  /** indicadores resumidos para a interface */
  gates: { position: GateStatus; framing: GateStatus; quality: GateStatus };
  /** o quadro desta observação foi aceito como candidato (a interface deve guardar a imagem dele) */
  candidate: boolean;
  /** vista registrada NESTE quadro (a interface move a imagem escolhida para o resultado) */
  captured: { view: ViewId; frameId: number; score: number } | null;
  canSkip: boolean;
  done: boolean;
  /** orientação medida neste quadro (diagnóstico) */
  pose: HeadPose | null;
}

export interface ScanCandidate {
  frameId: number;
  t: number;
  score: number;
  yaw: number;
  quality: QualityReport;
}

export interface ScanLimitation {
  view: ViewId;
  reason: string;
}

export interface ScanResult {
  captured: Partial<Record<ViewId, ScanCandidate>>;
  limitations: ScanLimitation[];
}

const HINT_REASON: Partial<Record<HintCode, string>> = {
  noFace: 'rosto não detectado de forma contínua',
  multipleFaces: 'mais de um rosto no quadro',
  tooFar: 'rosto pequeno ou distante demais',
  framing: 'rosto fora do enquadramento',
  turn: 'ângulo da vista não alcançado',
  turnBack: 'ângulo da vista não alcançado',
  center: 'rosto fora do centro',
  lookUp: 'cabeça inclinada (queixo)',
  lookDown: 'cabeça inclinada (queixo)',
  straighten: 'cabeça inclinada para o lado',
  tooFast: 'movimento rápido demais',
  unstable: 'rastreamento instável (possível oclusão)',
  dark: 'iluminação insuficiente',
  bright: 'iluminação excessiva',
  blur: 'imagem sem nitidez',
  expression: 'expressão não neutra',
};

/** Distância interpupilar (px) — escala do rosto no quadro. */
export function interpupillary(lm: LandmarkArray): number {
  return Math.hypot(lm[LM.lIris * 3] - lm[LM.rIris * 3], lm[LM.lIris * 3 + 1] - lm[LM.rIris * 3 + 1]) || 1;
}

/**
 * Movimento entre dois quadros: translação do centro (DIP/s) e tremor NÃO rígido (fração da DIP) —
 * o deslocamento médio dos pontos depois de descontar translação e escala. Cabeça girando suavemente
 * produz pouco tremor; pontos "saltando" indicam oclusão parcial ou perda de rastreio.
 */
export function frameMotion(prev: LandmarkArray, cur: LandmarkArray, dtMs: number): { translation: number; jitter: number } {
  const n = 468;
  let pcx = 0, pcy = 0, ccx = 0, ccy = 0;
  for (let i = 0; i < n; i++) {
    pcx += prev[i * 3]; pcy += prev[i * 3 + 1];
    ccx += cur[i * 3]; ccy += cur[i * 3 + 1];
  }
  pcx /= n; pcy /= n; ccx /= n; ccy /= n;
  let ps = 0, cs = 0;
  for (let i = 0; i < n; i++) {
    ps += Math.hypot(prev[i * 3] - pcx, prev[i * 3 + 1] - pcy);
    cs += Math.hypot(cur[i * 3] - ccx, cur[i * 3 + 1] - ccy);
  }
  const k = ps > 0 ? cs / ps : 1;
  let resid = 0;
  for (let i = 0; i < n; i++) {
    const px = ccx + (prev[i * 3] - pcx) * k, py = ccy + (prev[i * 3 + 1] - pcy) * k;
    resid += Math.hypot(cur[i * 3] - px, cur[i * 3 + 1] - py);
  }
  const ipd = interpupillary(cur);
  const dt = Math.max(1, dtMs) / 1000;
  return { translation: Math.hypot(ccx - pcx, ccy - pcy) / ipd / dt, jitter: resid / n / ipd };
}

/** Pontuação de um candidato (0..1): proximidade do ângulo-alvo × nitidez × luz × expressão × estabilidade. */
export function candidateScore(pose: HeadPose, view: ViewId, q: QualityReport, motion: { translation: number; jitter: number }, cfg: ScanConfig): number {
  const st = (id: string) => q.checks.find((c) => c.id === id)?.status;
  const sharp = Math.min(1, Math.max(0.2, q.sharpness / 60));
  const light = st('lighting') === 'ok' ? 1 : 0.75;
  const expr = q.expressionFlags.length ? 0.7 : 1;
  const steady = Math.exp(-((motion.translation / cfg.maxTranslation) ** 2)) * Math.exp(-((motion.jitter / cfg.maxJitter) ** 2));
  return poseScoreForView(pose, view) * sharp * light * expr * (0.5 + 0.5 * steady);
}

export class ScanSession {
  readonly cfg: ScanConfig;
  private idx = 0;
  private prev: ScanObservation | null = null;
  private streakStart: number | null = null;
  private lastGood = -Infinity;
  private candidates: ScanCandidate[] = [];
  private targetSince: number | null = null;
  private hintCount = new Map<HintCode, number>();
  /** últimas medidas do motor para os indicadores de luz e nitidez */
  private lastLight: { s: IndicatorState; t: number } | null = null;
  private lastSharp: { s: IndicatorState; t: number } | null = null;
  readonly result: ScanResult = { captured: {}, limitations: [] };

  constructor(cfg: Partial<ScanConfig> = {}) {
    this.cfg = { ...DEFAULT_SCAN_CONFIG, ...cfg };
  }

  get target(): ViewId | null {
    return this.idx < this.cfg.order.length ? this.cfg.order[this.idx] : null;
  }

  get done(): boolean {
    return this.target === null;
  }

  /** Candidatos ainda em disputa para a vista atual (a interface só precisa guardar a imagem destes). */
  get liveCandidateIds(): number[] {
    return this.candidates.map((c) => c.frameId);
  }

  /** Câmera interrompida / retomada: zera a estabilidade (nunca reaproveita quadros de antes da pausa). */
  interrupt() {
    this.prev = null;
    this.streakStart = null;
    this.lastGood = -Infinity;
    this.candidates = [];
    this.targetSince = null;
    this.lastLight = null;
    this.lastSharp = null;
  }

  canSkip(now: number): boolean {
    const v = this.target;
    if (!v || this.cfg.required.includes(v)) return false;
    return this.targetSince !== null && now - this.targetSince >= this.cfg.offerSkipAfterMs;
  }

  /** Segue sem a vista atual, registrando a limitação (só para vistas não obrigatórias). */
  skip(reason?: string): ScanLimitation | null {
    const v = this.target;
    if (!v || this.cfg.required.includes(v)) return null;
    const lim = { view: v, reason: reason ?? this.dominantReason() };
    this.result.limitations.push(lim);
    this.advance();
    return lim;
  }

  /** Encerra a leitura com as vistas obtidas (exige as obrigatórias); as demais viram limitações. */
  finishEarly(): boolean {
    if (this.cfg.required.some((v) => !this.result.captured[v])) return false;
    while (this.target) {
      this.result.limitations.push({ view: this.target, reason: 'leitura encerrada antes desta vista' });
      this.advance();
    }
    return true;
  }

  private dominantReason(): string {
    let best: HintCode | null = null;
    let n = 0;
    for (const [h, c] of this.hintCount) if (HINT_REASON[h] && c > n) { best = h; n = c; }
    return best ? HINT_REASON[best]! : 'vista não obtida';
  }

  private advance() {
    this.idx++;
    this.candidates = [];
    this.streakStart = null;
    this.lastGood = -Infinity;
    this.targetSince = null;
    this.hintCount.clear();
  }

  /** Configuração efetiva de uma vista: valores gerais + ajustes da vista (VIEW_TOLERANCE). */
  configFor(view: ViewId | null): ScanConfig {
    const t = view ? this.cfg.viewTolerance[view] : undefined;
    return t ? { ...this.cfg, ...t } : this.cfg;
  }

  push(o: ScanObservation): ScanFeedback {
    const view = this.target;
    const cfg = this.configFor(view);
    const fb: ScanFeedback = {
      target: view,
      hint: 'done',
      turn: 0,
      yawError: 0,
      vturn: 0,
      indicators: { position: 'waiting', light: 'waiting', sharpness: 'waiting' },
      hold: 0,
      gates: { position: 'pending', framing: 'pending', quality: 'pending' },
      candidate: false,
      captured: null,
      canSkip: false,
      done: !view,
      pose: o.pose,
    };
    if (!view) return fb;
    if (this.targetSince === null) this.targetSince = o.t;

    // luz e nitidez: medidas reais do motor, atualizadas sempre que há relatório completo
    if (o.quality) {
      const qs = (id: string) => o.quality!.checks.find((c) => c.id === id)?.status;
      this.lastLight = { s: qs('lighting') === 'fail' ? 'adjusting' : 'ok', t: o.t };
      this.lastSharp = { s: qs('sharpness') === 'fail' ? 'adjusting' : 'ok', t: o.t };
    }
    const fresh = (m: { s: IndicatorState; t: number } | null): IndicatorState => (m && o.t - m.t <= cfg.indicatorStaleMs && o.faceCount === 1 ? m.s : 'waiting');
    fb.indicators.light = fresh(this.lastLight);
    fb.indicators.sharpness = fresh(this.lastSharp);

    const prev = this.prev && o.t > this.prev.t ? this.prev : null;
    this.prev = o.landmarks && o.pose ? o : null;

    const fail = (hint: HintCode): ScanFeedback => {
      // pequenas falhas momentâneas não zeram a contagem; persistentes, sim
      if (o.t - this.lastGood > cfg.graceMs) {
        this.streakStart = null;
        this.candidates = [];
      }
      fb.hint = hint;
      this.hintCount.set(hint, (this.hintCount.get(hint) ?? 0) + 1);
      fb.canSkip = this.canSkip(o.t);
      return fb;
    };

    if (!o.landmarks || !o.pose || o.faceCount === 0) {
      fb.gates.framing = 'bad';
      return fail('noFace');
    }
    fb.indicators.position = 'adjusting';
    if (o.faceCount > 1) {
      fb.gates.framing = 'bad';
      return fail('multipleFaces');
    }
    const lm = o.landmarks;
    const pose = o.pose;

    // posição (giro / inclinação / rotação)
    const w = cfg.yawWindows[view];
    fb.yawError = w.target - pose.yaw;
    const inYaw = pose.yaw >= w.min && pose.yaw <= w.max;
    if (!inYaw) {
      fb.turn = pose.yaw < w.min ? 1 : -1;
      fb.gates.position = 'bad';
    } else fb.gates.position = Math.abs(pose.pitch) > cfg.maxPitch || Math.abs(pose.roll) > cfg.maxRoll ? 'warn' : 'ok';

    // enquadramento (quadro inteiro, rosto grande o bastante)
    const ipd = interpupillary(lm);
    const ipdEq = ipd / Math.max(0.25, Math.cos((Math.min(Math.abs(pose.yaw), 75) * Math.PI) / 180));
    const r = o.visible ?? { x: 0, y: 0, w: o.imageWidth, h: o.imageHeight };
    let outside = 0;
    let cx = 0, cy = 0;
    const mx = 0.01 * r.w, my = 0.01 * r.h;
    for (let i = 0; i < 468; i++) {
      const x = lm[i * 3], y = lm[i * 3 + 1];
      cx += x;
      cy += y;
      if (x < r.x + mx || x > r.x + r.w - mx || y < r.y + my || y > r.y + r.h - my) outside++;
    }
    fb.gates.framing = outside > 10 || ipdEq < 45 ? 'bad' : outside > 0 || ipdEq < 75 ? 'warn' : 'ok';
    // centralização (na área que a pessoa vê)
    const offX = (cx / 468 - (r.x + r.w / 2)) / r.w;
    const offY = (cy / 468 - (r.y + r.h * cfg.centerY)) / r.h;
    const centered = Math.abs(offX) <= cfg.maxCenterOffset && Math.abs(offY) <= cfg.maxCenterOffset;
    if (Math.abs(pose.pitch) > cfg.maxPitch) fb.vturn = pose.pitch > 0 ? -1 : 1;

    // estabilidade e coerência do rastreamento
    const motion = prev && prev.landmarks && prev.pose ? frameMotion(prev.landmarks, lm, o.t - prev.t) : { translation: 0, jitter: 0 };
    const yawSpeed = prev && prev.pose ? Math.abs(pose.yaw - prev.pose.yaw) / (Math.max(1, o.t - prev.t) / 1000) : 0;
    // coerência entre a orientação do modelo 3D e a geometria dos pontos (só onde a geometria é confiável)
    const incoherent = Math.abs(pose.yaw) < 40 && pose.source === 'matrix' && Math.abs(geometricYaw(lm) - pose.yaw) > 22;

    // qualidade completa do motor (quando calculada neste quadro)
    const q = o.quality;
    const st = (id: string) => q?.checks.find((c) => c.id === id)?.status;
    if (q) {
      const hard = ['lighting', 'sharpness', 'size', 'framing'].some((id) => st(id) === 'fail') || q.expressionFlags.some((f) => f.status === 'fail');
      fb.gates.quality = hard ? 'bad' : ['lighting', 'sharpness'].some((id) => st(id) === 'warn') || q.expressionFlags.length ? 'warn' : 'ok';
    }

    // ordem das orientações: a mais útil primeiro
    if (fb.gates.framing === 'bad') return fail(outside > 10 ? (centered ? 'framing' : 'center') : 'tooFar');
    if (!centered) return fail('center');
    // passou do ponto (ex.: pediu 45° e a pessoa foi a 70°) → "volte um pouco"
    if (!inYaw) return fail(w.target !== 0 && Math.sign(pose.yaw) === Math.sign(w.target) && Math.abs(pose.yaw) > Math.abs(w.target) ? 'turnBack' : 'turn');
    // pitch > 0 = queixo para cima → "abaixe levemente o rosto"
    if (Math.abs(pose.pitch) > cfg.maxPitch) return fail(pose.pitch > 0 ? 'lookDown' : 'lookUp');
    if (Math.abs(pose.roll) > cfg.maxRoll) return fail('straighten');
    if (yawSpeed > cfg.maxYawSpeed || motion.translation > cfg.maxTranslation) return fail('tooFast');
    if (motion.jitter > cfg.maxJitter || incoherent) return fail('unstable');
    // posição aprovada (independe de luz e nitidez, que têm indicadores próprios)
    fb.indicators.position = 'ok';
    if (q) {
      if (st('lighting') === 'fail') return fail((q.lighting.meanL ?? 128) > 200 ? 'bright' : 'dark');
      if (st('sharpness') === 'fail') return fail('blur');
      if (st('size') === 'fail') return fail('tooFar');
      if (st('framing') === 'fail') return fail('framing');
      if (q.expressionFlags.some((f) => f.status === 'fail')) return fail('expression');
    }

    // quadro aprovado
    this.lastGood = o.t;
    if (this.streakStart === null) this.streakStart = o.t;
    if (q) {
      // evita duplicatas: o mesmo quadro nunca serve a duas vistas, nem um ângulo já registrado
      const used = Object.values(this.result.captured).some((c) => c!.frameId === o.frameId || Math.abs(c!.yaw - pose.yaw) < cfg.minYawSeparation);
      if (!used) {
        this.candidates.push({ frameId: o.frameId, t: o.t, score: candidateScore(pose, view, q, motion, cfg), yaw: pose.yaw, quality: q });
        // mantém só os melhores (memória limitada)
        this.candidates.sort((a, b) => b.score - a.score);
        this.candidates.length = Math.min(this.candidates.length, 4);
        fb.candidate = this.candidates.some((c) => c.frameId === o.frameId);
      }
    }
    const held = o.t - this.streakStart;
    fb.hold = Math.min(1, Math.min(held / cfg.holdMs, this.candidates.length / cfg.minCandidates));
    fb.hint = 'hold';
    if (held >= cfg.holdMs && this.candidates.length >= cfg.minCandidates) {
      const best = this.candidates[0];
      this.result.captured[view] = best;
      fb.captured = { view, frameId: best.frameId, score: best.score };
      fb.hint = 'captured';
      fb.hold = 1;
      this.advance();
      fb.done = this.done;
    }
    fb.canSkip = this.canSkip(o.t);
    return fb;
  }
}

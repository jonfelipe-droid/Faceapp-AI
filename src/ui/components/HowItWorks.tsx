/**
 * Apresentação visual "Como funciona": 6 passos com ilustração animada, texto curto e controles.
 * Acessível: botões nativos, região viva para o texto, pausa/retomada (WCAG 2.2.2), sem avanço automático
 * quando o usuário prefere menos movimento, pausa ao focar/pairar. Sem rede, sem armazenamento.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArtCapture, ArtGraph, ArtLandmarks, ArtLayers, ArtPrivacy, ArtSimulate } from './howItWorks/art';

interface Step {
  id: string;
  kicker: string;
  title: string;
  text: string;
  art: ReactNode;
  foot: ReactNode;
}

const chips = (items: string[], cls = '') => (
  <div className={`hiw-chips ${cls}`}>
    {items.map((c, i) => (
      <span key={c} className="chip" style={{ ['--i' as string]: i }}>{c}</span>
    ))}
  </div>
);

const STEPS: Step[] = [
  {
    id: 'capture',
    kicker: 'Passo 1 · Capture',
    title: 'Fotos guiadas, feitas no seu aparelho',
    text: 'Envie fotos ou use a câmera. O app orienta pose, luz e distância e aceita até 5 vistas do mesmo rosto.',
    art: <ArtCapture />,
    foot: chips(['Frontal', 'Oblíqua E', 'Oblíqua D', 'Perfil E', 'Perfil D'], 'cycle'),
  },
  {
    id: 'measure',
    kicker: 'Passo 2 · Meça',
    title: 'Pontos de referência viram medidas',
    text: 'Um modelo de visão roda no seu navegador e marca centenas de pontos. Cada medida mostra de onde veio e quão confiável é — e as distâncias usam a sua própria distância entre os olhos (DIP), não milímetros.',
    art: <ArtLandmarks />,
    foot: (
      <div className="hiw-chips">
        <span className="chip ok">observada</span>
        <span className="chip warn">estimada</span>
        <span className="chip info">ajustada por você</span>
      </div>
    ),
  },
  {
    id: 'analyze',
    kicker: 'Passo 3 · Analise',
    title: 'Camadas que você liga e desliga',
    text: 'Simetria, terços, proporções, regiões e pele sobre a sua foto. Diferenças individuais são normais — o app mostra, não julga.',
    art: <ArtLayers />,
    foot: chips(['Simetria', 'Terços', 'Regiões', 'Pele'], 'cycle slow'),
  },
  {
    id: 'harmony',
    kicker: 'Passo 4 · Entenda',
    title: 'Harmonia sem nota de beleza',
    text: 'Cada medida é comparada com faixas de referência, não com um ideal único. O mapa mostra como uma região influencia as vizinhas.',
    art: <ArtGraph />,
    foot: (
      <div className="hiw-bars" aria-label="Exemplo de faixas de referência">
        <div className="hiw-bar"><span className="trk"><span className="band" /><span className="mark in" /></span><em>dentro da faixa</em></div>
        <div className="hiw-bar"><span className="trk"><span className="band" /><span className="mark out" /></span><em>fora da faixa</em></div>
      </div>
    ),
  },
  {
    id: 'simulate',
    kicker: 'Passo 5 · Simule',
    title: 'Mova as réguas e compare',
    text: 'Veja possibilidades no seu próprio rosto, de forma gradual e reversível: antes × depois, desfazer e refazer. É uma simulação ilustrativa, não uma previsão clínica.',
    art: <ArtSimulate />,
    foot: (
      <div className="hiw-slider" aria-hidden="true">
        <span className="hiw-slider-label">Queixo · comprimento</span>
        <span className="track"><span className="fill" /><span className="thumb" /></span>
      </div>
    ),
  },
  {
    id: 'private',
    kicker: 'Passo 6 · Leve com você',
    title: 'Tudo fica no seu aparelho',
    text: 'O relatório sai em HTML ou JSON, sem envio automático. Nenhuma foto vai para servidores, nada treina IA, e você apaga tudo quando quiser.',
    art: <ArtPrivacy />,
    foot: chips(['Processamento local', 'Sem treino de IA', 'Exclusão total']),
  },
];

const AUTO_MS = 7000;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function HowItWorks({ onStart, startLabel = 'Começar', startHint = 'São só 2 confirmações e você já pode enviar sua foto.' }: { onStart?: () => void; startLabel?: string; startHint?: string }) {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(() => !prefersReducedMotion());
  const [hold, setHold] = useState(false);
  const root = useRef<HTMLElement>(null);
  const n = STEPS.length;

  const go = useCallback((k: number, manual = true) => {
    setI(((k % n) + n) % n);
    if (manual) setAuto(false); // quem mexe assume o controle: sem avanço automático depois
  }, [n]);

  useEffect(() => {
    if (!auto || hold) return;
    const t = window.setTimeout(() => setI((k) => (k + 1) % n), AUTO_MS);
    return () => window.clearTimeout(t);
  }, [auto, hold, i, n]);

  const step = STEPS[i];
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
  };

  return (
    <section
      ref={root}
      className="hiw"
      data-testid="how-it-works"
      aria-roledescription="carrossel"
      aria-label="Como o FACEFORM AI funciona"
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHold(true)}
      onPointerLeave={() => setHold(false)}
      onFocusCapture={(e) => (e.target as HTMLElement).matches(':focus-visible') && setHold(true)}
      onBlurCapture={() => setHold(false)}
      onKeyDown={onKey}
    >
      <div className="hiw-stage" key={step.id} data-step={step.id}>
        {step.art}
      </div>
      <div className="hiw-copy">
        <div className="eyebrow" data-testid="hiw-kicker">{step.kicker}</div>
        <div aria-live="polite" aria-atomic="true">
          <h2 className="display hiw-title" data-testid="hiw-title">{step.title}</h2>
          <p className="hiw-text">{step.text}</p>
        </div>
        <div className="hiw-foot" key={`foot-${step.id}`}>{step.foot}</div>
        <div className="hiw-controls">
          <button className="btn sm ghost" onClick={() => go(i - 1)} aria-label="Passo anterior" data-testid="hiw-prev">←</button>
          <div className="hiw-dots" role="group" aria-label="Passos">
            {STEPS.map((s, k) => (
              <button key={s.id} className="hiw-dot-btn" aria-label={`Passo ${k + 1}: ${s.title}`} aria-current={k === i ? 'step' : undefined} onClick={() => go(k)} data-testid={`hiw-dot-${k}`} />
            ))}
          </div>
          <button className="btn sm ghost" onClick={() => go(i + 1)} aria-label="Próximo passo" data-testid="hiw-next">→</button>
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => setAuto((a) => !a)} aria-pressed={!auto} data-testid="hiw-play">
            {auto ? 'Pausar' : 'Reproduzir'}
          </button>
        </div>
        {onStart && (
          <div className="row hiw-start">
            <button className="btn primary" onClick={onStart} data-testid="intro-start">{startLabel}</button>
            <span className="tiny muted">{startHint}</span>
          </div>
        )}
      </div>
    </section>
  );
}

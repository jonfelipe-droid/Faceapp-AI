import { useRef, useState } from 'react';
import { useApp, type Consent } from '../../app/store';
import { setPersistenceFlag } from '../../app/persistence';
import { HowItWorks } from '../components/HowItWorks';

const KEY = 'faceform.consent.v1';

/** Lê apenas o REGISTRO do consentimento (sem dados pessoais). */
export function readConsent(): Consent | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Consent;
    return c.processing ? c : null;
  } catch {
    return null;
  }
}

export function revokeConsent() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function ConsentGate() {
  const [processing, setProcessing] = useState(false);
  const [persistence, setPersistence] = useState(false);
  const [adult, setAdult] = useState(false);
  const consentRef = useRef<HTMLDivElement>(null);
  const toConsent = () => {
    const el = consentRef.current;
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus({ preventScroll: true });
  };
  const accept = () => {
    const c: Consent = { processing: true, persistence, acceptedAt: Date.now() };
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
    } catch {
      /* navegação privada: consentimento vale só para esta sessão */
    }
    setPersistenceFlag(persistence);
    useApp.getState().setConsent(c);
  };
  return (
    <div className="main" style={{ marginLeft: 0 }}>
      <div className="page" style={{ maxWidth: 1080 }}>
        <section className="intro-hero" data-testid="intro" aria-labelledby="intro-title">
          <div className="eyebrow">FACEFORM AI</div>
          <h1 className="display" id="intro-title">Inteligência facial que respeita a sua identidade</h1>
          <p className="lede">
            Analise a estrutura do seu rosto, entenda o que influencia a harmonia do conjunto e explore simulações visuais —
            sem padrão universal de beleza e sem enviar suas fotos para lugar nenhum.
          </p>
          <HowItWorks onStart={toConsent} />
        </section>
        <div className="card stack consent-anchor" data-testid="consent" ref={consentRef} style={{ maxWidth: 760, margin: '0 auto' }}>
          <h2 className="display" style={{ fontSize: 24 }}>Antes de começar</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18, color: 'var(--text-2)', display: 'grid', gap: 6 }}>
            <li><strong>Fotos do rosto são dados pessoais sensíveis</strong> (dado biométrico, LGPD art. 5º, II e art. 11). Usamos suas imagens apenas para gerar a análise e as simulações que você pedir.</li>
            <li><strong>Processamento local:</strong> o modelo de visão roda no seu navegador. Nenhuma foto, medida ou relatório é enviado a servidores — a política de segurança do app bloqueia envios externos.</li>
            <li><strong>Sem reconhecimento de identidade:</strong> o app não identifica quem você é nem compara rostos. Fotos com mais de uma pessoa são recusadas.</li>
            <li><strong>Sem treinamento de IA:</strong> suas imagens nunca são usadas para treinar modelos.</li>
            <li><strong>Você controla tudo:</strong> pode excluir fotos individualmente ou apagar tudo a qualquer momento (Privacidade).</li>
            <li><strong>Não é avaliação médica:</strong> resultados são estimativas e simulações ilustrativas. Procedimentos exigem avaliação presencial por profissional habilitado.</li>
          </ul>
          <hr className="divider" />
          <label className="toggle">
            <input type="checkbox" checked={processing} onChange={(e) => setProcessing(e.target.checked)} data-testid="consent-processing" />
            <span className="small">Consinto com o processamento local das minhas imagens faciais para análise e simulação. <span className="muted">(obrigatório)</span></span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} data-testid="consent-adult" />
            <span className="small">Tenho 18 anos ou mais. <span className="muted">(obrigatório)</span></span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={persistence} onChange={(e) => setPersistence(e.target.checked)} data-testid="consent-persistence" />
            <span className="small">Salvar minhas fotos e análises <strong>somente neste dispositivo</strong>, cifradas (AES-256). <span className="muted">(opcional — sem isso, tudo é apagado ao fechar a página)</span></span>
          </label>
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn primary" disabled={!processing || !adult} onClick={accept} data-testid="consent-accept">
              Concordo e continuar
            </button>
            <span className="tiny muted">Você pode revogar este consentimento em Privacidade.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

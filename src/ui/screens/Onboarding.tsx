/**
 * Entrada do Aesthetic (antes da primeira captura): apresentação → personalização → consentimento.
 * A ordem vem de app/onboarding.ts (preparada para uma etapa futura de plano, sem cobrança agora).
 * Privacidade e "Como funciona" ficam acessíveis desde a primeira tela.
 */
import { useEffect, useState } from 'react';
import { go, type Route } from '../../app/router';
import { nextStep, type OnboardingStep } from '../../app/onboarding';
import { useApp } from '../../app/store';
import { VOICE_LABEL, voiceText, type Voice } from '../../app/voice';
import { Wordmark } from '../components/BrandMark';
import { EditorialPhoto, VoicePhoto } from '../components/brandArt';
import { HowItWorks } from '../components/HowItWorks';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { IconArrowRight, IconCheck, IconCube, IconLock, IconPlay, IconReport, IconScan, IconShield, IconSliders } from '../components/Icons';
import { ConsentStep } from './ConsentGate';

const ONB_ROUTES: Route[] = ['inicio', 'perfil', 'consentimento', 'privacidade', 'como-funciona'];

function EntryStep() {
  return (
    <div className="entry" data-testid="entry">
      <div className="entry-photo" data-testid="entry-photo">
        <EditorialPhoto sizes="(min-width: 900px) 55vw, 100vw" priority />
        <div className="entry-shade" />
        <div className="entry-brand">
          <Wordmark size={38} />
          <span className="entry-sub">Análise e simulação facial</span>
        </div>
        <div className="entry-headline">
          <h1 className="entry-title">Conheça o potencial do seu rosto</h1>
          <p className="entry-tagline">Análise, simulação e planejamento estético facial com inteligência.</p>
        </div>
      </div>
      <div className="entry-sheet">
        <ul className="entry-features">
          <li><span className="ef-icon"><IconScan /></span><span><strong>Análise facial</strong>inteligente</span></li>
          <li><span className="ef-icon"><IconCube /></span><span><strong>Simulação 3D</strong>realista</span></li>
          <li><span className="ef-icon"><IconSliders /></span><span><strong>Planejamento</strong>personalizado</span></li>
          <li><span className="ef-icon"><IconReport /></span><span><strong>Relatório</strong>profissional</span></li>
        </ul>
        <div className="entry-cta">
          <button className="btn primary lg" onClick={() => go(nextStep('inicio') ?? 'perfil')} data-testid="entry-start">Começar <IconArrowRight /></button>
          <a className="entry-how" href="#/como-funciona" data-testid="entry-how"><IconPlay /> Como funciona?</a>
        </div>
        <p className="tiny muted entry-trust"><IconShield /> Processamento local · nenhuma foto é enviada · <a href="#/privacidade" data-testid="entry-privacy">Privacidade e LGPD</a></p>
      </div>
    </div>
  );
}

/** Indicador da jornada: Perfil → Privacidade → Captura. */
export function JourneySteps({ current }: { current: 'perfil' | 'consentimento' }) {
  const steps = [
    { id: 'perfil', label: 'Perfil' },
    { id: 'consentimento', label: 'Privacidade' },
    { id: 'captura', label: 'Captura' },
  ];
  const idx = current === 'perfil' ? 0 : 1;
  return (
    <ol className="js" aria-label="Etapas até a captura" data-testid="journey-steps">
      {steps.map((st, i) => {
        const state = i < idx ? 'done' : i === idx ? 'current' : 'todo';
        return (
          <li key={st.id} data-state={state} aria-current={state === 'current' ? 'step' : undefined} style={{ display: 'contents' }}>
            <span className="js-step" data-state={state}>
              <span className="js-dot">{state === 'done' ? <IconCheck /> : i + 1}</span>
              <span>{st.label}</span>
            </span>
            {i < steps.length - 1 && <span className="js-line" data-done={i < idx} aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

function Journey({ step, children }: { step: 'perfil' | 'consentimento'; children: React.ReactNode }) {
  return (
    <div className="jr" data-testid="journey">
      <div className="jr-photo">
        <div className="jr-img">
          <EditorialPhoto sizes="(min-width: 900px) 40vw, 100vw" priority />
          <a href="#/inicio" className="jr-brand" aria-label="Aesthetic — início"><Wordmark size={28} /><small>Análise e simulação facial</small></a>
          <nav className="jr-links" aria-label="Informações">
            <a href="#/como-funciona" data-testid="onb-how">Como funciona</a>
            <a href="#/privacidade" data-testid="onb-privacy">Privacidade</a>
          </nav>
        </div>
        <ul className="jr-trust">
          <li><span className="ef-icon"><IconLock /></span><span>Processamento local</span></li>
          <li><span className="ef-icon"><IconShield /></span><span>Dados criptografados</span></li>
          <li><span className="ef-icon"><IconCheck /></span><span>Você no controle</span></li>
        </ul>
      </div>
      <div className="jr-main">
        <JourneySteps current={step} />
        {children}
      </div>
    </div>
  );
}

/** Escolha de comunicação. `settings` = acessada depois do consentimento (alterar a preferência). */
export function VoiceStep({ settings = false }: { settings?: boolean }) {
  const current = useApp((s) => s.voice);
  const [choice, setChoice] = useState<Voice | null>(current);
  const save = () => {
    if (!choice) return;
    useApp.getState().setVoice(choice);
    if (settings) {
      useApp.getState().notify('Preferência de comunicação atualizada.', 'ok');
      go('privacidade');
    } else go(nextStep('perfil') ?? 'consentimento');
  };
  const options: { v: Voice; desc: string }[] = [
    { v: 'feminino', desc: 'Linguagem e ilustrações no feminino' },
    { v: 'masculino', desc: 'Linguagem e ilustrações no masculino' },
    { v: 'neutro', desc: 'Linguagem neutra e ilustrações diversas' },
  ];
  return (
    <div className="onb-narrow stack" data-testid="voice-step">
      <div>
        <div className="eyebrow">{settings ? 'Preferência de comunicação' : 'Etapa 1 de 3 · Perfil'}</div>
        <h1 className="display">Como prefere que o Aesthetic fale com você?</h1>
        <p className="lede">Isso ajusta só a linguagem e as ilustrações. Todas as análises e simulações continuam disponíveis para qualquer rosto — e você pode mudar quando quiser.</p>
      </div>
      <div className="voice-options" role="radiogroup" aria-label="Preferência de comunicação">
        {options.map(({ v, desc }) => (
          <button key={v} type="button" role="radio" aria-checked={choice === v} className="voice-option" onClick={() => setChoice(v)} data-testid={`voice-${v}`}>
            <VoicePhoto voice={v} />
            <span className="vo-text"><strong>{VOICE_LABEL[v]}</strong><span className="tiny muted">{desc}</span></span>
            <span className="vo-check" aria-hidden="true" />
          </button>
        ))}
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>Não usamos essa escolha em nenhum cálculo, nunca a deduzimos da foto e ela não se refere a orientação sexual.</p>
      {choice && !settings && (
        <p className="small" style={{ margin: 0 }} data-testid="voice-confirm">{voiceText(choice, { f: 'Perfeito — vamos falar com você no feminino.', m: 'Perfeito — vamos falar com você no masculino.', n: 'Perfeito — vamos usar uma linguagem neutra.' })}</p>
      )}
      <div className="row onb-actions">
        <button className="btn ghost" onClick={() => go(settings ? 'privacidade' : 'inicio')}>Voltar</button>
        <span className="spacer" />
        <button className="btn primary" disabled={!choice} onClick={save} data-testid="voice-continue">{settings ? 'Salvar' : 'Continuar'}</button>
      </div>
    </div>
  );
}

function PrivacyInfoStep() {
  return (
    <div className="onb-narrow stack" data-testid="privacy-info">
      <div>
        <div className="eyebrow">Privacidade e LGPD</div>
        <h1 className="display">Como o Aesthetic trata suas fotos</h1>
        <p className="lede">Leia com calma. Nenhuma foto é acessada antes da sua autorização.</p>
      </div>
      <PrivacyNotice />
      <div className="row onb-actions">
        <button className="btn ghost" onClick={() => window.history.length > 1 ? window.history.back() : go('inicio')}>Voltar</button>
        <span className="spacer" />
        <button className="btn primary" onClick={() => go('inicio')}>Ir para o início</button>
      </div>
    </div>
  );
}

export function Onboarding({ route }: { route: Route }) {
  const step: Route = ONB_ROUTES.includes(route) ? route : 'inicio';
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);
  const journey = step === 'perfil' || step === 'consentimento';
  return (
    <div className="onb" data-step={step}>
      {!journey && step !== 'inicio' && (
      <header className="onb-top">
        <a href="#/inicio" className="onb-brand" aria-label="Aesthetic — início"><Wordmark size={20} /></a>
        <nav className="onb-links" aria-label="Informações">
          <a href="#/como-funciona" data-testid="onb-how">Como funciona</a>
          <a href="#/privacidade" data-testid="onb-privacy">Privacidade</a>
        </nav>
      </header>
      )}
      <main className="onb-main" key={step}>
        {step === 'inicio' && <EntryStep />}
        {step === 'perfil' && <Journey step="perfil"><VoiceStep /></Journey>}
        {step === 'consentimento' && <Journey step="consentimento"><ConsentStep /></Journey>}
        {step === 'privacidade' && <PrivacyInfoStep />}
        {step === 'como-funciona' && (
          <div className="onb-wide">
            <div className="eyebrow">Como funciona</div>
            <h1 className="display">Do seu rosto ao relatório</h1>
            <HowItWorks onStart={() => go(nextStep('inicio') ?? 'perfil')} startLabel="Começar" startHint="Primeiro você escolhe como prefere a comunicação; depois, as autorizações." />
          </div>
        )}
      </main>
    </div>
  );
}

export type { OnboardingStep };

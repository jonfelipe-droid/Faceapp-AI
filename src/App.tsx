import { useEffect, useState, type ReactNode } from 'react';
import { go, useRoute, type Route } from './app/router';
import { useApp } from './app/store';
import { persistenceEnabled, restoreSession, saveCapture, saveScenarios, deleteCapture } from './app/persistence';
import { readConsent } from './ui/screens/ConsentGate';
import { Onboarding, VoiceStep } from './ui/screens/Onboarding';
import { CaptureScreen } from './ui/screens/CaptureScreen';
import { AnalysisScreen } from './ui/screens/AnalysisScreen';
import { ProportionsScreen } from './ui/screens/ProportionsScreen';
import { HarmonyScreen } from './ui/screens/HarmonyScreen';
import { SimulatorScreen } from './ui/screens/SimulatorScreen';
import { FutureFaceScreen } from './ui/screens/FutureFaceScreen';
import { ReportScreen } from './ui/screens/ReportScreen';
import { PrivacyScreen } from './ui/screens/PrivacyScreen';
import { HowItWorksScreen } from './ui/screens/HowItWorksScreen';
import { ProcessingScreen } from './ui/screens/ProcessingScreen';
import { IconBalance, IconFace, IconHourglass, IconInfo, IconReport, IconRuler, IconScan, IconShield, IconSliders } from './ui/components/Icons';
import type { ViewId } from './core/types';
import { BrandMark } from './ui/components/BrandMark';

const NAV: { route: Route; label: string; short: string; icon: ReactNode }[] = [
  { route: 'meu-rosto', label: 'Meu rosto', short: 'Rosto', icon: <IconFace /> },
  { route: 'analise', label: 'Análise', short: 'Análise', icon: <IconScan /> },
  { route: 'proporcoes', label: 'Proporções', short: 'Medidas', icon: <IconRuler /> },
  { route: 'harmonizacao', label: 'Harmonização', short: 'Harmonia', icon: <IconBalance /> },
  { route: 'simulador', label: 'Simulador', short: 'Simular', icon: <IconSliders /> },
  { route: 'future-face', label: 'Future Face', short: 'Futuro', icon: <IconHourglass /> },
  { route: 'relatorio', label: 'Relatório', short: 'Relatório', icon: <IconReport /> },
];

function Brand() {
  return (
    <a className="brand" href="#/meu-rosto" aria-label="Aesthetic — início">
      <span className="brand-mark">
        <BrandMark size={20} />
      </span>
      <span className="brand-name">Aesthetic</span>
    </a>
  );
}

/** Zona de cor de cada tela: clara (acolhimento) ou técnica (análise, medidas, visualização). */
const ZONE: Record<Route, 'light' | 'tech'> = {
  'meu-rosto': 'light',
  analise: 'tech',
  proporcoes: 'tech',
  harmonizacao: 'light',
  simulador: 'tech',
  'future-face': 'tech',
  relatorio: 'light',
  privacidade: 'light',
  'como-funciona': 'light',
  inicio: 'light',
  perfil: 'light',
  consentimento: 'light',
  analisando: 'tech',
};

/** Depois do consentimento, a entrada não se repete: início e consentimento levam a "Meu rosto". */
function ToHome() {
  useEffect(() => go('meu-rosto'), []);
  return null;
}
const THEME_COLOR = { light: '#f6efe9', tech: '#0e1828' } as const;

function useZone(zone: 'light' | 'tech') {
  useEffect(() => {
    document.documentElement.dataset.zone = zone;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[zone]);
  }, [zone]);
}

function Nav({ route, className }: { route: Route; className: string }) {
  return (
    <nav className={className} aria-label="Navegação principal">
      {className === 'sidenav' && <Brand />}
      {NAV.map((n) => (
        <a key={n.route} className="navlink" href={`#/${n.route}`} aria-current={route === n.route ? 'page' : undefined} aria-label={n.label} data-testid={`nav-${n.route}`}>
          {n.icon}
          <span className="lbl-long">{n.label}</span>
          <span className="lbl-short" aria-hidden="true">{n.short}</span>
        </a>
      ))}
      {className === 'sidenav' && (
        <div className="foot">
          <a className="navlink" href="#/como-funciona" aria-current={route === 'como-funciona' ? 'page' : undefined} style={{ padding: '8px 0' }} data-testid="open-how-side">
            <IconInfo /> <span>Como funciona</span>
          </a>
          <a className="navlink" href="#/privacidade" aria-current={route === 'privacidade' ? 'page' : undefined} style={{ padding: '8px 0' }}>
            <IconShield /> <span>Privacidade</span>
          </a>
          Processamento 100% local.
        </div>
      )}
    </nav>
  );
}

function usePersistence() {
  const consent = useApp((s) => s.consent);
  const captures = useApp((s) => s.captures);
  const scenarios = useApp((s) => s.sim.scenarios);
  // 'idle' → 'restoring' → 'ready'. A gravação só acontece em 'ready': antes disso, o estado vazio
  // do início apagaria os dados cifrados durante a restauração (condição de corrida detectada no E2E).
  const [phase, setPhase] = useState<'idle' | 'restoring' | 'ready'>('idle');
  useEffect(() => {
    if (!consent.processing || phase !== 'idle') return;
    if (!persistenceEnabled()) {
      setPhase('ready');
      return;
    }
    setPhase('restoring');
    useApp.getState().setBusy('Restaurando sessão cifrada…');
    restoreSession()
      .then(({ captures: cs, scenarios: sc }) => {
        for (const c of cs) useApp.setState((s) => ({ captures: { ...s.captures, [c.view]: c } }));
        useApp.setState((s) => ({ sim: { ...s.sim, scenarios: sc } }));
        useApp.getState().recompute();
      })
      .catch((e) => useApp.getState().notify(`Não foi possível restaurar a sessão: ${(e as Error).message}`, 'error'))
      .finally(() => {
        useApp.getState().setBusy(null);
        setPhase('ready');
      });
  }, [consent.processing, phase]);
  // grava mudanças (somente com consentimento de persistência e após a restauração)
  useEffect(() => {
    if (phase !== 'ready' || !persistenceEnabled()) return;
    const views: ViewId[] = ['frontal', 'obliqueLeft', 'obliqueRight', 'profileLeft', 'profileRight'];
    for (const v of views) {
      const c = captures[v];
      (c ? saveCapture(c) : deleteCapture(v)).catch(() => undefined);
    }
  }, [captures, phase]);
  useEffect(() => {
    if (phase !== 'ready' || !persistenceEnabled()) return;
    saveScenarios(scenarios).catch(() => undefined);
  }, [scenarios, phase]);
}

export function App() {
  const route = useRoute();
  const consent = useApp((s) => s.consent);
  const busy = useApp((s) => s.busy);
  const toast = useApp((s) => s.toast);
  useEffect(() => {
    const c = readConsent();
    if (c) useApp.getState().setConsent(c);
  }, []);
  usePersistence();
  useZone(consent.processing ? ZONE[route] : 'light');
  if (!consent.processing) return <Onboarding route={route} />;
  const screens: Record<Route, ReactNode> = {
    'meu-rosto': <CaptureScreen />,
    analise: <AnalysisScreen />,
    proporcoes: <ProportionsScreen />,
    harmonizacao: <HarmonyScreen />,
    simulador: <SimulatorScreen />,
    'future-face': <FutureFaceScreen />,
    relatorio: <ReportScreen />,
    privacidade: <PrivacyScreen />,
    'como-funciona': <HowItWorksScreen />,
    inicio: <ToHome />,
    consentimento: <ToHome />,
    perfil: <VoiceStep settings />,
    analisando: <ProcessingScreen />,
  };
  return (
    <div className="shell">
      <Nav route={route} className="sidenav" />
      <div className="main">
        <header className="topbar no-print">
          <Brand />
          <div className="row" style={{ gap: 6 }}>
            <button className="btn ghost sm" onClick={() => go('como-funciona')} aria-label="Como o app funciona" data-testid="open-how">
              <IconInfo /> <span className="tb-label">Como funciona</span>
            </button>
            <button className="btn ghost sm" onClick={() => go('privacidade')} aria-label="Privacidade e dados">
              <IconShield /> <span className="tb-label">Privacidade</span>
            </button>
          </div>
        </header>
        <main className="page" key={route}>
          {screens[route]}
        </main>
      </div>
      <Nav route={route} className="bottomnav" />
      {busy && (
        <div className="busy" role="status" aria-live="polite" data-testid="busy">
          <div className="box">
            <span className="spinner" /> {busy}
          </div>
        </div>
      )}
      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'} data-testid="toast">
          {toast.text}
        </div>
      )}
    </div>
  );
}

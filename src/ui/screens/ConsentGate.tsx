/**
 * Consentimento (LGPD), pedido logo ANTES da primeira captura. Quatro partes separadas:
 *  1. idade (obrigatória) · 2. processamento das imagens (obrigatório) · 3. armazenamento cifrado neste
 *  aparelho (opcional) · 4. compartilhamento — nunca automático: autorizado a cada envio.
 * Antes do aceite nenhuma câmera é aberta e nenhuma foto é lida (as telas de captura nem existem).
 */
import { useState } from 'react';
import { go } from '../../app/router';
import { useApp, type Consent } from '../../app/store';
import { setPersistenceFlag } from '../../app/persistence';
import { voiceText } from '../../app/voice';

const KEY = 'faceform.consent.v1';
export const CONSENT_VERSION = 2;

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

export function ConsentStep() {
  const voice = useApp((s) => s.voice);
  const [processing, setProcessing] = useState(false);
  const [persistence, setPersistence] = useState(false);
  const [adult, setAdult] = useState(false);
  const accept = () => {
    const c: Consent = { processing: true, persistence, acceptedAt: Date.now(), ageConfirmed: true, version: CONSENT_VERSION };
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
    } catch {
      /* navegação privada: consentimento vale só para esta sessão */
    }
    setPersistenceFlag(persistence);
    useApp.getState().setConsent(c);
    go('meu-rosto');
  };
  return (
    <div className="onb-narrow stack" data-testid="consent">
      <div>
        <div className="eyebrow">Etapa 2 de 2 · Privacidade</div>
        <h1 className="display">{voiceText(voice, { f: 'Antes de capturar, fique tranquila', m: 'Antes de capturar, fique tranquilo', n: 'Antes de capturar: sua privacidade primeiro' })}</h1>
        <p className="lede">Fotos do rosto são dado biométrico — dado pessoal sensível (LGPD, art. 5º, II, e art. 11). Por isso pedimos cada autorização separadamente. Você pode rever ou revogar tudo em Privacidade.</p>
      </div>

      <div className="consent-list">
        <section className="consent-item" data-required="true">
          <div className="ci-head"><span className="ci-n">1</span><h3>Idade</h3><span className="chip tiny">obrigatório</span></div>
          <label className="toggle">
            <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} data-testid="consent-adult" />
            <span className="small">Tenho 18 anos ou mais.</span>
          </label>
        </section>

        <section className="consent-item" data-required="true">
          <div className="ci-head"><span className="ci-n">2</span><h3>Processamento das imagens</h3><span className="chip tiny">obrigatório</span></div>
          <label className="toggle">
            <input type="checkbox" checked={processing} onChange={(e) => setProcessing(e.target.checked)} data-testid="consent-processing" />
            <span className="small">Autorizo o processamento das minhas imagens faciais <strong>neste aparelho</strong> para gerar a análise, as simulações e o relatório que eu pedir.</span>
          </label>
          <p className="tiny muted ci-note">O modelo de visão roda no navegador; não há servidor que receba suas fotos. Sem identificação de pessoas, sem comparação de rostos e sem treinamento de IA.</p>
        </section>

        <section className="consent-item">
          <div className="ci-head"><span className="ci-n">3</span><h3>Armazenamento neste aparelho</h3><span className="chip tiny">opcional</span></div>
          <label className="toggle">
            <input type="checkbox" checked={persistence} onChange={(e) => setPersistence(e.target.checked)} data-testid="consent-persistence" />
            <span className="small">Guardar minhas fotos e análises <strong>cifradas (AES-256)</strong> somente neste aparelho.</span>
          </label>
          <p className="tiny muted ci-note">Sem isso, tudo fica só na memória e é apagado ao fechar a página.</p>
        </section>

        <section className="consent-item" data-testid="consent-sharing">
          <div className="ci-head"><span className="ci-n">4</span><h3>Compartilhamento</h3><span className="chip tiny info">autorizado a cada envio</span></div>
          <p className="small" style={{ margin: 0 }}>Nada é compartilhado automaticamente. Quando você exportar ou compartilhar o relatório, confirmará na hora se as fotos vão junto e para qual aplicativo.</p>
        </section>
      </div>

      <a href="#/privacidade" className="small" data-testid="consent-read-notice">Ler o aviso de privacidade completo</a>

      <div className="row onb-actions">
        <button className="btn ghost" onClick={() => go('perfil')}>Voltar</button>
        <span className="spacer" />
        <button className="btn primary" disabled={!processing || !adult} onClick={accept} data-testid="consent-accept">
          Concordo e ir para a captura
        </button>
      </div>
    </div>
  );
}

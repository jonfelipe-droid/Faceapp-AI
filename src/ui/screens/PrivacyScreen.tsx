import { useState } from 'react';
import { go } from '../../app/router';
import { useApp } from '../../app/store';
import { persistenceEnabled, saveCapture, saveScenarios, setPersistenceFlag, wipeEverything } from '../../app/persistence';
import { wipeAll } from '../../core/privacy/secureStore';
import { revokeConsent } from './ConsentGate';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { clearVoice, VOICE_LABEL } from '../../app/voice';
import { getVisionRuntimeInfo } from '../../core/vision/faceLandmarkerService';

export function PrivacyScreen() {
  const captures = useApp((s) => s.captures);
  const scenarios = useApp((s) => s.sim.scenarios);
  const voice = useApp((s) => s.voice);
  const consent = useApp((s) => s.consent);
  const [persist, setPersist] = useState(persistenceEnabled());
  const [confirm, setConfirm] = useState(false);
  const n = Object.keys(captures).length;
  const rt = getVisionRuntimeInfo();
  const deleteAll = async () => {
    useApp.getState().clearAll();
    await wipeEverything();
    revokeConsent();
    clearVoice();
    useApp.setState({ voice: null });
    useApp.getState().setConsent({ processing: false, persistence: false, acceptedAt: null });
    go('meu-rosto');
  };
  const togglePersist = async (on: boolean) => {
    setPersist(on);
    setPersistenceFlag(on);
    if (on) {
      for (const c of Object.values(captures)) await saveCapture(c!);
      await saveScenarios(scenarios);
      useApp.getState().notify('Sessão salva neste dispositivo (cifrada).', 'ok');
    } else {
      await wipeAll();
      useApp.getState().notify('Dados salvos no dispositivo foram apagados. A sessão atual continua só na memória.', 'ok');
    }
  };
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Privacidade</div>
          <h1 className="display">Seus dados, sob seu controle</h1>
          <p className="lede">Fotografias faciais são dados pessoais sensíveis. O Aesthetic foi construído para processá-las localmente e não enviá-las a ninguém.</p>
        </div>
      </div>
      <div className="grid-2">
        <div className="stack">
          <div className="card stack" data-testid="privacy-status">
            <h3>Estado atual</h3>
            <div className="small">Fotos nesta sessão: <strong>{n}</strong> · Cenários: <strong>{scenarios.length}</strong></div>
            <div className="small">Armazenamento: <strong>{persist ? 'salvo neste dispositivo, cifrado (AES-256-GCM)' : 'somente memória (apagado ao fechar)'}</strong></div>
            <div className="small muted">Modelo de visão: local ({rt.delegate ?? 'ainda não carregado'}).</div>
            <div className="small" data-testid="privacy-consent">Consentimento: <strong>{consent.acceptedAt ? `aceito em ${new Date(consent.acceptedAt).toLocaleDateString('pt-BR')}` : 'aceito'}</strong> · idade, processamento{persist ? ' e armazenamento' : ''}. Compartilhamento: autorizado a cada envio.</div>
            <div className="small" data-testid="privacy-voice">Comunicação: <strong>{voice ? VOICE_LABEL[voice] : 'neutra (padrão)'}</strong> · <a href="#/perfil" data-testid="change-voice">alterar</a></div>
            <label className="toggle small">
              <input type="checkbox" checked={persist} onChange={(e) => void togglePersist(e.target.checked)} data-testid="toggle-persist" />
              Salvar fotos e análises neste dispositivo (consentimento separado; desligar apaga o que foi salvo)
            </label>
          </div>
          <div className="card stack">
            <h3>Excluir dados</h3>
            <p className="small muted" style={{ margin: 0 }}>Fotos individuais podem ser excluídas em “Meu rosto”. Abaixo, você apaga tudo: fotos, análises, cenários, dados cifrados e a chave de cifragem, e revoga o consentimento.</p>
            {!confirm ? (
              <button className="btn danger" onClick={() => setConfirm(true)} data-testid="delete-all">Excluir todos os meus dados</button>
            ) : (
              <div className="row">
                <button className="btn danger" onClick={() => void deleteAll()} data-testid="delete-all-confirm">Confirmar exclusão definitiva</button>
                <button className="btn ghost" onClick={() => setConfirm(false)}>Cancelar</button>
              </div>
            )}
          </div>
        </div>
        <div className="stack">
          <div className="card stack">
            <h3>Aviso de privacidade</h3>
            <PrivacyNotice compact />
          </div>
        </div>
      </div>
    </div>
  );
}

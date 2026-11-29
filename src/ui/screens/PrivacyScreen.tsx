import { useState } from 'react';
import { go } from '../../app/router';
import { useApp } from '../../app/store';
import { persistenceEnabled, saveCapture, saveScenarios, setPersistenceFlag, wipeEverything } from '../../app/persistence';
import { wipeAll } from '../../core/privacy/secureStore';
import { revokeConsent } from './ConsentGate';
import { getVisionRuntimeInfo } from '../../core/vision/faceLandmarkerService';

export function PrivacyScreen() {
  const captures = useApp((s) => s.captures);
  const scenarios = useApp((s) => s.sim.scenarios);
  const [persist, setPersist] = useState(persistenceEnabled());
  const [confirm, setConfirm] = useState(false);
  const n = Object.keys(captures).length;
  const rt = getVisionRuntimeInfo();
  const deleteAll = async () => {
    useApp.getState().clearAll();
    await wipeEverything();
    revokeConsent();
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
          <p className="lede">Fotografias faciais são dados pessoais sensíveis. O FACEFORM foi construído para processá-las localmente e não enviá-las a ninguém.</p>
        </div>
      </div>
      <div className="grid-2">
        <div className="stack">
          <div className="card stack" data-testid="privacy-status">
            <h3>Estado atual</h3>
            <div className="small">Fotos nesta sessão: <strong>{n}</strong> · Cenários: <strong>{scenarios.length}</strong></div>
            <div className="small">Armazenamento: <strong>{persist ? 'salvo neste dispositivo, cifrado (AES-256-GCM)' : 'somente memória (apagado ao fechar)'}</strong></div>
            <div className="small muted">Modelo de visão: local ({rt.delegate ?? 'ainda não carregado'}).</div>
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
          <div className="card small stack">
            <h3>Como protegemos seus dados</h3>
            <ul className="muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
              <li><strong>Processamento local:</strong> detecção, medidas, simulações e relatório rodam no seu navegador. O modelo é servido pelo próprio app.</li>
              <li><strong>Bloqueio técnico de envio:</strong> a política de segurança (CSP) do app só permite conexões com a própria origem.</li>
              <li><strong>Sem reconhecimento de identidade</strong> e sem análise de terceiros: fotos com mais de uma pessoa são recusadas e descartadas.</li>
              <li><strong>Sem treinamento:</strong> imagens nunca são usadas para treinar modelos. Não existe envio externo — qualquer integração futura exigirá consentimento explícito e separado.</li>
              <li><strong>Sem compartilhamento automático:</strong> exportações só acontecem quando você clica.</li>
            </ul>
          </div>
          <div className="card small stack">
            <h3>Seus direitos (LGPD, art. 18)</h3>
            <p className="muted" style={{ margin: 0 }}>Confirmação e acesso (as telas e o relatório mostram tudo o que foi calculado), correção (marcação manual de pontos), eliminação (exclusão acima), portabilidade (exportar JSON) e revogação do consentimento. Como nenhum dado sai do seu dispositivo, não há base de dados central do FACEFORM com suas imagens.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

# Privacidade e proteção de dados (LGPD)

## Mapa de dados

| Dado | Onde fica | Por quanto tempo | Finalidade |
|---|---|---|---|
| Fotos e quadros de câmera/vídeo | Memória do navegador | Até fechar a página ou excluir | Análise e simulação pedidas pelo usuário |
| Landmarks, medidas e relatórios | Memória do navegador | Idem | Idem |
| Fotos e análises (opcional) | IndexedDB do próprio dispositivo, **cifrados** (AES-256-GCM, chave não extraível) | Até o usuário desativar a opção ou excluir tudo | Retomar a sessão — **consentimento separado** |
| Registro do consentimento | `localStorage` (apenas `{processing, persistence, acceptedAt}`) | Até a revogação | Comprovar o consentimento |
| Idade, exposição solar, tabagismo (Future Face) | Memória | Sessão | Ajustar a projeção ilustrativa |

Não existe servidor do FACEFORM que receba imagens ou medidas.

## Bases legais e princípios

- Dado biométrico é **dado pessoal sensível** (art. 5º, II). O tratamento se baseia no **consentimento específico e destacado** do titular (art. 11, I), coletado antes de qualquer processamento.
- **Finalidade e necessidade** (art. 6º): só se processa o que a análise pedida exige. Não há reconhecimento de identidade nem análise de terceiros: imagens com mais de um rosto são recusadas e descartadas.
- **Treinamento**: imagens nunca são usadas para treinar modelos. Qualquer integração futura com serviço externo exigirá consentimento explícito e separado por envio. Essa integração não existe na versão atual.
- **Direitos do titular** (art. 18): acesso (telas e relatório), correção (marcação manual), eliminação (exclusão individual ou total), portabilidade (exportação JSON) e revogação do consentimento (tela Privacidade).
- Público: o app pede confirmação de maioridade (18+).

## Achado de auditoria: telemetria da biblioteca de visão

A biblioteca `@mediapipe/tasks-vision` cria, ao iniciar o modelo e **sem opção pública de desativação**, uma
sessão de telemetria. Ela tenta enviar estatísticas de uso (tipo de tarefa, modo de execução, contagens e
latências de inferência) a cada 60 s para `https://odml.pa.googleapis.com/v1/log`. O achado veio de um
teste E2E longo, que acusou a violação da CSP.

- A **CSP já bloqueava** o envio: nenhum dado saiu.
- Foi adicionada uma **guarda de saída de rede** (`src/app/egressGuard.ts`), instalada antes de qualquer
  biblioteca. Ela recusa localmente qualquer `fetch`, XHR ou `sendBeacon` para outra origem, então a requisição
  nem é tentada. O *logger* da biblioteca recebe a falha e desliga o próprio temporizador. O bloqueio é
  registrado de forma transparente no console (nível informativo).
- O teste `tests/e2e/egress.spec.ts` mantém o app ativo por mais de 60 s e comprova: zero requisições
  externas, nenhuma violação de CSP e a tentativa interceptada.

## Medidas técnicas (verificadas por testes)

- **CSP** no build: `connect-src 'self' blob: data:`. O navegador bloqueia envio para outras origens. Os testes E2E falham se houver qualquer requisição externa.
- **Guarda de saída de rede** (defesa em profundidade) — ver acima.
- Modelo e runtime de visão servidos pelo próprio app (sem CDN).
- Persistência cifrada. Um teste confirma que o registro gravado não contém texto claro, e outro que a exclusão total apaga o banco e a chave.
- Exportações são sempre iniciadas pelo usuário. Fotos só entram no relatório se ele marcar a opção. O HTML exportado tem CSP própria e nenhum script.
- Sem compartilhamento automático e sem analytics.

# Aesthetic (FACEFORM AI) — estrutura técnica

Versão: branch `claude/faceform-ai-pre-analysis-lv4dog`, commit `05e8ed5` (publicado em https://faceform-ai-m02.netlify.app).
Repositório: `jonfelipe-droid/Faceapp-AI`. Este documento responde ao item "Estrutura técnica" do roteiro de entrega.

## 1. Visão geral

- **Aplicação web estática**, 100% no navegador. Não há servidor de aplicação, banco remoto, API própria nem
  contas de usuário. Todo o processamento (detecção facial, análise, simulação, relatório) roda no aparelho.
- Publicada como arquivos estáticos (`dist/`) na Netlify, por HTTPS (a câmera exige HTTPS).
- Nenhum dado pessoal sai do aparelho. Verificado em teste: a guarda de saída de rede bloqueia qualquer
  requisição para outra origem, e a CSP impõe `connect-src 'self' blob: data:`.

## 2. Tecnologias

| Camada | Tecnologia | Uso |
|---|---|---|
| Interface | React 19 + TypeScript 5.9 | telas e componentes |
| Build | Vite 8 | build e servidor de desenvolvimento |
| Estado | Zustand 5 | estado global (`src/app/store.ts`) |
| Detecção facial | MediaPipe Tasks Vision 1.2 (Face Landmarker, local) | 478 pontos, pose, blendshapes |
| 3D | Three.js 0.187 | malha 3D e visualização |
| Relatório | pdfmake 0.3.14 | PDF gerado no aparelho |
| Tipografia | Inter Variable e Cormorant Garamond (pacotes `@fontsource`) | identidade visual |
| Testes | Vitest 5 (unitários), Playwright 1.63 (E2E), jsdom, fake-indexeddb | |
| Hospedagem | Netlify (site estático, `netlify.toml`) | |

Dependências de produção: 8. Nenhuma biblioteca de rastreamento ou de análise em nuvem.

## 3. Estrutura de pastas

```
src/
  App.tsx                 roteamento de telas, barra de navegação e zonas de cor
  main.tsx                ponto de entrada
  app/                    orquestração (sem interface)
    router.ts             rotas por hash (#/meu-rosto, #/analise, ...)
    store.ts              estado global (capturas, consentimento, cenários)
    pipeline.ts           imagem → detecção → análise de uma vista
    analysisRun.ts        etapas da tela "Analisando seu rosto" (progresso real)
    persistence.ts        gravação OPCIONAL e cifrada (só com consentimento)
    onboarding.ts         roteiro da entrada: inicio → perfil → consentimento
    egressGuard.ts        bloqueio local de qualquer saída de rede
    videoSweep.ts         extração de quadros de vídeo enviado
  core/                   motores puros (sem interface; testáveis)
    vision/               serviço do MediaPipe (detecção por quadro)
    capture/              pose, qualidade (17 verificações), consistência,
                          scanSession (leitura guiada: máquina de estados e VIEW_TOLERANCE)
    analysis/             análise por vista, medidas, simetria, linha do cabelo, superfície
    landmarks/            geometria dos pontos (contornos anatômicos)
    geometry/             transformações e métricas
    harmony/              motor de harmonização e recomendações
    skin/                 Skin Intelligence (análise de pele)
    simulation/           operadores de simulação, RBF, volume, calibração, diagnóstico
    aging/                modelo da Future Face
    report/               montagem do relatório e PDF
    privacy/              armazenamento cifrado (AES-GCM 256, chave não extraível)
  ui/
    screens/              uma tela por módulo (captura, análise, medidas, harmonia, simulador,
                          futuro, relatório, privacidade, entrada, consentimento)
    components/           scanner (FaceScanner), captura guiada, visualizador, ícones, marca
    render/               renderização (canvas/WebGL)
    report/               layout do relatório
    styles/global.css     identidade visual e zonas claro/técnico
  types/                  tipos compartilhados
  assets/                 imagens editoriais e ilustrações de voz

tests/
  unit/                   37 arquivos de teste de motor e regras (Vitest)
  e2e/                    testes de ponta a ponta com câmera simulada (Playwright)
  deploy/                 validação do site publicado
  fixtures/               imagens e vídeos de teste (gerados por scripts/)

scripts/                  preparação de assets, geração de fixtures e de testes
docs/                     plano, relatórios técnicos, notas de captura e privacidade
netlify.toml              publicação estática e cabeçalhos
vite.config.ts            build, CSP e configuração do ambiente de desenvolvimento
```

## 4. Arquivos que controlam cada área

| Área | Arquivos principais |
|---|---|
| **Navegação** | `src/app/router.ts` (rotas e `go()`), `src/App.tsx` (menu, zonas de cor, entrada). Rotas válidas em `ROUTES`. |
| **Entrada e personalização** | `src/app/onboarding.ts` (ordem das etapas), `src/ui/screens/Onboarding.tsx`, `src/app/voice.ts` (linguagem da interface) |
| **"Autenticação" (controle de acesso)** | Não há login. O controle é o **consentimento LGPD** em `src/ui/screens/ConsentGate.tsx`: idade (obrigatória), processamento das imagens (obrigatório), armazenamento cifrado (opcional), compartilhamento (sempre sob demanda). O registro usa a chave `faceform.consent.v1` (versão 2). Antes do aceite, nenhuma câmera abre e nenhuma foto é lida. |
| **Captura** | `src/ui/screens/CaptureScreen.tsx` (preparação e ferramentas), `src/ui/components/FaceScanner.tsx` (leitura guiada em tela cheia), `src/core/capture/scanSession.ts` (regras e `VIEW_TOLERANCE`), `src/core/capture/quality.ts` (verificações de qualidade), `src/core/capture/pose.ts` (pose e faixas de vista), `src/app/pipeline.ts` (recusa imagens sem rosto ou com mais de uma pessoa) |
| **Análise** | `src/app/pipeline.ts` → `src/core/analysis/analyzeView.ts`; medidas em `measurements.ts`; simetria em `symmetry.ts`; tela `AnalysisScreen.tsx` |
| **Simulação** | `src/core/simulation/operators.ts` (operadores), `rbf.ts` (deformação), `volume.ts`, `calibration.ts`; tela `SimulatorScreen.tsx` |
| **Future Face** | `src/core/aging/model.ts`; tela `FutureFaceScreen.tsx` |
| **Harmonização** | `src/core/harmony/engine.ts`, `catalog.ts`, `references.ts`; tela `HarmonyScreen.tsx` |
| **Relatório** | `src/core/report/buildReport.ts`, `reportPdf.ts`; tela `ReportScreen.tsx` |
| **Privacidade e persistência** | `src/core/privacy/secureStore.ts` (cifragem), `src/app/persistence.ts` (gravação só com consentimento), `src/ui/screens/PrivacyScreen.tsx` |

## 5. Privacidade e segurança (resumo técnico)

- **Sem envio:** CSP `connect-src 'self' blob: data:`; guarda local de saída de rede; teste E2E confirma zero requisições externas.
- **Gravação opcional:** sem o consentimento de armazenamento, tudo fica só na memória e some ao fechar a página.
- **Com o consentimento:** fotos e análises são cifradas com AES-GCM 256 no IndexedDB do aparelho; a chave é
  não extraível e não pode ser lida por script; apagar tudo remove a base e a chave.
- **Biometria:** as fotos são tratadas como dado biométrico sensível (LGPD art. 5º, II e art. 11), com
  autorização separada para cada finalidade.
- **Privacidade por padrão:** compartilhamento nunca é automático; o relatório pede confirmação a cada envio.

## 6. Testes e verificação

| Tipo | Comando | Resultado atual |
|---|---|---|
| Tipos | `npm run typecheck` | sem erros |
| Unitários | `npm test` | 377 testes passando |
| Build | `npm run build` | ok |
| E2E (câmera simulada) | `npm run test:e2e` | 93 testes (90 passaram no último ciclo completo; 3 da tela do celular corrigidos e reexecutados, 12/12) |
| Site publicado | `DEPLOY_URL=... npx playwright test -c playwright.deploy.config.ts` | passando |

## 7. Limites conhecidos

- O reconhecimento de perfis acima de ~80–90° depende do detector no aparelho; a leitura pode pedir para pular a vista.
- Não é dispositivo médico. As análises são estimativas e as simulações são ilustrativas.
- Não há backend: não existe sincronização entre aparelhos, recuperação de conta nem histórico na nuvem.
- Testado com câmera simulada; a validação em iPhone e Android reais está em andamento.

## 8. Como rodar

```
git clone https://github.com/jonfelipe-droid/Faceapp-AI.git
cd Faceapp-AI && git checkout claude/faceform-ai-pre-analysis-lv4dog
npm install
npm run build && npm test
npm run dev        # desenvolvimento local
```

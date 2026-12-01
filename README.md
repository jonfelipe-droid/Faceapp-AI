# FACEFORM AI

Plataforma web de **inteligência facial, harmonização e simulação estética** com processamento 100% local.
Ajuda cada pessoa a compreender suas características faciais e explorar possibilidades de harmonização
preservando a identidade, sem impor um padrão universal de beleza.

> Não é dispositivo médico. As análises são estimativas e as simulações são ilustrativas.
> Procedimentos exigem avaliação presencial por profissional habilitado.

## O que o app faz

| Módulo | Funções |
|---|---|
| **Meu rosto** (captura) | Envio de fotos com atribuição automática da vista pela pose; câmera frontal guiada (5 vistas) com captura automática quando pose, luz, nitidez e expressão ficam estáveis; varredura girando a cabeça (melhor quadro por vista); envio de vídeo; marcação manual de perfil; controle de qualidade (rosto único, resolução, enquadramento, pose, luz, luz lateral, nitidez, expressão, perspectiva); consistência entre ângulos. |
| **Análise** | 13 camadas independentes com opacidade (eixo de simetria ótimo, terços, horizontais/quintos, pontos, distâncias, simetria, malha, mandíbula, nariz, malar, regiões, linha do cabelo, mapa de pele); zoom/pinça/arrasto; seleção de pontos com coordenadas e incerteza; original × análise; comparação de ângulos; simetria decomposta; Skin Intelligence; malha 3D (Three.js). |
| **Proporções** | ~30 medidas com **proveniência** (observada / estimada / manual / indisponível), incerteza, confiança, estimativa em mm (escala pela íris), faixa de referência e explicação. |
| **Harmonização** | Motor que avalia cada alternativa **por simulação sobre o rosto inteiro**, com custo de identidade e invasividade; categorias (baixo impacto, não invasivo, minimamente invasivo, cirúrgico, dermatológico, sem intervenção); mapa de dependências entre regiões. Sem doses, sem índice de beleza. |
| **Simulador** | 11 procedimentos geométricos + pele, com controles próprios; deformação RBF ancorada em landmarks (WebGL2, fallback Canvas 2D); antes/depois, divisão, lado a lado, 3D; desfazer/refazer/restaurar; cenários e comparação; efeitos nas medidas ao vivo. |
| **Future Face** | Projeção ilustrativa +5 a +20 anos; modo natural e comparação de estratégias hipotéticas. |
| **Relatório** | Relatório individual; impressão/PDF; exportação HTML autocontida (fotos opcionais) e JSON. |
| **Privacidade** | Consentimento LGPD; persistência cifrada opcional (AES-256-GCM, chave não extraível); exclusão total; CSP que bloqueia envio externo. |

## Executar

Requisitos: Node 20+.

```bash
npm install
npm run dev          # http://localhost:5173 (copia o runtime WASM e verifica o modelo antes)
npm run build        # build de produção em dist/ (CSP aplicada)
npm run preview      # serve dist/ em http://localhost:4173
```

A câmera exige **HTTPS ou localhost**. Para testar no celular, sirva `dist/` por HTTPS
(qualquer hospedagem estática serve: o app usa caminhos relativos e roteamento por hash).

## Testes

```bash
npm test             # unitários e de integração (Vitest) — baixa fixtures e as gera com o detector real
npm run test:e2e     # ponta a ponta no Chromium (Playwright) contra o build de produção
npm run test:all     # tipagem + unitários + build + E2E
```

As fixtures (imagens de teste oficiais do MediaPipe, com landmarks de referência) são baixadas sob demanda
com verificação SHA-256 e **não são versionadas**. `scripts/generate-fixtures.mjs` roda o detector real no
Chromium para gerar landmarks, vistas sintéticas com rotação conhecida e o vídeo da câmera simulada.

## Tecnologias

React 19 · TypeScript (strict) · Vite 8 · Zustand · MediaPipe Tasks Vision (Face Landmarker, WASM local) ·
Three.js · WebGL2 (shaders próprios) · Canvas 2D · WebCrypto + IndexedDB · Vitest · Playwright · Fontsource.
Nenhum serviço pago ou API externa.

## Estrutura

```
src/core/      lógica pura e testável (sem React)
  vision/      serviço MediaPipe + TTA (incerteza por ponto)
  capture/     pose, qualidade, consistência entre ângulos
  analysis/    referencial facial, medidas com proveniência, simetria, superfície, linha do cabelo
  harmony/     faixas de referência, catálogo de alternativas, dependências, motor
  simulation/  RBF Wendland, operadores anatômicos, deformação 2D/3D
  skin/        Skin Intelligence
  aging/       Future Face
  report/      relatório HTML/JSON
  privacy/     armazenamento cifrado
src/app/       estado, pipeline de captura, persistência, E/S de imagem
src/ui/        telas, componentes, renderizadores (overlays, WebGL, 3D)
tests/unit     Vitest   ·   tests/e2e   Playwright   ·   scripts/   assets e fixtures
docs/          plano, metodologia, privacidade, relatório de testes
```

Situação dos testes (última execução completa): tipagem ✓ · 338/338 unitários ✓ · build ✓ · 56/56 E2E ✓.

Documentação: [`docs/PLANO_EXECUCAO.md`](docs/PLANO_EXECUCAO.md) · [`docs/PRIVACIDADE.md`](docs/PRIVACIDADE.md) ·
[`docs/METODOLOGIA.md`](docs/METODOLOGIA.md) · [`docs/RELATORIO_TESTES.md`](docs/RELATORIO_TESTES.md)

**Missão de Engenharia 02** (calibração anatômica, motores de deformação, réguas estáveis no celular): relatório em
[`docs/missao-02/RELATORIO_TECNICO.md`](docs/missao-02/RELATORIO_TECNICO.md) e fases A–F em `docs/missao-02/`.
**Tela inicial:** a primeira tela é uma apresentação animada de 6 passos (capture → meça → analise → entenda → simule → leve com você), com o consentimento logo abaixo; ela fica disponível depois em *Como funciona* (menu lateral no desktop, botão no topo no celular), rota `#/como-funciona`. Código em `src/ui/components/HowItWorks.tsx` e `src/ui/components/howItWorks/` (SVG + CSS, sem imagens nem rede; respeita *reduzir movimento*).
**Publicado em:** https://faceform-ai-m02.netlify.app (validação do link: `DEPLOY_URL=<url> npx playwright test -c playwright.deploy.config.ts`).
**Modo de diagnóstico (desenvolvimento):** abra o app com `?diag=1` (ex.: `/?diag=1#/simulador`) para ver landmarks, âncoras, controles,
vetores, raios e malhas, métricas por operador e exportar um JSON **sem fotos**. Desativado por padrão.
"100%" nos controles é o limite superior da faixa de simulação definida — não são milímetros e não há validação clínica.

## Licenças de terceiros

Modelo `face_landmarker.task` e malha canônica: MediaPipe (Apache License 2.0, Google LLC).

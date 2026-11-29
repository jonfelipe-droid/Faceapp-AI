# FACEFORM AI — Pré-análise e Plano de Execução

Data da pré-análise: 2026-11-29

## 1. Pré-análise do ambiente

| Item | Resultado |
|---|---|
| Repositório | Vazio (sem commits locais nem remotos). Projeto greenfield — nada a preservar. |
| Toolchain | Node 22, npm 10, pnpm/yarn disponíveis, Python 3.13 (numpy, PIL), ffmpeg |
| Navegador de teste | Chromium + Playwright 1.63 pré-instalados |
| Rede | Registro npm OK; `storage.googleapis.com` (modelos e assets MediaPipe) OK; GitHub raw OK. Bancos de imagens públicos (Unsplash, Wikimedia) bloqueados. |
| Modelo facial | `face_landmarker.task` (float16, 3,7 MB) baixável → será **servido pelo próprio app** (sem CDN, sem envio externo). |
| Malha canônica | `canonical_face_model.obj` (468 vértices, 898 triângulos) baixável → usada para triangulação e mapa de simetria. |
| Fixtures de teste | Imagens de teste oficiais do MediaPipe, incluindo `portrait.jpg` **com landmarks de referência (golden)**, imagem com 2 pessoas e imagem com oclusão. Não há fotos reais oblíquas/perfil → vistas sintéticas com rotação conhecida serão geradas por renderização 3D. |

## 2. Decisões de tecnologia

| Camada | Escolha | Justificativa |
|---|---|---|
| UI | React 19 + TypeScript (strict) + Vite | Pedido pelo briefing; ecossistema maduro; build estático (PWA-ready). |
| Estado | Zustand | Leve, sem boilerplate; fácil de testar fora do React. |
| Visão computacional | `@mediapipe/tasks-vision` Face Landmarker | 478 landmarks 3D, 52 blendshapes (expressão) e matriz de transformação facial (pose da cabeça), 100% local (WASM). |
| 3D | Three.js | Malha facial texturizada com profundidade estimada; comparação frontal/lateral. |
| Simulação | WebGL2 próprio (malha de deformação + shaders de pele) com fallback Canvas 2D | Controle total do pipeline; deformação geométrica exata, sem filtros genéricos. |
| Testes | Vitest (unidade/integração), Playwright (E2E com Chromium real, câmera simulada via arquivo Y4M) | Testes reais com o mesmo modelo usado em produção. |
| Fontes | `@fontsource` (empacotadas localmente) | Sem chamadas a Google Fonts — coerente com CSP restritiva. |

Nenhum serviço pago ou API externa. A CSP (`connect-src 'self' blob: data:`) impede tecnicamente o envio de dados a terceiros.

## 3. Arquitetura

```
src/
  core/                 ← lógica pura, sem React, 100% testável em Node
    geometry/           vetores, matrizes, Procrustes, polígonos
    landmarks/          mapa anatômico de índices, regiões, pares simétricos, triangulação
    vision/             serviço MediaPipe (IMAGE/VIDEO), TTA (aumentação em teste) p/ incerteza
    capture/            pose, qualidade (luz, foco, distância, expressão), classificação de vistas,
                        seleção de melhores quadros, consistência entre ângulos
    analysis/           referencial facial, medições com PROVENIÊNCIA, proporções, contorno,
                        simetria decomposta, perfil, linha do cabelo
    harmony/            faixas de referência, mapa de dependências, catálogo de procedimentos,
                        motor de oportunidades baseado em simulação
    simulation/         interpolação RBF (Wendland), operadores anatômicos 3D→2D, histórico, cenários
    skin/               espaço de cor Lab, filtros, máscaras, análise por zona
    aging/              modelo temporal ilustrativo + estratégias
    report/             construção e exportação do relatório
    privacy/            consentimento, armazenamento cifrado (AES-GCM, chave não extraível)
  ui/                   telas, componentes, renderizadores (Canvas/WebGL/Three.js)
tests/unit, tests/e2e, scripts/ (assets, fixtures sintéticas)
```

### 3.1 Princípio de proveniência (regra central de honestidade)

Toda medida carrega:

- `observed` — calculada diretamente de coordenadas 2D detectadas numa vista válida para aquela medida;
- `estimated` — depende de profundidade inferida pelo modelo, correção de pose, escala por íris ou heurística de imagem;
- `manual` — ponto marcado/ajustado pelo usuário;
- `unavailable` — não mensurável com confiabilidade (com o motivo explícito).

Além disso: confiança 0–1, incerteza (desvio entre aumentações de teste), vista de origem e índices usados. Medidas comprometidas por pose, expressão, foco ou iluminação são rebaixadas ou marcadas indisponíveis — **nunca inventadas**.

Limitação estrutural conhecida: a malha do MediaPipe termina antes da linha do cabelo. O terço superior usa (a) detecção heurística da transição pele→cabelo (`estimated`) ou (b) marcação manual (`manual`); sem isso fica `unavailable`.

### 3.2 Precisão

- **TTA** (original, espelhada com remapeamento simétrico, escalas e pequenas rotações): média robusta dos landmarks e desvio → incerteza por medida.
- Pose por matriz de transformação facial, conferida por estimativa geométrica independente.
- Validação contra landmarks golden oficiais do MediaPipe e vistas sintéticas com rotação conhecida.
- Alerta de distorção de perspectiva (selfie muito próxima amplia o nariz).

### 3.3 Simulação geométrica

- Cada procedimento é um **operador** com deslocamentos 3D no referencial da face (lateral, vertical, profundidade) aplicados a landmarks específicos + âncoras fixas que preservam a identidade (olhos, etc.).
- O deslocamento é projetado em cada vista pela rotação da cabeça: o mesmo operador produz efeito coerente no frontal e no perfil.
- Campo de deformação: interpolação RBF com núcleo de suporte compacto (Wendland C2) — exata nos pontos de controle, suave, local.
- Garantias testadas: jacobiano positivo (sem dobras), deslocamento nulo fora da região de influência, limite de magnitude.
- Volume em 2D é percebido por luz/sombra → camada de sombreamento regional, rotulada como ilustrativa.
- Pele: separação de frequências restrita a máscaras anatômicas (exclui olhos, sobrancelhas, lábios, narinas); preserva estrutura. Métricas de pele recalculadas sobre o resultado simulado.

### 3.4 Motor de harmonização (não é tabela de regras)

1. Medidas → desvios normalizados em **faixas** de referência (com notas de variação étnica, sexo e idade), ponderados pela confiança.
2. Para cada candidato (operador), simula-se o efeito sobre **todos** os landmarks e recalculam-se **todas** as medidas → ganho global de equilíbrio, efeitos em regiões dependentes, **custo de identidade** (distância de Procrustes) e penalidade de invasividade.
3. Busca da menor intensidade que entrega a maior parte do ganho (viés conservador).
4. Sem ganho líquido ou confiança insuficiente → "não precisa de intervenção" / "preservar".
5. Saída: característica observada, por que influencia, alternativas por categoria, regiões afetadas, benefícios, limitações, confiança, necessidade de avaliação profissional. Sem doses, volumes ou unidades. Sem índice de beleza.

## 4. Riscos técnicos e mitigação

| Risco | Mitigação |
|---|---|
| MediaPipe falha em perfil puro (~90°) | Tentativa automática; se falhar, anotação manual guiada de pontos de perfil (proveniência `manual`). |
| Linha do cabelo fora da malha | Detecção heurística + ajuste manual; senão `unavailable`. |
| Ângulo mandibular / pescoço fora da malha | Medidas frontais rotuladas como estimativas; cervicomental só com marcação manual de perfil. |
| Iluminação afeta pele e sulcos | Métricas com confiança dependente de iluminação; alerta de luz lateral. |
| WebGL indisponível | Fallback Canvas 2D. |
| iOS Safari: câmera exige HTTPS e gesto do usuário | Mensagens de erro específicas; `playsinline`; testes de permissão. |
| Ausência de fotos multiângulo reais para teste | Vistas sintéticas renderizadas com yaw conhecido (ground truth). |
| Licença/privacidade de fotos de teste | Fixtures baixadas sob demanda com checksum, não versionadas. |

## 5. Ordem de execução (checkpoints = commits)

1. Plano (este documento).
2. Base do projeto + MediaPipe local + CSP + infraestrutura de testes.
3. Núcleo de análise com testes unitários; validação contra golden.
4. Estúdio de captura.
5. Visualizador com camadas; telas Análise e Proporções; 3D.
6. Simulador.
7. Motor de harmonização + dependências.
8. Skin Intelligence + Future Face.
9. Relatório + privacidade.
10. E2E, responsividade, desempenho, correções, auditoria independente, relatório final de testes.

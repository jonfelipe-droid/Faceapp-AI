# Relatório de testes e auditoria — FACEFORM AI

Ambiente: Linux, Node 22, Chromium (Playwright 1.63) headless com WebGL por software (SwiftShader).
Todos os resultados abaixo vêm de execuções reais (tipagem, Vitest, build e Playwright, todos com saída 0 em 2026-11-30). Nenhum resultado foi simulado.

## Resumo

| Etapa | Resultado |
|---|---|
| Tipagem (TypeScript strict) | Aprovada (sem erros) |
| Testes unitários/integração (Vitest) | **338/338 aprovados** (13 arquivos; 91 antes da Missão 02) |
| Build de produção (CSP aplicada) | Aprovado |
| Testes ponta a ponta (Playwright, build de produção) | **56/56 aprovados** (10,5 min; 36 antes da Missão 02), com zero erros de console e zero requisições externas |

> A Missão de Engenharia 02 acrescentou testes de calibração, operadores, progressão 0/25/50/75/100% (pixels e geometria), réguas com toque real e modo de diagnóstico; detalhes em `docs/missao-02/RELATORIO_TECNICO.md`.

Fixtures: imagens de teste oficiais do MediaPipe (inclusive com landmarks de referência), vistas sintéticas
com rotação conhecida e um vídeo Y4M de varredura de cabeça para a câmera simulada. Todas são geradas
com o detector real.

## O que é testado

### Unitários e integração (Vitest, Node)
- **Geometria**: Euler↔rotação, extração de rotação 4×4, polígonos, desfoque, Lab, mapa espelho da malha (involução e reflexo), triangulação.
- **Pose**: sinal e monotonicidade do giro com rotações conhecidas (±20/45/60°), erro < 12°; concordância da estimativa geométrica; classificação de vistas; rejeição de ângulos intermediários.
- **Qualidade**: foto boa é mensurável; duas pessoas são recusadas; desfoque e foto escura são reprovados; sorriso bloqueia só as regiões afetadas.
- **Medidas**: proveniência, incerteza e confiança presentes; valores plausíveis; mm sempre como estimativa; perfil estimado com confiança ≤ 0,3; cervicomentoniano nunca inventado; sorriso → indisponível com motivo; foto com duas pessoas → nenhuma medida; vista oblíqua não gera medidas frontais; terço superior indisponível/manual; **invariância** a rotação, escala e translação.
- **Simetria**: rosto simetrizado ≈ 0; alteração localizada afeta só a região; expressão e luz lateral sinalizadas.
- **Consistência entre ângulos**: proporção vertical invariante ao giro; detecção de incompatibilidade; invariância a rotação no plano.
- **Simulação**: RBF exata e local; **cada parâmetro de cada procedimento no extremo** sem dobras (jacobiano > 0,35), sem trava de segurança, olhos imóveis, deslocamento ≤ 0,16 DIP e efeito real; combinação máxima injetiva; direções anatômicas; projeção 3D→2D na vista oblíqua; exclusão de pontos ocultos; perfil estimado coerente após deformação 3D.
- **Harmonização**: rosto sem desvios → nenhuma sugestão; queixo retraído → mento em 1º lugar; desvio nasal moderado **não** gera cirurgia; nariz claramente largo → rinoplastia, e rinomodelação nunca para reduzir; nenhum texto com doses; expressão não gera sugestões; determinismo.
- **Pele**: máscara exclui olhos, lábios e narinas; manchas injetadas detectadas nas posições exatas (≥ 9/10); ruído aumenta a textura; vermelhidão aumenta o indicador **sem** criar manchas; linhas na testa aumentam o índice da testa; manchas circulares **não** aumentam linhas; sem diagnóstico; resolução insuficiente → indisponível.
- **Future Face**: +20 anos sem dobras; tendências monotônicas e na direção esperada; estratégia conservadora altera só a pele; avisos.
- **Relatório**: HTML sem scripts e sem recursos externos, com CSP própria; escape contra injeção; fotos só quando escolhidas; JSON com proveniência.
- **Privacidade**: cifra/decifra; registro gravado sem texto claro; exclusão total apaga dados e chave.

### Ponta a ponta (Playwright, Chromium real, build com CSP)
Todo teste E2E falha se houver **qualquer erro de console, erro de página ou requisição externa**.
- Consentimento obrigatório; upload → detecção 478 pontos com TTA ≥ 4 passagens; atribuição automática de vista; camadas desenham e cada camada liga e desliga de forma independente.
- **Alinhamento**: o landmark exato é selecionável pela coordenada calculada após zoom e arrasto, e o pixel desenhado fica sob ela.
- Recusa de foto com duas pessoas (nenhum dado mantido); vista oblíqua atribuída pela pose; proporções com proveniência (sorriso → indisponível); harmonização com as 6 categorias e o mapa interativo; todas as telas sem erros.
- **Simulador**: alteração real, local (metade superior intacta ao mexer no queixo) e reversível (desfazer/refazer/restaurar exatos); **todos os 16 controles** alteram a imagem; cenários e comparação; modos antes/depois/divisão/lado a lado/3D; comparação de indicadores de pele (tom mais uniforme); máximo combinado; fallback Canvas 2D.
- **Future Face**: horizontes progressivos; estratégias (2 ou 3 painéis); fatores alteram a projeção.
- **Relatório**: HTML/JSON exportados e validados; impressão.
- **Privacidade**: persistência cifrada restaura após recarregar; sem consentimento nada é gravado; ligar/desligar persistência; exclusão total volta ao consentimento e apaga o banco.
- **Câmera simulada** (vídeo Y4M): captura guiada automática por estabilidade com imagem **não espelhada**; varredura com 4 vistas, todas mensuráveis; vídeo enviado → 3+ vistas; permissão negada e câmera ausente com mensagens específicas.
- **Auditoria de controles**: ângulo intermediário → decisão manual; upload forçado em vista incompatível → reprovado e sem medidas; exclusão individual; **perfil sem detecção → marcação manual → 5 medidas de perfil com proveniência manual** (inclui cervicomentoniano); comparar ângulos; opacidade; ajuste da linha do cabelo → terço superior “manual”; card de harmonização com os 7 campos e pré-visualização no simulador (caso de controle); carregar/excluir cenário e vista oblíqua no simulador.
- **Responsividade** em 375×667, 390×844, 412×915, 768×1024 e 1440×900, nas 8 telas: sem rolagem horizontal, sem elementos cortados (critério validado por teste de mutação), navegação adequada, alvos de toque ≥ 44 px.
- **Saída de rede**: app ativo por mais de 60 s com o modelo carregado → zero requisições externas, nenhuma violação de CSP, tentativa de telemetria da biblioteca interceptada localmente.
- **Desempenho**: ver abaixo.

## Desempenho medido

Medido em `tests/e2e/performance.spec.ts` (Chromium headless, WebGL por software, sem GPU real):

| Métrica | Valor |
|---|---|
| Envio da foto → análise completa (1ª carga: compila WASM, carrega o modelo, 5 passagens TTA, qualidade, medidas, simetria, harmonização, pele) | 10.2 s |
| Recalcular harmonização (simulação de todos os candidatos) + Skin Intelligence | 303 ms |
| Renderização do simulador por ajuste de controle (WebGL2) | 4, 3, 7, 2 ms |
| Precisão dos landmarks vs. referência oficial do MediaPipe | erro médio 1,51 px (NME 0,013) |
| Incerteza média por ponto (TTA), foto frontal de teste | ±0,8 px |

Dispositivos com GPU real tendem a ser mais rápidos; celulares de entrada podem levar alguns segundos a mais na primeira análise.

## Bugs encontrados e corrigidos (todos por testes ou inspeção, nesta sessão)

| # | Problema | Como foi encontrado | Correção |
|---|---|---|---|
| 1 | Mapa espelho do contorno da íris invertido (incerteza de ~9 px) | Incerteza do TTA | Mapeamento +x ↔ −x; incerteza < 1,1 px |
| 2 | Expressão binária bloqueava medidas não afetadas (ex.: largura bizigomática com sorriso) | Inspeção de valores nas fixtures | Sensibilidade graduada por região |
| 3 | Confiança ~0 em medidas de perfil (pose comparada com 0° em vez de ±90°) | Inspeção de valores | Fator de pose relativo à vista-alvo |
| 4 | Incerteza relativa explodia em medidas cujo ideal é ~0 | Inspeção de valores | Tolerância absoluta |
| 5 | Hipótese de profundidade comprimida 1,5× | Comparação com a malha canônica | Refutada; escala 1,0 (fator só no gerador sintético) |
| 6 | Sugestão de preenchimento labial a partir de ângulo distorcido por sorriso | Revisão da saída do motor | Medidas herdam sensibilidade de todas as regiões usadas |
| 7 | Detector de pele cego para manchas, linhas e vermelhidão (excluídas pelo modelo de cor) | Testes de injeção sintética | Exclusão só de regiões grandes |
| 8 | Banda passa-faixa larga demais para linhas finas | Teste de injeção | Cristas da Hessiana em 2 escalas |
| 9 | Vermelhidão criava falsas manchas | Teste de especificidade | Exclusão por a* |
| 10 | Análise de pele lenta (1,3 s) | Medição | Recorte do rosto + tabela sRGB (0,25 s) |
| 11 | Dobra da malha na rotação negativa da ponta nasal | Teste de jacobiano | Magnitudes coerentes ao longo da columela |
| 12 | Envelhecimento movia a pálpebra superior | Teste de âncoras | Contorno ocular completo ancorado |
| 13 | Rótulos de vista 3D invertidos | Revisão contra a calibração | Corrigidos |
| 14 | Elementos interativos aninhados; palco com role inadequado | Revisão de acessibilidade | Estrutura corrigida |
| 15 | Cartão de ponto cobria o ponto; toast interceptava cliques | E2E de alinhamento | Cartão na metade oposta; toast sem captura de clique |
| 16 | **Condição de corrida apagava dados cifrados durante a restauração** | E2E de persistência | Fases ocioso → restaurando → pronto |
| 17 | Foto da câmera ≠ quadro analisado (frontal reprovada, oblíqua perdida) | E2E de varredura | Quadro congelado antes da detecção + fallback de rastreamento |
| 18 | Timestamps de vídeo não monotônicos entre câmera e vídeo enviado | Revisão de código | Garantia no serviço |
| 19 | Celular: 2 itens de navegação ocultos; controles quebrando linha; simulador tirava a foto de vista; tabelas transbordando | Inspeção de capturas | Rótulos curtos, rolagem horizontal, visualizador fixo, `minmax(0,1fr)` |
| 20 | **Teste de responsividade com falso positivo** (emulação móvel alarga o viewport) | Teste de mutação | Comparação com a largura real do aparelho |
| 21 | StrictMode descartava o contexto WebGL | Revisão | Criação e liberação no mesmo efeito |
| 22 | Relatório exibia chaves internas de proveniência; rosto pequeno no visualizador; quebra da marca; costura do gradiente | Inspeção visual | Corrigidos |
| 23 | Anotador de perfil abria fora da área visível | E2E de auditoria | Rola para a vista ao abrir |
| 24 | **Biblioteca MediaPipe tenta enviar telemetria a cada 60 s** para `odml.pa.googleapis.com` (bloqueada pela CSP) | E2E longo (guarda de console/rede) | Guarda de saída de rede: a requisição nem é tentada; teste de >60 s dedicado |
| 25 | **Falha de página ao salvar a marcação de perfil**: `scrollIntoView()` retorna Promise no Chromium recente e o efeito a devolvia como limpeza ao React | E2E de auditoria (stack com sourcemap) | Efeitos com corpo em bloco; varredura do padrão no código |

## Auditoria independente (checklist do briefing)

| Critério | Evidência |
|---|---|
| Todos os botões funcionam | E2E de fluxo, simulador e auditoria exercitam cada controle das 8 telas |
| Todos os controles produzem alterações reais | Diferença de pixels medida para cada um dos 16 controles do simulador, camadas, opacidade, horizontes e fatores |
| Simulações não deformam arbitrariamente | Jacobiano > 0,35 em cada parâmetro e combinação; âncoras imóveis; deslocamento limitado; localidade verificada em E2E |
| Pontos acompanham as imagens | Seleção do landmark exato após zoom e arrasto; pixel desenhado sob a coordenada |
| O sistema não inventa medidas | Indisponível com motivo (sorriso, qualidade, vista, pontos ausentes, pescoço) |
| Limitações informadas | Proveniência, avisos “ilustrativo”, notas de faixa, disclaimers do Future Face e do relatório |
| Sem erros críticos no console | Todos os E2E falham diante de qualquer erro de console ou de página |
| Experiência mobile utilizável | 5 tamanhos × 8 telas; correções 19–20 |
| Privacidade | Zero requisições externas em todos os E2E (inclusive >60 s com o modelo ativo); telemetria de terceiros neutralizada; persistência cifrada e exclusão verificadas |

## Entrega

### Funcionalidades concluídas e comprovadas por testes
Captura (upload com atribuição por pose, câmera guiada com captura automática, varredura girando a cabeça,
vídeo enviado, marcação manual de perfil, controle de qualidade, consistência entre ângulos) · Análise em 13
camadas com zoom, seleção de pontos e 3D · ~30 medidas com proveniência, incerteza, confiança e mm estimados ·
Simetria decomposta · Motor de harmonização por simulação com mapa de dependências · Simulador com 11
procedimentos geométricos e 5 controles de pele, 5 modos de comparação, histórico e cenários · Skin
Intelligence · Future Face (natural e estratégias) · Relatório HTML/JSON/impressão · Consentimento LGPD,
persistência cifrada opcional, exclusão total, CSP e guarda de saída de rede.

### Funcionalidades ilustrativas (declaradas na interface)
Efeitos de volume vistos de frente (sombreamento), pele simulada e Future Face. As medidas de perfil vindas da
foto frontal usam profundidade inferida.

### O que dependeria de modelos ou serviços externos (não incluído, por escolha ou limitação)
- **Volume real e medidas 3D precisas**: exigiriam sensor de profundidade (ex.: câmera TrueDepth) ou
  reconstrução multivista densa. Hoje a profundidade é inferida pelo modelo.
- **Linha do cabelo e pescoço automáticos**: um modelo local de segmentação de cabelo ou de pose
  cervical tornaria automáticos o terço superior e o ângulo cervicomentoniano (hoje: estimativa heurística ou marcação manual).
- **Simulação fotorrealista generativa**: exigiria modelos generativos pesados (provavelmente em servidor, com
  consentimento separado). Foi deliberadamente evitada para preservar privacidade e identidade.
- **Classificação de lesões de pele**: deliberadamente **não** implementada (sem diagnóstico por foto).
- **Faixas de referência validadas por população**: exigiriam estudos clínicos. Hoje são faixas da literatura
  com pesos moderados.
- **PWA offline e app nativo**: o manifesto já existe; faltam service worker e empacotamento (ex.: Capacitor).

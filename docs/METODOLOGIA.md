# Metodologia técnica do FACEFORM AI

Este documento registra como cada número é produzido, as calibrações feitas com evidência e os limites conhecidos.

## 1. Detecção facial e precisão

- **Modelo**: MediaPipe Face Landmarker (float16, 478 pontos 3D, 52 blendshapes e matriz de transformação facial), executado em WebAssembly no navegador, com o modelo servido pelo próprio app.
- **Validação contra referência oficial**: na imagem `portrait.jpg`, o pipeline reproduz os landmarks de referência do MediaPipe (`portrait_expected_face_landmarks.pbtxt`) com **erro médio de 1,51 px**. Isso equivale a 1,3% da distância intercantal externa (NME 0,013).
- **TTA (aumentação em teste)**: são 5 passagens (original, espelhada com remapeamento simétrico, ±4° de rotação e margem de 15%), combinadas por mediana. A **incerteza por ponto** é o desvio-padrão radial entre as passagens; passagens divergentes (>8% da escala do rosto) são descartadas.
- **Mapa espelho**: é derivado da malha canônica (simetria exata, erro 0,0 cm). O contorno da íris foi calibrado empiricamente. O primeiro mapeamento produziu incerteza de ~9 px nos pontos horizontais da íris; o corrigido (+x de uma íris ↔ −x da outra) ficou abaixo de 1,1 px.

## 2. Pose da cabeça

- A fonte é a matriz de transformação facial (Procrustes da malha canônica), com a decomposição R = Ry·Rx·Rz.
- **Convenção calibrada com vistas sintéticas de rotação conhecida**: o yaw do FACEFORM é positivo quando o rosto mostra o lado **esquerdo** da pessoa. A matriz do MediaPipe usa o sinal oposto nos três eixos. Os testes verificam sinal e monotonicidade para ±20°, ±45° e ±60°, com erro inferior a 12°.
- Uma estimativa geométrica independente (ponta nasal entre os contornos zigomáticos) serve de verificação de sinal e de fallback.
- Janelas de vista: frontal |yaw| ≤ 8°; oblíquas 28–58°; perfis ≥ 60°. O detector costuma falhar perto de 90°, e nesse caso existe a **marcação manual de perfil**.

## 3. Profundidade inferida

A profundidade relativa dos landmarks foi comparada com a malha canônica anatômica. Ponta nasal→zígio mede 1,55–1,72 DIP nos rostos detectados e 1,57 DIP na malha canônica: **não há compressão**, e a escala usada é 1,0. A compressão aparente de ~1,5× observada ao re-detectar renderizações sintéticas é um artefato do teste (malha sem orelhas ou cabelo, projeção ortográfica). Por isso, só o gerador de fixtures aplica esse fator.

## 4. Referencial facial e medidas

- **Eixo central**: é o eixo de reflexão por mínimos quadrados sobre 32 pares bilaterais estáveis, e não a linha do nariz (que pode ter desvio natural).
- **Distâncias** verticais e horizontais são projeções nesse referencial, o que dá invariância a rotação, escala e translação (testado).
- **Proveniência**: `observed` = coordenada 2D numa vista válida; `estimated` = profundidade inferida, escala pela íris, heurística de imagem ou ponto estimado; `manual` = marcado pelo usuário; `unavailable` = sem condição de medir, com o motivo.
- **Confiança** = base(proveniência) × fator de expressão das regiões usadas × pose (relativa ao ângulo-alvo da vista e à sensibilidade da medida) × nitidez × incerteza relativa.
- **Expressão**: os blendshapes geram alertas graduados por região (ex.: sorriso torna os lábios inviáveis, reduz a bochecha em 60% e quase não afeta a largura bizigomática). Uma medida herda a sensibilidade de **todas** as regiões cujos pontos usa.
- **mm**: a escala vem do diâmetro horizontal visível da íris (11,7 mm), sempre como estimativa (≥ ±4,5%).
- **Linha do cabelo**: a malha termina antes dela. É estimada pela transição de cor pele→cabelo em 3 colunas que precisam concordar; sem transição clara fica indisponível, e o usuário pode marcá-la.

## 5. Simetria decomposta

- A medida é a média da distância entre cada ponto refletido e seu par, em % da DIP, por região.
- **Componente de pose** = bruto − frontalizado (rotação removida com a profundidade inferida).
- **Expressão**: blendshapes assimétricos são sinalizados. **Iluminação**: luz lateral (razão L/R < 0,86) é sinalizada nas regiões de contorno.
- O piso de ruído é subtraído em quadratura. Contornos sob giro maior que 3° têm o veredito rebaixado um nível, por escolha conservadora (a silhueta lateral muda com o ângulo).
- Os vereditos não classificam assimetria natural como problema.

## 6. Simulação

- **Operadores**: deslocamentos 3D (lateral, vertical, projeção em DIP) em landmarks específicos, com âncoras de identidade (contorno ocular completo etc.).
- **Interpolação**: RBF Wendland C2 (positiva-definida, suporte compacto), resolvida por Cholesky. É exata nos controles e nula fora do raio.
- **Projeção por vista**: o deslocamento 3D é rotacionado pela pose daquela vista. Pontos ocultos (normal de vértice voltada para trás) são excluídos.
- **Garantias testadas**: jacobiano > 0,35 (sem dobras) para cada parâmetro no extremo; trava de segurança na combinação; âncoras imóveis; deslocamento máximo menor que 0,16 DIP; direções anatômicas corretas.
- **Renderização**: malha densa deslocada com a textura amostrada nas coordenadas originais (preserva os pixels da pessoa). A pele usa separação de frequências restrita a máscaras anatômicas. O volume em 2D é representado por sombreamento regional, rotulado como **ilustrativo**.

## 7. Motor de harmonização

1. Calcula o equilíbrio de base `B0 = Σ peso·confiança·desvio²`, considerando apenas medidas com faixa-alvo. O desvio é zero dentro da faixa.
2. Para cada operador e parâmetro, testa as intensidades {25, 50, 75, 100%}: deforma a malha 3D, recalcula **todas** as medidas (frontais, perfil estimado, perfis reais) e as métricas de superfície (pelos acoplamentos documentados).
3. Benefício líquido = ΔB − 3·custo de identidade (deslocamento médio da malha em DIP) − invasividade (minimamente invasivo 0,01; cirúrgico 0,04).
4. Escolhe a **menor** intensidade que alcança ≥ 75% do ganho máximo. Sugere apenas se o benefício líquido for ≥ 0,015, o ganho ≥ 0,02 e a confiança ≥ 0,25.
5. Validação com casos de controle: um queixo retraído artificialmente faz o mento aparecer em 1º lugar. Um nariz alargado de forma moderada (1,50) **não** gera sugestão de cirurgia; um alargamento claro (1,66) gera rinoplastia na categoria cirúrgica, e a rinomodelação nunca é sugerida para reduzir largura. Medidas comprometidas por sorriso não geram sugestões.

Faixas: Farkas (1994), Powell & Humphreys (1984), Naini (2011), Legan & Burstone (1980), Ricketts (1968), Goode. Elas são usadas como **faixas** com peso moderado e notas de variação étnica, de sexo e de idade.

## 8. Skin Intelligence

As escalas dos filtros são proporcionais à DIP. Filtros passa-banda removem o sombreamento da forma, e a máscara de pele é anatômica, excluindo por cor apenas **regiões grandes** (cabelo, óculos).

| Indicador | Método |
|---|---|
| Manchas | Componentes escuros em banda média, excluindo escurecimento explicado por a* (vermelhidão) |
| Linhas | Cristas da Hessiana em 2 escalas (específico: manchas circulares não pontuam) |
| Textura e poros | Alta frequência; exigem resolução mínima, senão ficam indisponíveis |
| Vermelhidão | a* acima da mediana da própria pele |
| Tom | Mosqueamento de luminância e croma em banda média |

Os testes injetam manchas, ruído, vermelhidão e linhas sintéticas para verificar sensibilidade e especificidade. Os limiares de nível (baixo, moderado, evidente) são **heurísticos e relativos**.

## 9. Future Face

Tendências descritas na literatura são aplicadas como operador estrutural (malar, jowls, sobrancelha, comissuras, vermelhão, ponta nasal) e como parâmetros de pele. A velocidade é modulada por idade, sol e tabagismo informados. A estratégia conservadora reduz **apenas** o componente de pele, sem alterar a estrutura. Tudo é ilustrativo e não constitui previsão.

## 10. Limitações conhecidas

- Uma única foto não mede volume real. Valores de profundidade são inferidos.
- Malha sem linha do cabelo, orelhas e pescoço: o ângulo cervicomentoniano exige marcação manual.
- Perfis puros (~90°) muitas vezes não são detectados, e então a marcação é manual.
- Indicadores de pele e de sombras dependem fortemente da luz e da câmera.
- A perspectiva de câmeras muito próximas aumenta o nariz (há alerta pela distância estimada).
- Faixas de referência não representam todas as populações.

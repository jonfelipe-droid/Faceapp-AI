# Missão 02 — Fase A: diagnóstico

Estado de partida: commit `b6b9f13` (tag `checkpoint-pre-missao-02`). Linha de base executada antes de qualquer
alteração: **91/91 testes unitários e 36/36 E2E aprovados**.

Instrumentos criados (aditivos; não alteram o comportamento):
- `src/core/simulation/diagnostics.ts` — telemetria por operador: solicitado × aplicado por controle, fidelidade,
  distância controle↔âncora, raio efetivo, campo máximo (px e DIP), jacobiano mínimo, fator de segurança,
  deslocamento dos 468 landmarks, diferença visual em pixels e exportação JSON (sem fotos nem coordenadas absolutas).
- `src/core/simulation/cpuWarp.ts` — renderizador de referência em CPU com a mesma matemática do shader.
- `OperatorRecord` em `deformation.ts` — o motor guarda, por operador, controles, âncoras e campo.
- Dados brutos: `dados/auditoria-operadores-ANTES.json` e `dados/diferenca-pixels-ANTES.json` (foto frontal real,
  IPD ≈ 118 px; vista oblíqua sintética de 45°).

## Respostas às perguntas A–H do briefing

| # | Pergunta | Resposta (com evidência) |
|---|---|---|
| A | Os deslocamentos dos operadores chegam ao renderizador? | **Sim.** Fidelidade 100% nos controles sem conflito. No teste do marcador sintético, o centróide do ponto renderizado desloca exatamente o que o campo aplica (erro < 0,6 px). |
| B | Os pontos de controle estão na anatomia certa? | Sobrancelha: 70/63/105/46/53/52/66 são cauda e corpo da sobrancelha (MediaPipe). A conferência visual por sobreposição entra na Fase C. |
| C | As âncoras impedem alterações que deveriam ocorrer? | **Frontal: não** (âncora mais próxima ≥ 0,07 DIP da sobrancelha, fidelidade 100%). **Oblíqua 45°: sim**, em 2 casos (abaixo). |
| D | O raio dilui os deslocamentos? | **Não.** O máximo do campo é ≥ ao solicitado (sobrancelha: 4,2 px de campo para 3,9 px solicitados). |
| E | A trava de segurança reduz indevidamente? | Só em 2 casos oblíquos, ambos causados por C: `lips.upper` (49%) e `rhinomodel.radix` (50%). Na frontal, nunca atuou. |
| F | Coordenadas de imagem e frontalizadas têm a mesma orientação? | Os testes direcionais passam. **Achado:** o filtro de visibilidade (normal z > 0,08) excluiu pontos da silhueta de **um lado só** numa foto quase frontal (`jaw`/`contour`: 361, 288, 397 ocultos com giro de −6,6°) → simulação assimétrica. |
| G | A projeção 3D→2D é perceptível em cada vista? | Depende do procedimento (tabela abaixo). Nariz, projeção do mento e olheira só têm efeito geométrico relevante de lado. |
| H | A interpolação é coerente entre os pontos de controle? | **Sim:** campo máximo ≈ solicitado; sem dobras em nenhum operador isolado (J ≥ 0,41). |

## Causas comprovadas

### 1. Sobrancelha: 0% e 100% quase indistinguíveis
- No limite superior o deslocamento solicitado é **0,033 DIP** (**3,9 px** com IPD de 118 px; 3,3% da distância entre os olhos).
- O motor o aplica **fielmente**: fidelidade 100%, fator de segurança 1,0, campo máx. 4,2 px. **Não há bug de
  transmissão ou de renderização.**
- A causa é a **faixa operacional subdimensionada**. Num celular, 3,9 px de uma foto de 958 px viram cerca de 1 px na tela.
  Medido no renderizador de referência, o limite altera 1.777 pixels (Δ máx. 145), mas concentrados numa faixa muito fina.

### 2. Olheira, transição pálpebra–bochecha e nariz: efeito quase nulo na vista frontal
`tearTrough` 0,006 DIP, `lidCheek` 0,004 DIP, `rhinomodel.tip/dorsum` 0,007/0,006 DIP: **39–85 pixels** alterados.
- Na olheira o sombreamento "preencher sombra" é proporcional à sombra existente: a foto de teste não tem sombra infraorbital
  (razão 0,99), então corretamente quase não muda. Em fotos com olheira marcada o efeito é maior.
- Preenchimento do nariz projeta para a frente: aparece de lado, não de frente.

### 3. Trava de segurança em 49–50% na vista oblíqua (âncoras do lado oposto)
Âncoras do **olho e da comissura labial do lado oposto** (ex.: 384 e 291) ficam a 0,5–0,6 DIP **atrás** do controle em
profundidade, mas a 0,02–0,05 DIP dele na imagem 2D, por causa do escorço. O campo 2D não representa duas camadas: ancorar
esse ponto contra um controle que se move na frente gera dobra, e o jacobiano cai a 0,35.
Profundidade (DIP): nasion z = −0,19 contra canto interno oposto z = +0,29 (Δ = 0,49); estômio −0,08 contra comissura oposta +0,47 (Δ = 0,55).

### 4. Visibilidade assimétrica na silhueta
`jaw` e `contour` descartam 3 controles do lado esquerdo numa foto com giro −6,6°. Pontos de silhueta (normal quase perpendicular
à câmera) são visíveis, e o limiar `> 0,08` os trata como ocultos.

### 5. Sliders no celular — dois defeitos independentes
Reproduzidos com **toque real (CDP)** em `tests/e2e/slider.spec.ts`: no build sem correção, o controle sai **722,7 px** do lugar
durante um arrasto (e a página rola 116 px), tanto com quanto sem *scroll anchoring*.
1. **Painel "Efeitos nas medidas" acima dos controles** (layout de uma coluna): aparece e cresce enquanto o valor sobe e empurra os
   controles (+429, +185 e +109 px nos primeiros 20% do arrasto). O Safari/iPhone não compensa; o Chrome/Android compensa com
   um salto de rolagem.
2. **O visualizador fixo cobre o controle**: com o controle sob o visualizador, o toque cai no canvas da imagem, que o interpreta
   como arrasto da imagem. Isso é o "salto na imagem sem conseguir deslizar a régua".
Fatores agravantes: cada evento `input` recalcula a tela toda (RBF, render, tabela de medidas) de forma síncrona, e a trilha tem
polegar pequeno e `touch-action: auto`.

## Tabela de calibração antes da correção (frontal; IPD ≈ 118 px)

| Operador no 100% | Deslocamento máx. (DIP) | px | Pixels alterados | Observação |
|---|---|---|---|---|
| brow | 0,033 | 3,9 | 1.777 | **subdimensionado** |
| chin.projection / length | 0,045 / 0,067 | 5,2 / 7,8 | 2.049 / 3.562 | ok (projeção aparece de lado) |
| jaw.intensity / angle | 0,030 / 0,042 | 3,5 / 5,0 | 2.957 / 2.213 | ok; 3 controles ocultos (item 4) |
| malar | 0,027 | 3,2 | 1.432 (+ luz) | ok; volume aparece como luz |
| cheek ±1 | 0,036 | 4,2 | ≈ 2.200 | ok |
| lips.upper / lower | 0,019 / 0,047 | 2,3 / 5,6 | 1.290 / 2.028 | upper pequeno; âncoras próximas (0,021 DIP) |
| contour | 0,040 | 4,7 | 3.046 | ok; 3 controles ocultos |
| rhinomodel radix/tip/dorsum | 0,011 / 0,007 / 0,006 | 1,3 / 0,8 / 0,7 | 39 / 55 / 1 | de frente quase nulo (esperado) |
| rhinoplasty hump/tipProj/tipRot/alar | 0,014 / 0,013 / 0,024 / 0,045 | 1,7 / 1,5 / 2,8 / 5,3 | 41 / 266 / 396 / 1.171 | hump e projeção pequenos |
| tearTrough / lidCheek | 0,006 / 0,004 | 0,7 / 0,5 | 85 / 39 | só sombreamento |

## O que será corrigido (e em qual fase)
- **B:** layout dos sliders (painel após os controles, aviso de segurança como selo sobre o visualizador, controle local com
  atualização por quadro e commit no fim, alvo de toque maior, `touch-action`, margem de rolagem sob o visualizador).
- **C:** camada de calibração por procedimento (faixa operacional, curva γ), sobrancelha recalibrada e validada em 0/50/100%.
- **E:** âncoras só no mesmo plano de profundidade; visibilidade da silhueta; revisão dos demais operadores.

## Limitações desta fase
Os números de pixels vêm do renderizador de **referência em CPU**. A paridade com o WebGL2 é verificada nos E2E (diferença visual
medida na saída do WebGL). Os valores de DIP são relativos ao rosto e **não** equivalem a milímetros clínicos.

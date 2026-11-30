# Fase E — Revisão dos operadores, modelo de volume e camada de interações

> Escala: **DIP** = distância interpupilar do próprio rosto (escala RELATIVA, não clínica). Nada aqui é
> validação clínica; "100%" é o limite superior da faixa operacional de simulação, não milímetros.

## 1. O que foi auditado

Os 11 operadores geométricos (brow, chin, jaw, contour, malar, cheek, lips, rhinomodel, rhinoplasty, tearTrough, lidCheek;
`aging`/`skin` não são geométricos) foram revistos em cinco eixos:

| Eixo | Verificação (teste permanente em `tests/unit/operators.test.ts`) | Resultado |
|---|---|---|
| Landmarks correspondem à anatomia | sobreposição visual dos controles/âncoras/vetores nas 3 vistas (`docs/missao-02/imagens/operadores_controles-vetores-ancoras.png`) | os 11 coincidem com a estrutura-alvo |
| Espelhamento | todo controle tem espelho com o mesmo deslocamento; toda âncora tem espelho; só vértices 0–467 | fechado sob espelhamento nos 11 |
| Viés esquerda/direita | rosto canônico exatamente simétrico: deslocamento do lado D = espelho do E (≤ 0,004 DIP) em todos os parâmetros, ±100% | sem viés no motor |
| Independência de vizinhos | grupos que devem ficar fixos, em frontal, +45° e −45°, 100% (66 casos) | ver §4 |
| Vistas | frontal, ±45° medidas; **perfil 90° não validado** (não há fixture real de perfil) | limitação |

Dados brutos (sem fotos, sem coordenadas absolutas): `docs/missao-02/dados/independencia-operadores.json`.

## 2. Distinção entre tipos de modelo

Cada procedimento declara em `models` (campo novo de `ProcedureSim`, mostrado na interface como "Modelo:") quais
mecanismos usa, para que ninguém confunda deslocamento com volume ou com iluminação:

| Modelo | Significa | Quem usa |
|---|---|---|
| `deslocamento` | pontos da superfície movem-se no plano/profundidade | sobrancelha, mento, mandíbula, nariz, lábios |
| `aumentoVolume` / `reducaoVolume` | projeção ao longo da normal local, com pico gaussiano | malar, bochecha |
| `contorno` | reposicionamento da silhueta | mandíbula, contorno, mento |
| `luzSombra` | só iluminação (ganho/preenchimento de sombra) | realce malar, olheira, pálpebra–bochecha |
| `pele` | textura/tom | Skin / olheira pigmentar |

Regra verificada por teste: todo procedimento declara ≥ 1 modelo; todo procedimento **ilustrativo** inclui `luzSombra`
ou `pele` (isto é: nada que seja só luz é apresentado como geometria).

## 3. Modelo de volume gaussiano (malar e bochecha)

Antes, malar/bochecha eram vetores fixos por landmark. Agora:

```
w(d)  = exp(−d² / 2σ²)            d = distância (DIP, malha canônica) ao centro da eminência; corte w ≥ 0,12
u(i)  = A · w(d_i) · n_i          n_i = normal canônica do vértice i (espelhada no lado esquerdo)
```

* malar: σ = 0,13 DIP, A = 0,10 DIP · bochecha: σ = 0,16 DIP, A = 0,068 DIP (aumento e redução = sinais opostos exatos).
* Vantagem comprovada (medida nas vistas frontal/±45°): rugosidade do campo 0,121 → 0,100; jacobiano mínimo 0,64 → 0,88;
  a inversão de sentido na vista oblíqua desapareceu (o volume segue a normal, não um vetor global).
* Testes: pesos gaussianos exatos e decrescentes, deslocamento = A·w·n componente a componente, simetria, aumento = −redução.

Mandíbula: o raio do campo foi de 0,45 para 0,65 DIP; a razão mínima de área dos triângulos da silhueta subiu de 0,07
(quase colapso) para > 0,3, com 0 triângulos invertidos (teste `mandíbula: raio recalibrado…`).

## 4. Independência: resultado honesto

Critério: landmarks de estruturas que **não** devem se mover (olhos, sobrancelhas, nariz, lábios, comissuras, mento,
mandíbula — por procedimento, tabela `INDEPENDENT` em `src/core/simulation/interactions.ts`) devem ficar ≤ 0,012 DIP
(≈ 1,4 px num rosto de 118 px entre os olhos).

* **Frontal e pontos visíveis na mesma profundidade, nas 3 vistas: pior caso 0,0116 DIP — dentro da tolerância.**
* **Defeito real encontrado e corrigido:** em ±45° o volume malar/bochecha deslocava o dorso do nariz (até 0,036 DIP =
  4 px) porque o nariz projeta-se sobre a bochecha próxima e não estava ancorado. Passaram a ser âncoras
  `[1, 4, 5, 6, 19, 94, 195, 197]` (e espelhos) em malar e bochecha → deslocamento do nariz ≤ 0,004 DIP.
  **Custo (medido):** a trava de segurança limita o malar a ≈ 77% em +45° (e a bochecha −100% a ≈ 78% em −45°).
  Isso é limitação documentada do motor 2D (calibração: `lockAllowance`), não escondida.
* **Limite do motor 2D (sobreposição de profundidade):** em vistas giradas, pontos do lado distante (âncora removida pela
  porta de profundidade) ou ocultos não podem ser fixados sem dobrar o campo do lado próximo. Para eles a tolerância é
  `DEPTH_OVERLAP_TOL_DIP = 0,045` (pior medido 0,039: olho distante com preenchimento da raiz nasal; comissura distante
  com preenchimento do lábio superior). Os casos são exatamente os landmarks `gatedAnchors`/não visíveis — o teste não
  aceita exceções fora dessa lista.

## 5. Camada explícita de interações (`interactions.ts`, `interactionWeights.ts`)

Princípio: uma alteração só afeta outra região quando há relação anatômica documentada, com peso e regra.

| Regra | Tipo | Peso | Verificação |
|---|---|---|---|
| malar → infraorbital | sombreamento | 0,25 | luminância da região infraorbital escurecida aumenta com o volume malar e é proporcional; sem malar nada muda |
| malar → nasolabial | sombreamento | 0,12 | peso da superfície do operador = peso declarado |
| mento → lábios (linha E) | métrica | — | lábios fixos; a relação aparece na medida |
| mento → nariz (perfil) | métrica | — | nariz fixo |
| rotação da ponta → lábios (nasolabial) | métrica | — | lábios fixos; ângulo muda |
| sobrancelha → abertura do olhar | métrica | — | altura da sobrancelha +3,4 p.p. da DIP (100%); olhos fixos |
| mandíbula ↔ mento | geometria | — | razão de Lipschitz do contorno ≤ 0,19 (< 1 ⇒ sem dobra) e a combinação não amplifica o pior caso individual |

Os pesos têm **fonte única** (`interactionWeights.ts`), usada pelos operadores, pelo mapa de dependências da tela
Harmonização (chip "peso 0,25 · sombreamento") e pelos testes. Nenhum acoplamento geométrico novo foi criado.

## 6. Arquivos

`src/core/simulation/{volume,interactions,interactionWeights}.ts` (novos) · `operators.ts` (modelos, malar/bochecha em volume,
âncoras do nariz, raio da mandíbula) · `calibration.ts` (`lockAllowance`) · `harmony/catalog.ts`, `HarmonyScreen.tsx`
(peso nas dependências) · `SimulatorScreen.tsx` (linha "Modelo:") · `tests/unit/operators.test.ts` (100 testes) ·
`tests/unit/calibration.test.ts` (ajustado para `lockAllowance`).

## 7. Limitações

* Perfil de 90° sem fixture real; a independência foi medida em frontal e ±45° (sintéticas).
* A sobreposição de profundidade é inerente a um campo 2D; só um modelo 3D (FEM/malha volumétrica) a resolveria — ver `FEM_VIABILIDADE.md`.
* Pesos de sombreamento (0,25/0,12) são escolhas de ilustração, não medidas biomecânicas.
* Nada disto tem validação clínica.

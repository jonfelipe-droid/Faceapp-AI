# Captura facial — pendências e feedback de aparelho real

Registro de achados e correções propostas. **Nada aqui foi implementado ainda**: as correções só
entram quando forem autorizadas, todas juntas, com testes.

Referência do teste: site publicado `https://faceform-ai-m02.netlify.app`, commit `2802e6e`.

## Feedback 1 — Vista lateral (perfil) difícil de posicionar

Relato: a câmera, o layout e o scanner foram bem avaliados. O gargalo é a foto de perfil: mesmo com luz e
nitidez aprovadas, o posicionamento não se completa.

Diagnóstico provável:
- A faixa de perfil padrão é 60–100°. Acima de ~80–90°, o detector (MediaPipe) costuma perder o rosto.
  Luz e nitidez podem estar ótimas e a leitura ainda não aprovar, porque a detecção falha no ângulo.
- Hoje o usuário recebe a instrução ("gire lentamente para a direita") mas não sabe quanto já girou
  nem quanto falta.

Propostas (não implementadas):
1. **Orientação com medidor de giro**: mostrar o ângulo atual e o alvo (ex.: "52° de 60°"), para a pessoa
   saber se deve girar mais ou menos.
2. **Ajuda adaptativa**: quando luz e nitidez estão aprovadas e a posição não fecha por alguns segundos,
   trocar a instrução genérica por uma específica ("gire mais um pouco" / "volte um pouco") e oferecer
   pular o perfil mais cedo.
3. **Faixa de perfil calibrada no aparelho real**: ajustar `profileLeft/profileRight` ao alcance que o
   detector sustenta de fato. Depende do dado do item 4.
4. **Medição no aparelho**: registrar, por faixa de ângulo, a taxa de detecção e o tempo até aprovar.
   Sem esse dado não dá para calibrar a faixa com segurança.

**Limite importante:** o app **não pode girar nem recortar a foto para simular um perfil**. Isso seria uma
imagem falsa. A correção é de orientação, não de edição.

## Feedback 2 — Seta errada no modo Profissional (câmera traseira)

Relato: com a câmera traseira, a seta parece apontar para o lado que faria sentido na câmera frontal.

Análise do código atual:
- No modo Profissional o espelho é desligado (só a prévia do modo Pessoal é espelhada).
- A seta é desenhada em coordenadas da imagem. Com a câmera traseira apontada para o paciente, a
  direita do paciente aparece à **esquerda** da tela, então a seta deveria apontar para a esquerda da tela.
  O teste automatizado verifica exatamente isso, e ele passa no ambiente simulado.
- Portanto a lógica está coerente no papel, mas o aparelho real mostrou o contrário. Hipóteses a verificar:
  a. O aparelho entregou a câmera **frontal** no modo Profissional (o aviso "Câmera traseira não encontrada"
     deveria aparecer; confirmar se apareceu).
  b. Confusão de leitura: a instrução diz "direita do paciente" e a seta vai para a esquerda da tela. Pode
     parecer errado para quem opera, mesmo estando certo. Uma solução seria mostrar a seta com o rótulo
     "paciente" e uma legenda visual.
  c. Algum dispositivo espelhar a câmera traseira (não comum, mas precisa ser descartado).

Próximo passo: confirmar com o aparelho qual é o caso (a, b ou c) antes de mudar qualquer coisa.

## Perguntas para o teste em aparelho

1. Modelo do iPhone/Android e versão do sistema.
2. No modo Profissional, apareceu o aviso "Câmera traseira não encontrada"?
3. No modo Profissional, o texto na tela aparece espelhado (letras invertidas)?
4. Em qual vista a leitura travou e por quanto tempo?
5. Luz e nitidez ficaram verdes durante o travamento?

## Feedback 3 — Tolerância de captura insuficiente

Relato: a captura exige tolerância maior para o uso não ficar difícil.

Tolerâncias atuais (`DEFAULT_SCAN_CONFIG`): centralização 0,20 da área visível; velocidade de giro 28°/s;
inclinação 20°; rotação 12°; tremor 0,08; deslocamento 0,9; sustentação 700 ms com 2 candidatos; faixas de
giro frontal ±8°, obliquas 28–58°, perfis 60–100°. As verificações de luz, nitidez e expressão são do motor
(`assessQuality`) e não estão nesta lista.

Pendente para decidir o ajuste: qual mensagem travou (centralize / mais devagar / mantenha / gire / estável),
em quais vistas (só perfil ou também frontal e oblíquas) e se o rosto parecia bem enquadrado.
Ajuste sem dado seria chute: afrouxar demais arrisca fotos tortas ou tremidas entrarem na análise.

## Decisão — tolerância por vista ✅ IMPLEMENTADA (C3)

Pedido do usuário:
- **Frontal (captura central): sem alteração.**
- **Oblíquas e perfis: relaxar 10% nas tolerâncias de posicionamento.**
- Alterações de código **somente após autorização explícita**.

Proposta de mapeamento (a confirmar na autorização):
- Centralização (`maxCenterOffset`): 0,20 → 0,22, só para oblíquas e perfis.
- Deslocamento (`maxTranslation`): 0,90 → 0,99, só para oblíquas e perfis.
- Velocidade, tremor, inclinação, rotação, sustentação e faixas de ângulo: sem alteração (não são "posicionamento").
- Luz, nitidez e expressão (motor): sem alteração.

Impacto no código: hoje a configuração é global (`ScanConfig`). Para aplicar só nas oblíquas e perfis, será
preciso um parâmetro por vista (ex.: tolerâncias de posicionamento por `ViewId`), com testes unitários e E2E.

### Implementação (C3, autorizada)

- Arquivo: `src/core/capture/scanSession.ts`, tabela **`VIEW_TOLERANCE`** (ponto único de ajuste, comentada).
  Cada vista usa os valores gerais de `DEFAULT_SCAN_CONFIG` e troca só os campos listados nela.
- Valores aplicados: frontal sem mudança; oblíquas e perfis com centralização 0,22 e deslocamento 0,99.
- Campos ajustáveis por vista: `maxCenterOffset`, `maxTranslation`, `maxPitch`, `maxRoll`, `maxYawSpeed`,
  `maxJitter`, `holdMs`, `minCandidates`. Luz, nitidez e expressão continuam no motor (não entram aqui).
- Como ajustar depois: editar o número da vista em `VIEW_TOLERANCE` (ex.: `profileLeft: { maxCenterOffset: 0.25 }`).
- Testes unitários: valores efetivos por vista; mesmo rosto 21% fora do centro → frontal pede "centralize",
  oblíqua captura; ajuste isolado de uma vista não afeta as outras.

Feedback 1 (orientação no perfil) e Feedback 2 (seta no modo Profissional) continuam pendentes, aguardando
as respostas do teste em aparelho.

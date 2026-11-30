# Missão 02 — Fase C: calibração anatômica e sobrancelha

## Metodologia reutilizável (camada de calibração)
Código: `src/core/simulation/calibration.ts` · testes: `tests/unit/calibration.test.ts`.

1. **Medir** o operador (telemetria): deslocamento máximo do campo no 100%, nas vistas frontal e ±45°, jacobiano mínimo, trava de segurança, fidelidade.
2. **Definir a faixa operacional-alvo** por parâmetro (`target`: vista de referência, mín. e máx. em DIP) com justificativa registrada.
3. **Ajustar o ganho** do parâmetro até o campo cair na faixa **sem acionar a trava de segurança e com margem de jacobiano** (varredura de ganhos por medição).
4. **Escolher a curva** `s(t)=t^γ` comparando progressões (pixels alterados × t).
5. **Travar com teste**: o teste mede o campo e falha se algum parâmetro calibrado sair da faixa, cortar pela trava, perder fidelidade ou deixar de crescer de forma monotônica e proporcional em 0/25/50/75/100%.
6. **Validar visualmente** (controles/âncoras/vetores sobre a foto; imagens 0/50/100%) e registrar.

Fórmulas: `t = |v|/vmax`, `s = t^γ`, `efetivo = sinal · s · vmax · ganho`. Contínua e monotônica, `s(0)=0`, `s(1)=1`.
**"100%" é o limite superior da faixa operacional de simulação — não é uma quantidade de milímetros nem de produto.** DIP é escala relativa;
a justificativa menciona milímetros apenas como ordem de grandeza para orientar a faixa (DIP adulta típica ≈ 62 mm), nunca como medida individual.

## Sobrancelha (caso de validação prioritário)
| | Antes | Depois |
|---|---|---|
| Ganho | 1,0 | **2,0** |
| Campo máx. no 100% (frontal) | 0,036 DIP = **4,2 px** | **0,072 DIP = 8,5 px** |
| Pixels alterados (foto de teste) | 1.777 | 2.572 |
| Jacobiano mínimo | 0,76 | 0,52 (sem trava; ≥ 0,46 em ±45°) |
| Oblíqua 45° | 0,038 DIP | 0,075 DIP, J 0,49 |

Verificações executadas:
1. **Controles sobre a foto** (`imagens/sobrancelha_frontal_zoom-landmarks.png`): 70/46 (cauda), 63/53, 105/52 (corpo) e 66 estão sobre o arco da sobrancelha; 70 fica ≈ 7 px lateral à ponta visível (margem da malha).
2. **Âncoras** (azul, 225–221 e olho): na dobra palpebral, ≥ 0,07 DIP dos controles, que é a distância esperada: a pálpebra fica e a sobrancelha sobe. Fidelidade 100%.
3. **Vetores** (`imagens/sobrancelha_frontal_controles-ancoras-vetores.png`): todos para cima, gradiente decrescente da cauda para o centro, simétricos.
4. **Raio RBF** (0,30 DIP): a testa (landmark 10) move < 0,01 DIP; a alteração é local.
5. **Solicitado × renderizado**: o teste do marcador sintético mostra que o deslocamento renderizado é o aplicado (erro < 0,6 px).
6. **Três imagens de validação** — `imagens/sobrancelha_frontal_0-50-100.png` e `imagens/sobrancelha_obl45_0-50-100.png`: elevação gradual da cauda, arco mais curvado, olhos e testa intactos, sem borrão nem "adesivo". O novo 50% equivale ao antigo 100% (4,2 px).
7. **Perfil**: não há foto de perfil real nos fixtures. A vista sintética de 60° (campo 0,075 DIP, J 0,49) comporta-se como a de 45°. Perfil puro **não foi validado**.

Testes: sobrancelha 0,065–0,09 DIP, trava = 1, J > 0,45, âncoras dos olhos imóveis (< 1e-3 px), testa imóvel, caudas sobem simetricamente.

## Curva de resposta (γ)
Dados em `dados/curvas-gamma-sobrancelha.json` (pixels alterados em t = 0,1/0,25/0,5/0,75/1):

| γ | 10% | 50% (fração do total) | Leitura |
|---|---|---|---|
| 0,7 | 0,40 | 0,79 | início exagerado |
| 0,85 | 0,31 | 0,74 | |
| **1,0** | **0,21** | **0,69** | **escolhida**: deslocamento proporcional ao controle |
| 1,25 | 0,10 | 0,63 | região inicial "morta" |
| 1,5 | 0,03 | 0,57 | 10% quase não muda |

A contagem de pixels alterados satura rápido (qualquer deslocamento pequeno altera todas as bordas), então ela não é linear mesmo com deslocamento linear.
**Decisão:** γ = 1 em todos os parâmetros; 50% é metade do deslocamento, e o controle conserva a interpretação do usuário. O mecanismo de γ por parâmetro permanece, testado.

## Demais ganhos calibrados (todos medidos)
| Parâmetro | Ganho | Campo no 100% (DIP) | Vista | Observação |
|---|---|---|---|---|
| brow | 2,0 | 0,072 | frontal | acima |
| jaw.intensity | 1,5 | 0,048 | frontal | era 0,030 |
| rhinomodel radix / tip / dorsum | 1,5 / 1,6 / 1,8 | 0,040 / 0,029 / 0,025 | oblíqua | de frente seguem quase nulos (esperado) |
| rhinoplasty hump / tipRotation | 1,45 / 1,3 | 0,049 / 0,03–0,04 | oblíqua | |
| rhinoplasty tipProjection | **1,1** | 0,034 | oblíqua | ≥ 1,3 dobra a malha em −45° |
| lidCheek | 1,4 | 0,016 | oblíqua | efeito principal por sombra |
| lips.upper | 1,0 | 0,020 | frontal | **ganho maior não aumenta o efeito em +45°** (trava ≈ 63%) |
| chin, malar, cheek, lips.lower, contour, alar, tearTrough | 1,0 | já na faixa | | |

## Correções de motor feitas nesta fase (comprovadas na Fase A)
1. **Porta de profundidade das âncoras**: âncora no mesmo lugar da imagem 2D, mas > 0,25 DIP atrás do controle, não é aplicada (outra camada da superfície). `rhinomodel.radix` em 45° passou de 50% para 100% sem trava.
2. **Visibilidade da silhueta dependente do giro**: permissiva (−0,15) em vistas quase frontais (|giro| ≤ 15°), como antes (+0,08) nas giradas (≥ 35°). Corrige a simulação assimétrica de mandíbula e contorno numa foto quase frontal. (A primeira tentativa, global, piorou as vistas oblíquas; a medição mostrou e foi corrigida.)

## Limitações
- Faixas e ganhos são **de engenharia**, justificados por ordem de grandeza; **não têm validação clínica**.
- `lips.upper` em +45° fica limitado pela trava (≈ 63%); causa física, documentada.
- Perfil de 90° não foi validado com foto real.

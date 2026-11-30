# Missão 02 — Fase B: estabilidade dos sliders no celular

## Problema relatado
No iPhone, ao mexer em uma régua a imagem "dá um salto" e não é possível continuar deslizando.

## Causas comprovadas (ver FASE_A_DIAGNOSTICO.md)
1. O painel **"Efeitos nas medidas"** ficava acima dos controles no layout de uma coluna, aparecia e crescia durante o arrasto e
   empurrava o controle (+429, +185 e +109 px nos primeiros 20%). O Safari não compensa; o Chrome compensa com salto de rolagem.
2. Com o controle sob o **visualizador fixo**, o toque caía no canvas da imagem e movia a imagem em vez do controle.
3. Agravantes: cada evento `input` recalculava a tela toda de forma síncrona (RBF, render, tabela de medidas); trilha com polegar
   de 16 px e `touch-action: auto`.

## Alterações (cirúrgicas; nenhuma tela, função ou recurso foi removido)
| Arquivo | Mudança |
|---|---|
| `ui/components/RangeControl.tsx` (novo) | Slider estável: valor local durante o arrasto (o polegar não depende do resto da tela), prévia coalescida **1 vez por quadro** (`requestAnimationFrame`), **commit no histórico só no fim do gesto** (`change`, soltar ponteiro/tecla, perda de foco), `memo`, `touch-action: pan-y`. Continua sendo `<input type="range">` nativo (teclado preservado). |
| `ui/screens/SimulatorScreen.tsx` | `ParamSlider` memoizado e callbacks estáveis; o cálculo pesado dos efeitos nas medidas só roda quando o gesto assenta (160 ms); painel de efeitos **depois** dos controles no celular (`order`); aviso da trava de segurança virou selo **sobre a imagem** (sem ocupar espaço). |
| `ui/components/ImageStage.tsx` | Prop `pageScroll`: em tela de toque, um dedo sobre a imagem **sem zoom** rola a página (`touch-action: pan-y`); a pinça continua da imagem e o arrasto só move a imagem com zoom. Não usado onde o palco tem arrasto próprio (anotador, divisão antes/depois). |
| `ui/styles/global.css` | Alvo de toque de 44 px e polegar de 28 px; trilha preenchida; foco visível por teclado; `scroll-padding-top` para o foco não ficar sob o visualizador. |
| `ui/screens/FutureFaceScreen.tsx` | `pageScroll` no visualizador fixo. |

## Verificação
`tests/e2e/slider.spec.ts` — **toque real (CDP)**, 2 celulares (390×844 e 375×667) × com e sem *scroll anchoring*
(Chrome/Android e Safari/iPhone) × 3 cenários = **12 testes**:
arrasto contínuo; rápido; lento; nos dois sentidos; extremidades (mín. e máx.); interrupção e retomada; troca de categoria no meio do uso;
rolagem da página depois do uso. Critérios: posição vertical do controle e `scrollY` variam ≤ 2 px; o valor acompanha o dedo (≤ 8% da trilha);
no máximo um item de histórico por gesto.

| Build | Resultado |
|---|---|
| Antes da correção | **6/6 reprovados** (iPhone 14): "o controle saiu **722,7 px** da posição inicial"; "a página rolou 116 px" |
| Depois da correção | **12/12 aprovados**; suíte E2E completa: **48/48** (36 anteriores + 12 novos) |

## Limitações
- O teste usa o Chromium (com e sem *scroll anchoring*), não o WebKit real. O comportamento do iOS é emulado pela ausência de ancoragem e por toque real via CDP;
  **a validação em um iPhone físico continua necessária** e só é possível pelo link de deploy.
- A causa 2 foi reproduzida e corrigida em teste, mas não foi possível ver o vídeo enviado; se houver outro tipo de salto, ele precisará do vídeo.

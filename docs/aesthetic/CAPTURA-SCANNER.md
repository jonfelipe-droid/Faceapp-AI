# Leitura facial contínua (scanner) — ciclo C1

Evolução **exclusiva** do módulo de captura. Nenhuma outra área foi alterada (análise, medidas, simetria,
pele, harmonização, simulador, Future Face, relatórios, privacidade, navegação).

## 1. O que existia (inspeção)

| Peça | Arquivo | Papel | Reaproveitada? |
|---|---|---|---|
| Detector de vídeo (MediaPipe Face Landmarker, local) | `src/core/vision/faceLandmarkerService.ts` (`detectVideoFrame`) | landmarks, blendshapes e matriz por quadro | sim, sem mudança |
| Pose da cabeça | `src/core/capture/pose.ts` (`estimatePose`, `VIEW_YAW_WINDOWS`, `poseScoreForView`, `geometricYaw`) | yaw/pitch/roll e faixas das 5 vistas | sim, sem mudança |
| Qualidade (17 verificações) | `src/core/capture/quality.ts` (`assessQuality`) | rostos, resolução, enquadramento, luz, nitidez, expressão… | sim, sem mudança |
| Câmera guiada / varredura | `src/ui/components/CameraCapture.tsx` | uma vista por vez / melhor quadro por vista | mantida; o scanner reaproveita `cameraErrorMessage` e o tipo `CapturedFrame` |
| Pipeline até o motor | `src/app/pipeline.ts` (`processCanvas`) | redetecção com TTA → `analyzeView` → `CaptureEntry` | sim, sem mudança |
| Tela de captura | `src/ui/screens/CaptureScreen.tsx` | etapas, importação, vídeo, marcação manual | ampliada (escolha de modo no topo) |

Contrato preservado: o scanner entrega `CapturedFrame[]` (`view`, `canvas` **não espelhado**, `detection` do
mesmo quadro) ao mesmo `handleCanvas → processCanvas`, com `source: 'camera'`. `CaptureEntry`, estado global,
persistência cifrada e IDs das vistas não mudaram.

Nenhuma dependência nova.

## 2. Arquitetura nova

- `src/core/capture/scanSession.ts` — **máquina de estados pura** (sem DOM), testável quadro a quadro:
  - ordem padrão: frontal → oblíqua D → oblíqua E → perfil D → perfil E (`SCAN_ORDER`, configurável);
  - valida por quadro: rosto único, enquadramento e resolução, giro na faixa da vista, inclinação/rotação,
    **velocidade de giro** (°/s), **deslocamento do rosto** (DIP/s), **tremor não rígido dos pontos** (sinal de
    oclusão parcial ou perda de rastreio), **coerência** entre a matriz 3D e a geometria dos pontos, e — a cada
    ~250 ms — o relatório completo do motor (luz, nitidez, expressão, resolução, enquadramento);
  - registra a vista só depois de **sustentada** (`holdMs`) e com **candidatos suficientes**; escolhe o melhor
    (proximidade do ângulo × nitidez × luz × expressão × estabilidade);
  - **não avança** sem aprovar a vista atual; "seguir sem esta vista" só aparece depois de `offerSkipAfterMs` e
    só em vistas não obrigatórias (frontal é obrigatória) — a limitação fica registrada com o motivo
    predominante;
  - **sem duplicatas**: o mesmo quadro nunca serve a duas vistas e ângulos a menos de `minYawSeparation` de uma
    vista já registrada são recusados;
  - interrupção da câmera descarta estabilidade e candidatos, mantendo as vistas registradas.
- `src/ui/components/FaceScanner.tsx` — interface: câmera ao vivo num círculo, pontos faciais sobre a imagem,
  anel de progresso, seta animada no sentido do giro, mensagem de status, indicadores Posição / Enquadramento /
  Qualidade, faixa das 5 vistas, confirmação visual de cada vista, revisão final ("Usar esta leitura" /
  "Refazer").

### Modos

| | Individual | Profissional |
|---|---|---|
| Câmera | frontal (`facingMode: 'user'`) | traseira (`facingMode: { ideal: 'environment' }`) |
| Prévia | espelhada (como espelho) | sem espelho |
| Texto | "vire para a **sua** esquerda" | "peça para virar para a esquerda **dela**" + dica de posicionamento |
| Sem câmera traseira | — | aviso e segue com a câmera disponível |

Direita/esquerda são **sempre da pessoa fotografada**, coerentes com os IDs das vistas (oblíqua direita mostra
o lado direito do rosto, giro para a esquerda da pessoa). A seta na tela considera o espelhamento.

### Tolerâncias padrão (`DEFAULT_SCAN_CONFIG`)

| Parâmetro | Valor |
|---|---|
| Faixas de giro | as mesmas do app (`VIEW_YAW_WINDOWS`): frontal ±8°, oblíquas 28–58°, perfis 60–100° |
| Inclinação / rotação máx. | 20° / 12° (o motor reprova inclinação só acima de 25°) |
| Velocidade de giro máx. | 28 °/s |
| Deslocamento máx. | 0,9 DIP/s |
| Tremor não rígido máx. | 0,08 DIP por quadro |
| Sustentação | 700 ms e 2 candidatos com relatório completo |
| Tolerância a falha momentânea | 250 ms |
| Oferta de "seguir sem" | 12 s numa vista não obrigatória |
| Separação mínima entre vistas | 15° |

## 3. Privacidade

- O scanner só existe depois do consentimento (a tela de captura não é montada antes).
- Quadros ficam só na memória do componente; candidatos descartados são liberados a cada quadro; ao concluir,
  fechar ou ir para segundo plano, a câmera é desligada (`track.stop()`).
- Nada é gravado: as imagens só entram no armazenamento cifrado pelo caminho já existente, e apenas com o
  consentimento opcional de armazenamento (teste E2E confirma que o banco cifrado não é criado sem ele).
- Nenhuma requisição externa nem telemetria (verificado nos testes com o guarda de rede).

## 4. Testes

- Unitários (`tests/unit/scanSession.test.ts`, 16): sequência e captura automática das 5 vistas; sustentação;
  melhor candidato; não avançar fora de ordem e sentido do giro; "passou do ponto"; borrado; escuro; sorriso;
  giro rápido; aparelho tremendo; pontos instáveis (oclusão); pose inclinada; sem rosto; dois rostos; rosto
  distante; falha momentânea tolerada; duplicatas (mesmo quadro e mesmo ângulo); frontal obrigatória;
  "seguir sem" com limitação; encerrar antes; interrupção/retomada; quadros sem relatório não viram candidatos.
- E2E (`tests/e2e/scanner.spec.ts`, 8) com a câmera simulada do Chromium: modo individual (câmera aberta o tempo
  todo, prévia espelhada, captura automática da frontal e das oblíquas, seta coerente, perfis com limitação,
  entrega ao motor, imagem não espelhada, análise abre, nada gravado, sem rede); modo profissional (câmera
  traseira pedida, prévia sem espelho, 5 vistas automáticas, ângulos coerentes, sem duplicatas);
  interrupção pelo sistema e por segundo plano + retomada; iPhone SE sem rolagem horizontal; permissão negada;
  sem câmera; sem câmera traseira; importação de fotos preservada.
- Fixture: `scripts/generate-fixtures.mjs --camera-only` regenera só o vídeo da câmera simulada (agora com
  pausas em 45°, 62° e 70°, como quem segue "gire devagar… segure").

### Limites da simulação (não é prova de funcionamento em aparelho real)

- O rosto sintético alcança ≈62° (um lado) e ≈57° (outro) de giro medido; perto de 70° o detector perde o rosto.
  Por isso o E2E do modo profissional usa faixas de perfil ajustadas ao alcançável (configuração explícita no
  teste); as faixas padrão são cobertas nos testes unitários.
- O vídeo sintético tem inclinação de base de −11° a −20°; foi o motivo de o limite de inclinação do scanner ser
  20° (mais rígido que o motor, que reprova só acima de 25°).

## 5. Limitações de hardware/navegador conhecidas

- **Perfis puros (90°)**: o Face Landmarker costuma perder o rosto perto de 80–90°. A faixa de perfil começa em
  60°; quando o rastreio falha, a pessoa pode seguir sem a vista (limitação registrada) e completar o perfil
  importando foto ou com a marcação manual já existente.
- **iOS/Safari**: câmera só em HTTPS; o sistema pode pausar a câmera ao bloquear a tela ou trocar de app — o
  scanner detecta e oferece "Retomar leitura".
- **Desempenho**: o detector roda no aparelho (WASM/GPU). Em aparelhos lentos a taxa de quadros cai; a lógica
  usa tempo real (ms), não número de quadros, então só fica mais lenta, sem capturar errado.
- **Câmera traseira em computadores**: normalmente inexistente; o modo profissional usa a câmera disponível
  (sem espelho) e avisa quando o aparelho informa que é frontal.
- **`facingMode`** nem sempre é informado pelo navegador; quando ausente, não há aviso.

## 6. O que precisa ser testado em aparelhos físicos

1. iPhone (Safari) e Android (Chrome): modo individual do início ao fim, com luz de janela e luz de teto.
2. Câmera traseira em iPhone e Android (modo profissional), com o aparelho apoiado e na mão.
3. Alcance real dos perfis (60–90°) com pessoas reais; se necessário, calibrar `yawWindows.profile*`.
4. Recusa de permissão e liberação posterior nas configurações do sistema.
5. Bloquear a tela / trocar de app no meio da leitura e retomar.
6. Óculos, cabelo sobre o rosto, mão no rosto (oclusões), barba.
7. Ambientes escuros e contraluz; tempo até cada vista ser registrada.
8. Aquecimento do aparelho e consumo de bateria numa leitura completa.

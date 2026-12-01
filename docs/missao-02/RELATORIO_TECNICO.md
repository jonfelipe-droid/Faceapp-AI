# FACEFORM AI — Missão de Engenharia 02 · Relatório técnico final

Branch `claude/faceform-ai-pre-analysis-lv4dog` · um commit por fase (A–F), projeto funcional em todos os checkpoints.

> **Aviso permanente.** Nada neste relatório é validação clínica. "100%" é o **limite superior da faixa operacional de
> simulação** definida para cada operação — **não** é uma quantidade em milímetros nem uma previsão de resultado.
> **DIP** (distância interpupilar do próprio rosto) é uma **escala relativa**; milímetros aparecem apenas como ordem de
> grandeza para justificar faixas (DIP adulta típica ≈ 62 mm), nunca como medida individual.

**Regra de preservação cumprida:** nenhuma tela, funcionalidade, componente, estilo, relatório, sistema de captura ou recurso de
privacidade foi removido; a arquitetura (React + Zustand + núcleo puro + RBF + WebGL2) foi mantida. Tudo foi feito por
correções incrementais nos módulos existentes; os protótipos de outros motores ficaram isolados e **não** ligados ao app.

---

## 1. Problemas encontrados

| # | Problema | Onde apareceu | Gravidade |
|---|---|---|---|
| P1 | No celular, a régua "salta" e não dá para continuar deslizando | relato do usuário (iPhone) | alta |
| P2 | Sobrancelha: 0% e 100% quase indistinguíveis | relato do usuário | alta |
| P3 | Trava de segurança cortando o efeito a 49–50% em vistas oblíquas (lábio superior, raiz nasal) | telemetria da Fase A | média |
| P4 | Simulação **assimétrica** de mandíbula/contorno numa foto quase frontal (3 controles do lado esquerdo descartados) | telemetria da Fase A | média |
| P5 | Mandíbula com quase-colapso da silhueta (razão mínima de área dos triângulos 0,07) | Fase D (sensibilidade do raio) | média |
| P6 | Malar/bochecha modelados como vetores fixos: sentido invertido em vista oblíqua, jacobiano baixo | Fase E | média |
| P7 | Volume malar/bochecha deslocava o **dorso do nariz** em ±45° (até 0,036 DIP ≈ 4 px) | Fase E (teste de independência) | média |
| P8 | Operadores quase invisíveis de frente (nariz, olheira, pálpebra) sem que isso estivesse documentado | Fase A | baixa (esperado) |
| P9 | Reconstruir o campo a cada tick da régua custava até 330 ms com todos os procedimentos ativos | Fase F (perfil de CPU) | média |

## 2. Causas comprovadas

* **P1 — dois defeitos independentes**, reproduzidos com toque real (CDP): (i) o painel "Efeitos nas medidas" ficava **acima**
  dos controles e crescia durante o arrasto, empurrando-os (+429, +185, +109 px nos primeiros 20%) — o Safari não compensa, o
  Chrome compensa com salto de rolagem; (ii) com o controle sob o visualizador fixo, o toque caía no canvas e movia a imagem.
  Agravantes: recálculo síncrono completo a cada evento `input`, polegar de 16 px, `touch-action: auto`.
  Antes da correção o controle saía **722,7 px** do lugar e a página rolava 116 px.
* **P2 — faixa subdimensionada, não bug.** O motor aplicava fielmente o pedido (fidelidade 100%, trava 1,0): 0,033 DIP = **3,9 px**
  num rosto de 118 px entre os olhos (≈ 1 px na tela de um celular).
* **P3 — âncoras do lado oposto.** Olho/comissura do lado distante ficam 0,5–0,6 DIP *atrás* do controle, mas a 0,02–0,05 DIP na
  imagem 2D (escorço). Um campo 2D não representa duas camadas; ancorar contra um controle que se move na frente dobra a malha.
* **P4 — limiar de visibilidade único (normal z > 0,08)** tratava pontos de silhueta como ocultos de um lado só.
* **P5 — raio 0,45 DIP curto demais** para a mandíbula (Fase D: com 1,5× o raio a razão de área sobe de 0,07 para 0,51).
* **P6/P7 — modelo e âncoras.** Vetor fixo não segue a normal da superfície; e o nariz, que em ±45° se projeta sobre a bochecha próxima,
  não estava ancorado nesses operadores.
* **P9 — 97–99% do tempo era a verificação de injetividade** (`enforceInjective`): `Math.hypot` na derivada analítica e a grade
  de jacobianos **recalculada a cada passo da busca binária** (até 14 vezes). A resolução RBF em si custa 0,1–0,4 ms.

## 3. Alterações (por fase)

| Fase | Mudança | Arquivos principais |
|---|---|---|
| A | Telemetria do motor (solicitado × aplicado, fidelidade, âncoras, raio, jacobiano, trava, pixels); renderizador de referência em CPU; exportação JSON sem fotos | `simulation/diagnostics.ts`, `simulation/cpuWarp.ts`, `OperatorRecord` em `deformation.ts` |
| B | Régua estável: estado local, prévia coalescida por quadro, histórico só no fim do gesto, `touch-action: pan-y`, painel de efeitos depois dos controles, aviso de trava como selo sobre a imagem | `ui/components/RangeControl.tsx`, `SimulatorScreen.tsx`, `ImageStage.tsx`, `global.css` |
| C | Camada de calibração por parâmetro (ganho, γ, faixa-alvo, justificativa); porta de profundidade das âncoras; visibilidade da silhueta dependente do giro; brow ×2 | `simulation/calibration.ts`, `deformation.ts` |
| D | Protótipos TPS/MLS/ARAP e comparação com a RBF; estudo de viabilidade do FEM (sem implementar) | `simulation/experimental/*`, `FEM_VIABILIDADE.md` |
| E | Modelo de volume gaussiano (malar/bochecha), raio da mandíbula 0,45→0,65, nariz ancorado, camada de interações com pesos de fonte única, campo `models` por procedimento | `simulation/volume.ts`, `interactions.ts`, `interactionWeights.ts`, `operators.ts` |
| F | Modo de diagnóstico `?diag=1`; testes 0/25/50/75/100% (CPU em 3 vistas e WebGL2 real); verificação de injetividade 10× mais rápida | `ui/components/DiagPanel.tsx`, `ui/render/diagOverlay.ts`, `rbf.ts`, `deformation.ts` |

## 4. Fórmulas

**RBF (motor atual).** Núcleo de Wendland C2: `φ(r) = (1−r)⁴(4r+1)` para `r<1`, 0 caso contrário; `u(p) = Σᵢ wᵢ φ(‖p−cᵢ‖/R)`;
pesos por `A w = d` com `Aᵢⱼ = φ(‖cᵢ−cⱼ‖/R)` simétrica positiva-definida (Cholesky); controles com deslocamento prescrito e âncoras
com deslocamento zero; pontos a menos de `0,03·R` são fundidos (média).

**Calibração.** `t = |v|/vmax`, `s = t^γ`, `efetivo = sinal · s · vmax · ganho`; contínua, monotônica, `s(0)=0`, `s(1)=1`. γ = 1 em
todos os parâmetros (medido: γ ≠ 1 cria região inicial "morta" ou exagero no início). Ganho **individual** por parâmetro, medido.

**Projeção.** Deslocamento do referencial da face `[lateral(+fora), vertical(+baixo), projeção(+frente)]` em DIP → imagem pela rotação
da cabeça `R`: `u_img = P · R · [dx·lado, −dy, −dz]ᵀ · DIP_px`.

**Segurança (injetividade).** `J(x) = det(I + k∇u(x))` numa grade de passo `DIP/40`; se `min J < 0,35`, busca binária (12 passos) do maior
`k` com `min J ≥ 0,35`. A grade de `∇u` é calculada **uma vez** e reutilizada em todos os `k`.

**Porta de profundidade.** Âncora `a` é descartada se existe controle móvel `c` com `‖a−c‖_xy < 0,08·DIP` e `z_a > z_c + 0,25·DIP`.

**Visibilidade da silhueta.** Normal do vértice (após rotação) `n_z > θ(giro)`, com `θ = −0,15` para |giro| ≤ 15°, `+0,08` para ≥ 35°, linear no meio.

**Volume.** `w(d) = exp(−d²/2σ²)` (corte `w ≥ 0,12`), `u(i) = A · w(dᵢ) · nᵢ` (normal canônica, espelhada no lado esquerdo);
malar σ = 0,13, A = 0,10 DIP; bochecha σ = 0,16, A = 0,068 DIP; redução = sinal oposto exato.

**Independência.** `‖u(i)‖/DIP ≤ 0,012` para landmarks de estruturas que devem ficar fixas (≤ 0,045 sob sobreposição de profundidade).
**Continuidade do contorno.** `max_k ‖Δu_k‖ / ‖Δx_k‖` entre landmarks consecutivos da mandíbula `< 0,3` (< 1 ⇒ sem dobra; medido ≤ 0,19).

**Pixels.** `Δ(p) = max_c |A_c(p) − B_c(p)|`; alterado se `Δ > 6/255`; fração = alterados/total. Paridade WebGL × CPU: mesma métrica, limiar 12.

## 5. Motores comparados

Mesmas restrições do operador real alimentaram todos os motores (468 vértices; 8 casos). Detalhes e tabelas por caso em `FASE_D_MOTORES.md`.

| Motor | Vazamento médio (px) | Vazamento máx. (px) | Inversões (8 casos) | Custo / 5.000 pts |
|---|---|---|---|---|
| **RBF Wendland C2 (atual, mantida)** | **0,03** | **0,10** | 5 | 2 ms |
| TPS (global) | 1,43 | 5,29 | 6 | 7 ms |
| MLS afim / similaridade / rígido (global) | 2,79 / 1,09 / 0,95 | 14,13 / 2,25 / 2,29 | 8 / 7 / 8 | 12–13 ms |
| MLS afim / similar. / rígido (compacto) | 0,00 | 0,00 | 14 / 18 / 13 (sobreposição 9–11×) | 14–16 ms |
| ARAP (malha, cotangente) | 0,90 | 4,89 | 6 | 28–48 ms |
| FEM | **não implementado** — viabilidade em `FEM_VIABILIDADE.md` (sem material real, sem volume, sem validação: seria um "FEM artificial") | | | |

**Decisão:** RBF para todas as operações (confinamento e robustez). As inversões idênticas em todos os motores vêm das próprias restrições
(triângulos finos da silhueta/narinas), não do interpolador. Candidatos futuros registrados (MLS compacto para mandíbula, ARAP como validador offline), **não habilitados**.
As referências bibliográficas do estudo de FEM **não puderam ser lidas** (domínios bloqueados no ambiente); o documento diz isso.

## 6. Operadores calibrados

Dados completos em `dados/visibilidade-por-vista.json` (campo máx., pixels, trava, jacobiano por vista).

| Parâmetro | Ganho | Faixa-alvo (DIP) / vista | Observação |
|---|---|---|---|
| brow.intensity | **2,0** | 0,065–0,09 / frontal | 0,036 → 0,072 DIP (4,2 → 8,5 px); J ≥ 0,49 em ±45° |
| jaw.intensity | 1,5 | 0,035–0,06 / frontal | raio 0,45 → 0,65 (razão de área 0,07 → > 0,3) |
| rhinomodel radix / tip / dorsum | 1,5 / 1,6 / 1,8 | oblíqua | de frente quase nulos **por desenho** (projeção para a frente) |
| rhinoplasty hump / tipRotation | 1,45 / 1,3 | oblíqua | |
| rhinoplasty tipProjection | 1,1 | 0,033–0,065 / oblíqua | ≥ 1,3 dobra a malha em −45° |
| lidCheek | 1,4 | 0,012–0,035 / oblíqua | efeito principal por sombra (ilustrativo) |
| malar | 1,0 | 0,028–0,06 / oblíqua | modelo de volume; **trava ≈ 77% em +45°** (nariz ancorado) |
| cheek (±) | 1,0 | 0,03–0,06 / frontal | modelo de volume; redução −100% ≈ 78% em −45° |
| lips.upper | 1,0 | 0,018–0,05 / frontal | **limitado a ≈ 63% em +45°** (trava; ganho maior não ajuda) |
| chin, lips.lower, contour, alar, tearTrough | 1,0 | já na faixa | |

## 7. Testes e resultados

Execução completa final (Linux, Node 22, Chromium/Playwright headless com WebGL2 por software):

| Etapa | Resultado |
|---|---|
| Tipagem (`tsc -b`, strict) | sem erros |
| Testes unitários (Vitest, 13 arquivos) | **338/338 aprovados** (linha de base da Missão 02: 91) |
| Build de produção (CSP aplicada) | aprovado |
| Testes E2E (Playwright, build de produção) | **56/56 aprovados** em 10,5 min (linha de base: 36), zero erros de console e zero requisições externas |

**Preservação:** os 91 testes unitários e os 36 E2E da linha de base continuam passando, sem alteração de expectativa para acomodar resultados
(os únicos ajustes de teste foram ao contrato de calibração — `lockAllowance` — e estão documentados nas Fases C e E).

**Novos testes por fase**

| Arquivo | Testes | O que prova |
|---|---|---|
| `tests/unit/diagnostics.test.ts` | 7 | telemetria: solicitado × aplicado, fidelidade, JSON sem fotos |
| `tests/unit/calibration.test.ts` | 29 | curva `t^γ`; cada 100% cai na faixa-alvo sem trava; progressão linear; sobrancelha (localidade, olhos imóveis) |
| `tests/unit/engines.test.ts` | 17 | corretude de TPS/MLS/ARAP (reprodução exata de afim, rígido, energia) e da comparação |
| `tests/unit/operators.test.ts` | 100 | espelhamento, ausência de viés E/D, **independência** (66 casos em 3 vistas), modelo de volume, interações e pesos, continuidade mandíbula+mento |
| `tests/unit/progression.test.ts` | 94 | **0/25/50/75/100%** por parâmetro em 3 vistas (pixels no renderizador de referência + geometria): 0% = original, crescimento sem saltos, sem dobra; visibilidade na vista-alvo; reprodutibilidade; independência da ordem; combinação total; equivalência do jacobiano em grade; orçamento de tempo |
| `tests/e2e/slider.spec.ts` | 12 | toque real (CDP), 2 celulares × com/sem *scroll anchoring*: arrasto contínuo, rápido, lento, ambos os sentidos, extremidades, interrupção, troca de categoria, rolagem; posição vertical estável. **Antes da correção: 6/6 reprovados (controle saiu 722,7 px)** |
| `tests/e2e/diagnostico.spec.ts` | 7 | `?diag=1` (camadas, JSON sem fotos, ausente sem a flag); **progressão no WebGL2 real** de cada parâmetro em 0/25/50/75/100%; paridade WebGL × CPU; reprodutibilidade; todos no máximo; desfazer/refazer/restaurar |
| `tests/e2e/performance.spec.ts` | 2 | arrasto contínuo: intervalo entre quadros, tarefas longas, contextos WebGL vivos |

**Desempenho medido** (`dados/desempenho-arrasto.json`, Chromium com GPU por software; GPU real tende a ser mais rápida):

| Métrica | Antes | Depois |
|---|---|---|
| Reconstruir o campo com **todos** os procedimentos (Node, 1 rosto) | ≈ 330 ms | **≈ 32 ms** |
| Mandíbula / contorno / queixo, isolados | 22 / 15 / 12 ms | 3,8 / 2,4 / 2,8 ms |
| Intervalo entre quadros durante 120 atualizações de régua (3 procedimentos ativos) | — | mediana 18 ms, **p95 28 ms**, máx. 39 ms |
| Tarefas longas (> 50 ms) durante o arrasto | — | **0** |
| Contextos WebGL vivos após navegar 4× simulador ↔ Future Face | — | **1** (cada tela libera o seu com `loseContext`) |

*Perfil que motivou a otimização:* a resolução RBF custa 0,1–0,4 ms; 97–99% do tempo era a verificação de injetividade
(`Math.hypot` + grade de jacobianos recalculada em cada um dos 14 passos da busca). Foi corrigida **sem alterar o resultado**
(teste de equivalência com diferenças finitas independentes, ±0,02; todos os testes numéricos anteriores continuam iguais).

**Verificação visual e quantitativa por pixels** (`dados/visibilidade-por-vista.json`): para cada parâmetro e vista, fração de pixels alterados,
Δ máximo, campo máximo, trava e jacobiano. Achados que não são defeitos mas precisam ser conhecidos: raiz/ponta/dorso nasal alteram < 0,01% dos pixels **de frente**
(projeção para a frente; aparecem a ±45°, 0,05–0,18%); olheira e pálpebra–bochecha alteram 0,005–0,06% (efeito é sombra proporcional à sombra já existente na foto).

**Deploy:** publicado em https://faceform-ai-m02.netlify.app e validado em Chromium por HTTPS; **iPhone real pendente** — ver "Status do deploy" no fim deste relatório.


## 8. Limitações (honestas)

* **Sem validação clínica**, em nenhuma operação. Faixas e ganhos são de engenharia, justificados por ordem de grandeza.
* **iPhone real não testado.** A estabilidade das réguas foi verificada com toque real via CDP no Chromium, com e sem *scroll anchoring*
  (Chrome/Android e Safari/iPhone emulados), em 2 tamanhos de celular. **WebKit real e dispositivo físico só podem ser validados pelo link publicado.**
  O **vídeo do salto enviado não foi recebido**; as duas causas encontradas foram reproduzidas e corrigidas, mas outro tipo de salto precisaria do vídeo.
* **Perfil de 90° não validado** (não há fixture de perfil real; vistas oblíquas de 45° e uma de 60° sintéticas).
* **Campo 2D:** estruturas de profundidades diferentes que se sobrepõem na imagem (nariz sobre a bochecha, lado distante) não podem ser tratadas como camadas;
  custo documentado: malar ≈ 77% em +45°, lábio superior ≈ 63% em +45°, e independência relaxada para 0,045 DIP nesses pontos.
* Pesos de sombreamento (0,25 / 0,12) são escolhas de ilustração, não medidas biomecânicas.
* Operadores de pele/olheira dependem da foto (sombra preenchida é proporcional à sombra existente).
* Métricas da Fase D usam a malha de 468 vértices e um único rosto frontal + uma oblíqua sintética.
* FEM: referências não lidas; nenhum FEM foi implementado.
* Desempenho medido em Chromium headless com GPU por software (SwiftShader).

## 9. Próximos passos recomendados

1. **Validar no iPhone real** pelo link publicado (régua, rolagem, câmera HTTPS) e **enviar o vídeo** do salto, se ainda ocorrer.
2. Coletar fotos reais de **perfil (90°)** e de mais rostos/vistas para validar independência, trava e faixas (hoje: 1 frontal real + sintéticas).
3. Se a limitação de camadas incomodar (malar/lábio em +45°): estudar um modelo de **duas camadas** (superfície + oclusão) ou habilitar, como piloto isolado,
   o MLS compacto para mandíbula e o ARAP como validador offline — somente com validação em mais rostos.
4. Calibrar as faixas com **medições antropométricas publicadas** (ler as fontes que não puderam ser acessadas) e, quando houver base, com avaliação profissional.
5. Estender o modo de diagnóstico com comparação lado a lado de dois conjuntos de parâmetros e exportação em lote (continuando sem fotos).

---

## Status do deploy (Netlify) — **PUBLICADO e validado em Chromium; iPhone real ainda não**

**Link:** https://faceform-ai-m02.netlify.app (site `faceform-ai-m02`, id `800197a3-9198-43ec-9f44-965904aba7ef`; último deploy `6b0f54368c77852bb7efeb3b` (com a tela inicial "Como funciona"), estado *ready*).
O site é público (sem senha); o app analisa tudo no navegador e não envia fotos a lugar nenhum.

**O que foi validado no link publicado** (`playwright.deploy.config.ts` + `tests/deploy/deploy.spec.ts`; Chromium real por HTTPS, câmera simulada):

| Verificação | Resultado |
|---|---|
| HTTPS e contexto seguro (`isSecureContext`), HSTS | sim |
| Cabeçalhos `Permissions-Policy: camera=(self)`, `nosniff`, `Referrer-Policy: no-referrer`; CSP restritiva no HTML | presentes |
| Modelo `face_landmarker.task` (3,76 MB) e WASM (14,7 MB) servidos pela própria origem, **mesmo SHA-256 do build local** | íntegros |
| Foto real → análise completa (MediaPipe local) → > 10 medidas | ok |
| WebGL2 no simulador; régua; modo `?diag=1` (pixels alterados > 0,05% com sobrancelha a 100%) | ok |
| Câmera sobre HTTPS (`getUserMedia`, dispositivo simulado) | ok |
| Requisições fora da origem publicada | **zero** |
| Erros de console | 1, conhecido (abaixo); nenhum outro |

**Achado da validação (limitação da plataforma, não do app).** A Netlify injeta no HTML o script do *Netlify Drawer* (`/.netlify/scripts/hud`) e um comentário.
O script tenta executar um trecho inline, que a **CSP do app barra** (é isso que aparece no console: 1 erro). Nada sai da origem e o app funciona normalmente.
`[build.processing] skip_processing = true` **não** remove a injeção (testado); ela é uma opção do site na Netlify, fora do `netlify.toml`.
Para eliminar o erro, desligue o Drawer/injeção nas configurações do site no painel (não consegui por aqui). O teste aceita **somente** esse erro, e só quando a injeção está presente no HTML.

**Pendente (depende de você):**
1. **iPhone real (Safari):** abrir o link, conceder a câmera, capturar a frente, Simulador → arrastar as réguas continuamente (sem salto, sem a página rolar) → `/?diag=1#/simulador` → exportar o JSON. Isto **não** foi testado em dispositivo físico nem em WebKit.
2. **Site duplicado vazio:** `faceform-ai-m02-x2um` (id `44b4c00d-9185-4c61-95af-12a6be6716d4`) foi criado por engano e **não tem deploy**; exclua um dos dois no painel (recomendo apagar o `-x2um`).
3. Se quiser publicar a cada `git push`, ligue o site ao repositório no painel (o `netlify.toml` já está pronto); hoje o deploy foi feito por envio direto.

**Mudanças que fiz no ambiente/conta para publicar (para você saber):**
* Criei na Netlify o site `faceform-ai-m02` (e, por engano, o `-x2um`); nenhum dos 3 sites já existentes foi tocado.
* A pedido seu, escrevi `.claude/settings.local.json` com a regra `Bash(npx -y @netlify/mcp@latest:*)` (arquivo fora do git).
* Criei o ambiente em nuvem pessoal **`faceapp-ai`** (rede limitada) com os hosts `mcp.netlify.com` e `faceform-ai-m02.netlify.app` liberados, e esta sessão passou a usá-lo.
  Se não quiser mantê-lo, apague em Configurações → Ambientes.

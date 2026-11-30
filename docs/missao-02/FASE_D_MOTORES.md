# Missão 02 — Fase D: motores de deformação comparados

Protótipos isolados em `src/core/simulation/experimental/` (**nenhum está ligado ao app**; a RBF segue como motor único):
`tps.ts`, `mls.ts`, `arap.ts`, `compare.ts`. Dados brutos: `dados/comparacao-motores.json`, `dados/rbf-sensibilidade.json`.

## Métodos e fórmulas
| Motor | Fórmula | Característica |
|---|---|---|
| **RBF Wendland C2** (atual) | φ(r)=(1−r)⁴(4r+1) para r<1, 0 caso contrário; u(p)=Σ wᵢ φ(‖p−cᵢ‖/R) | suporte compacto, matriz SPD (Cholesky), interpolação exata |
| **TPS** | U(r)=r² ln r; u(p)=a₀+a₁x+a₂y+Σ wᵢ U(‖p−cᵢ‖) | mínima energia de flexão; **suporte global**; sistema de LU com pivô |
| **MLS** (Schaefer 2006) | wᵢ=1/‖pᵢ−v‖²ᵅ; fᵥ minimiza Σwᵢ‖fᵥ(pᵢ)−qᵢ‖²; modos afim, similaridade, rígido | interpola exatamente; global por padrão; testada também com suporte compacto (peso × (1−d/R)²) |
| **ARAP** (Sorkine & Alexa 2007) | E=ΣᵢΣⱼ wᵢⱼ‖(v′ᵢ−v′ⱼ)−Rᵢ(vᵢ−vⱼ)‖², pesos cotangentes | passo local por rotação polar 2D (θ=atan2(S₁₂−S₂₁, S₁₁+S₂₂)); passo global por Cholesky fatorado uma vez; só na malha |
| **FEM** | não implementado | ver `FEM_VIABILIDADE.md` |

## Corretude dos protótipos (17 testes, `tests/unit/engines.test.ts`)
TPS: kernel, interpolação exata, **reprodução exata de campo afim**, regularização. MLS: interpolação exata, **reprodução exata** de transformação afim,
de similaridade (rotação+escala+translação) e rígida (preserva distâncias), suporte compacto sem controles → 0. ARAP: pesos cotangentes positivos e simétricos,
restrições satisfeitas, **movimento rígido das restrições → solução rígida em todos os vértices com energia ≈ 0**, energia não crescente.

## Metodologia da comparação
As **mesmas restrições do operador real** (controles com deslocamentos e âncoras zero, vértices 0–467) alimentam todos os motores. Métricas nos 468 vértices da malha facial
(região = vértices a ≤ 1,25 R de um controle em movimento): vazamento (|u| longe dos controles), triângulos invertidos e razão mínima de área, rigidez local ‖A−R‖_F por triângulo,
sobreposição do deslocamento pedido, custo por 5.000 pontos. Casos: sobrancelha, queixo (comprimento), malar, mandíbula, contorno, largura alar, projeção do queixo (45°) e envelhecimento +20 anos.

## Resultado agregado (8 casos)
| Motor | Vazamento médio (px) | Vazamento máx. (px) | Triângulos invertidos (soma de 8 casos) | Pior razão de área | Rigidez média | Maior sobreposição de deslocamento | ms / 5.000 pts |
|---|---|---|---|---|---|---|---|
| RBF Wendland C2 (atual) | 0.03 | 0.10 | 5 | -3.52 | 0.053 | 1.00× | 2 |
| TPS (r² ln r, global) | 1.43 | 5.29 | 6 | -3.52 | 0.057 | 1.21× | 7 |
| MLS afim (global) | 2.79 | 14.13 | 8 | -3.52 | 0.063 | 1.81× | 13 |
| MLS similaridade (global) | 1.09 | 2.25 | 7 | -3.52 | 0.064 | 1.00× | 12 |
| MLS rígido (global) | 0.95 | 2.29 | 8 | -3.52 | 0.063 | 1.00× | 13 |
| MLS afim (compacto R) | 0.00 | 0.00 | 14 | -3.52 | 0.089 | 9.48× | 16 |
| MLS similaridade (compacto R) | 0.00 | 0.00 | 18 | -9.48 | 0.086 | 10.67× | 14 |
| MLS rígido (compacto R) | 0.00 | 0.00 | 13 | -9.51 | 0.077 | 10.67× | 14 |
| ARAP (malha, cotangente) | 0.90 | 4.89 | 6 | -3.52 | 0.046 | 1.00× | — |

*Leitura.* Triângulos invertidos que aparecem **idênticos em todos os motores** (razão de área −3,52, em contorno/asa nasal/projeção do queixo) são causados pelas **próprias restrições**
(triângulos finos da silhueta e das narinas entre pontos restritos), não pelo interpolador. Mesmo assim o campo 2D usado no app é avaliado numa grade regular e passa pela verificação de jacobiano.

## Casos-chave
**brow (frontal)** (IPD 118 px, R = 35 px)

| Motor | Vaz. máx (px) | Invertidos | Área mín | Rigidez méd./máx | Máx desloc. (px) |
|---|---|---|---|---|---|
| RBF Wendland C2 (atual) | 0.07 | 0 | 0.63 | 0.078 / 0.89 | 7.8 |
| TPS (r² ln r, global) | 5.29 | 0 | 0.94 | 0.078 / 0.74 | 9.5 |
| MLS afim (global) | 14.13 | 0 | 0.91 | 0.094 / 0.74 | 14.1 |
| MLS similaridade (global) | 2.25 | 0 | 0.81 | 0.076 / 0.74 | 7.8 |
| MLS rígido (global) | 2.29 | 0 | 0.70 | 0.077 / 0.74 | 7.8 |
| MLS afim (compacto R) | 0.00 | 2 | -0.90 | 0.208 / 4.29 | 40.8 |
| MLS similaridade (compacto R) | 0.00 | 0 | 0.12 | 0.122 / 2.64 | 11.0 |
| MLS rígido (compacto R) | 0.00 | 0 | 0.49 | 0.095 / 0.74 | 10.2 |
| ARAP (malha, cotangente) | 4.89 | 0 | 0.84 | 0.075 / 0.74 | 7.8 |

**jaw.intensity (frontal)** (IPD 118 px, R = 53 px)

| Motor | Vaz. máx (px) | Invertidos | Área mín | Rigidez méd./máx | Máx desloc. (px) |
|---|---|---|---|---|---|
| RBF Wendland C2 (atual) | 0.10 | 0 | 0.07 | 0.056 / 2.11 | 5.4 |
| TPS (r² ln r, global) | 0.90 | 0 | 0.73 | 0.059 / 1.38 | 5.4 |
| MLS afim (global) | 0.70 | 1 | -0.35 | 0.071 / 3.15 | 5.4 |
| MLS similaridade (global) | 0.63 | 1 | -0.51 | 0.073 / 3.37 | 5.4 |
| MLS rígido (global) | 0.50 | 2 | -0.84 | 0.071 / 3.85 | 5.4 |
| MLS afim (compacto R) | 0.00 | 0 | 0.87 | 0.050 / 0.73 | 5.5 |
| MLS similaridade (compacto R) | 0.00 | 0 | 0.27 | 0.045 / 2.46 | 5.4 |
| MLS rígido (compacto R) | 0.00 | 1 | -0.23 | 0.047 / 2.92 | 5.4 |
| ARAP (malha, cotangente) | 0.27 | 0 | 0.55 | 0.046 / 1.48 | 5.4 |

**chin.length (frontal)** (IPD 118 px, R = 65 px)

| Motor | Vaz. máx (px) | Invertidos | Área mín | Rigidez méd./máx | Máx desloc. (px) |
|---|---|---|---|---|---|
| RBF Wendland C2 (atual) | 0.03 | 0 | 0.80 | 0.036 / 0.30 | 7.8 |
| TPS (r² ln r, global) | 0.44 | 0 | 0.89 | 0.034 / 0.30 | 7.8 |
| MLS afim (global) | 0.95 | 0 | 0.87 | 0.036 / 0.30 | 7.8 |
| MLS similaridade (global) | 0.56 | 0 | 0.79 | 0.043 / 0.58 | 7.8 |
| MLS rígido (global) | 0.40 | 0 | 0.83 | 0.042 / 0.63 | 7.8 |
| MLS afim (compacto R) | 0.00 | 0 | 0.90 | 0.021 / 0.30 | 7.8 |
| MLS similaridade (compacto R) | 0.00 | 0 | 0.86 | 0.021 / 0.30 | 7.8 |
| MLS rígido (compacto R) | 0.00 | 0 | 0.92 | 0.021 / 0.30 | 7.8 |
| ARAP (malha, cotangente) | 0.01 | 0 | 0.93 | 0.018 / 0.30 | 7.8 |

**envelhecimento +20 anos (frontal)** (IPD 118 px, R = 47 px)

| Motor | Vaz. máx (px) | Invertidos | Área mín | Rigidez méd./máx | Máx desloc. (px) |
|---|---|---|---|---|---|
| RBF Wendland C2 (atual) | 0.00 | 0 | 0.61 | 0.049 / 0.44 | 4.1 |
| TPS (r² ln r, global) | 0.44 | 0 | 0.80 | 0.046 / 0.37 | 4.1 |
| MLS afim (global) | 0.37 | 0 | 0.85 | 0.041 / 1.17 | 4.1 |
| MLS similaridade (global) | 0.48 | 0 | 0.84 | 0.041 / 1.01 | 4.1 |
| MLS rígido (global) | 0.70 | 0 | 0.61 | 0.040 / 0.76 | 4.1 |
| MLS afim (compacto R) | 0.00 | 5 | -2.75 | 0.132 / 4.11 | 38.7 |
| MLS similaridade (compacto R) | 0.00 | 4 | -9.48 | 0.097 / 9.73 | 43.6 |
| MLS rígido (compacto R) | 0.00 | 4 | -9.51 | 0.082 / 9.73 | 43.6 |
| ARAP (malha, cotangente) | 0.88 | 0 | 0.81 | 0.039 / 0.29 | 4.1 |

## Sensibilidade da RBF (item 4.1)
| Raio | Efeito medido |
|---|---|
| ↓ 0,6× R | mais compressão e dobras (mandíbula: 2 triângulos invertidos, razão de área −0,67); vazamento zero |
| 1,0× R (atual) | sobrancelha: razão de área 0,63, vazamento 0,07 px. **Mandíbula: razão de área 0,07 (quase colapso)** |
| ↑ 1,5× R | sobrancelha 0,71; **mandíbula 0,51**, com vazamento máx. 1,06 px (≈ 0,01 DIP) |
| ↑ 2,0× R | área mín. melhor, mas vazamento 2,1 px na mandíbula e rigidez pior |

- **Condicionamento:** estimativa cond ≈ 10¹–5·10⁵ em todos os casos (matriz SPD de Wendland com regularização 1e-10): bem condicionada. Regularização λ = 1e-3 reduz cond de ~1·10⁵ para ~5·10² no queixo ao custo de 0,014 px de fidelidade; **λ = 1e-10 é suficiente**, sem necessidade de alterar.
- **Conflito controle↔âncora:** tratado na Fase C (porta de profundidade); na frontal a fidelidade é 100%.
- **Sobreposição de operações:** a combinação máxima de todos os procedimentos continua injetiva (teste existente) graças à trava de segurança.
- **Ajuste derivado dos dados:** o raio da mandíbula é a calibração que mais melhora o resultado (área mín. 0,07 → ~0,5); será aplicado e testado na Fase E.

## Decisão: qual motor para cada operação
| Operação | Motor | Justificativa medida |
|---|---|---|
| **Todas as operações atuais** | **RBF Wendland C2 (mantida)** | melhor confinamento (vazamento médio 0,03 px; os demais 0,9–2,8 px), sem falhas numéricas, ≈ 2 ms / 5.000 pontos, interpolação exata, sem inversões causadas pelo interpolador |
| Operações locais (sobrancelha, lábios, nariz, olheira) | RBF | TPS e MLS global movem centenas de vértices distantes (sobrancelha: 264–317 vértices > 0,5 px) |
| Mandíbula (piloto, **não habilitado**) | candidato: MLS afim compacto | mandíbula: 0 inversões e razão de área 0,87 contra 0,07 da RBF; mas falha na sobrancelha e no envelhecimento (sobreposição de 9–11×, 14–18 inversões) — só como motor específico e após validação em mais rostos |
| Queixo/contorno (futuro) | candidato: ARAP | rigidez 2× menor no queixo (0,018 contra 0,036); mas só deforma a malha, custa 28–48 ms contra ≈ 1 ms e vaza até 4,9 px na sobrancelha |
| Envelhecimento (global) | RBF (mantida) | TPS/MLS global/ARAP têm razão de área melhor (0,80–0,85 contra 0,61), ganho modesto que não justifica perder o confinamento |
| Validador offline | ARAP | referência de "mais rígido possível" para auditar campos |

A RBF **não foi substituída** (conforme o briefing). Alterações futuras exigem validação em mais rostos, vistas e imagens renderizadas.

## Limitações
- Métricas em vértices da malha de 468 pontos; não substituem a inspeção de imagens renderizadas.
- Um único rosto de referência (frontal) e uma vista sintética oblíqua.
- ARAP e MLS foram implementados de forma direta (sem otimização); os tempos são indicativos.
- Nenhum motor aqui é "clínico": todos são interpoladores geométricos.

# Estudo de viabilidade: camada biomecânica (FEM) para o FACEFORM AI

**Status: estudo, sem implementação.** Nenhum FEM artificial foi criado.

> **Nota sobre as fontes.** O briefing cita artigos de biomecânica facial e de modelos de elementos finitos faciais (PubMed 29027022 e 19275435) e um estudo de TPS e deformação facial (PMC8156749).
> **Não foi possível acessá-los**: o ambiente de execução não resolve os domínios `pubmed.ncbi.nlm.nih.gov` e `pmc.ncbi.nlm.nih.gov` (falha de DNS comprovada). Este documento se baseia em conhecimento geral
> da área e **não atribui conclusões, números ou métodos específicos a esses artigos**. A leitura deles continua pendente e deve ser feita antes de qualquer decisão de investimento.

## Conclusão
- **Não é viável** um FEM com significado clínico a partir de **uma fotografia**. Uma foto não revela osso, gordura, músculo, espessuras nem propriedades mecânicas dos tecidos.
- Um FEM "de aparência", ajustado só à superfície visível, produziria **precisão aparente sem base** e poderia induzir confiança indevida. Por isso **não deve ser implementado nesta fase**.
- Uma camada biomecânica só é defensável como **módulo opcional futuro**, com **dados volumétricos individuais** (TC/CBCT/RM ou escaneamento 3D multivista) e **validação clínica**.

## O que um FEM facial exige
| Componente | O que é necessário | Obtém-se de uma foto? |
|---|---|---|
| Superfície da pele | malha 3D do rosto | **Parcialmente**: a malha de 468 pontos tem profundidade *inferida* (aproximada), não medida |
| Osso (crânio, mandíbula, malar) | geometria 3D, condições de contorno rígidas | **Não** — exige TC/CBCT (ou RM) |
| Gordura (compartimentos superficiais e profundos) | geometria, espessura, volume | **Não** — exige RM ou ultrassom |
| Músculos e SMAS | geometria, inserções, estado (passivo/ativo) | **Não** — exige RM/ultrassom; a ativação não é observável |
| Pele | espessura, pré-tensão, anisotropia (linhas de tensão) | **Não** (a textura sugere, não mede) |
| Ligamentos de retenção | posição e rigidez | **Não** |
| Propriedades dos tecidos | lei constitutiva e parâmetros por região, idade e sexo | **Não** — exige ensaios (indentação, sucção, torção…) ou valores populacionais com grande dispersão |
| Postura/gravidade | posição em que se obteve a geometria (em pé × deitado altera a distribuição) | Parcialmente (a pose da cabeça, não o estado dos tecidos) |

## Pontos técnicos que um FEM biomecânico teria de resolver
1. **Elasticidade e não linearidade.** Tecidos moles são hiperelásticos e quase incompressíveis; a pele é muito mais rígida que a gordura, que costuma ser várias ordens de grandeza mais mole. Um modelo linear só vale para deformações muito pequenas.
2. **Anisotropia.** A pele tem direções preferenciais (fibras de colágeno e linhas de tensão); músculo e fáscia também.
3. **Viscoelasticidade e pré-tensão.** A resposta depende do tempo e de um estado de tensão inicial desconhecido.
4. **Interação entre camadas.** Pele, gordura, músculo e osso deslizam e se ancoram por ligamentos; a modelagem do contato e da ancoragem domina o resultado.
5. **Malhas volumétricas.** Tetraedros em escala de 10⁴–10⁶ elementos para resolução útil; resolução não linear por iterações de Newton.
6. **Carregamentos específicos de cada procedimento.** Preenchedor (expansão de volume com interação gel-tecido; plano de injeção; reologia do produto), toxina (redução de contração ativa), cirurgia (remoção/reposicionamento, sutura, cicatrização, edema). Cada um é um problema distinto.
7. **Custo computacional.** A simulação não linear leva de segundos a minutos; o simulador atual responde a cada movimento de controle em milissegundos. Interatividade exigiria redução de ordem, superfície de resposta pré-computada ou um modelo substituto treinado sobre simulações FEM.

## O que pode e o que não pode ser inferido de fotografias
**Pode (com incerteza declarada):** forma da superfície visível, posição de pontos anatômicos, proporções e simetria, luz/sombra, textura, expressão, pose.
**Não pode:** espessura dos tecidos, estrutura óssea, volumes de gordura, estado muscular, propriedades mecânicas, causa de uma depressão (osso, gordura ou pele), resposta individual a um procedimento, durabilidade.

## Validação necessária para qualquer modelo biomecânico
- Comparação com **escaneamento 3D antes/depois** de procedimentos reais (erro em milímetros), em coortes, com análise de reprodutibilidade.
- Estudo clínico aprovado por comitê de ética e protocolo pré-definido.
- Enquadramento regulatório de **software como dispositivo médico** (no Brasil, a ANVISA — verificar a norma vigente) antes de qualquer uso clínico ou de afirmação de resultado.

## Roteiro sugerido (se houver decisão de avançar)
| Etapa | Entrega | Dados | Observação |
|---|---|---|---|
| 0 (hoje) | RBF + telemetria + calibração por faixa operacional | foto | geometria ilustrativa, **sem validação clínica** |
| 1 | Modelos estatísticos de forma (PCA/3DMM) para estimar superfície e incerteza | foto + base pública licenciada | ainda não é biomecânica |
| 2 | Modelo de superfície com espessuras típicas (massa-mola/PBD) | foto + espessuras populacionais | didático, **não clínico** |
| 3 | FEM volumétrico personalizado ou modelo substituto (redução de ordem/ML) | TC/RM do próprio paciente | só com dados do paciente e processamento local |
| 4 | Validação clínica e regulatória | estudos | pré-requisito para qualquer alegação de resultado |

## Riscos de um "FEM de fachada"
Falsa precisão, falsa confiança do usuário, expectativas irreais e responsabilidade técnica e legal. A interface atual já declara "geometria / ilustrativo / sem validação clínica"; um FEM sem base **enfraqueceria** essa honestidade.

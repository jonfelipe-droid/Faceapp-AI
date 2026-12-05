# Aesthetic — plano de adaptação aprovado (FaceForm AI → Aesthetic)

Evolução do FaceForm AI para a experiência **Aesthetic Signature (A + C)**, preservando motores, cálculos,
calibração e funcionalidades. Não é uma reconstrução.

## Checkpoints de segurança

| Checkpoint | Commit | Estado |
|---|---|---|
| Antes da adaptação Aesthetic | `026166d` (tag local `checkpoint-pre-aesthetic`) | 338/338 unitários · 62/62 E2E · tipagem e build aprovados |

O proxy deste ambiente só aceita envio da branch de trabalho (tags são recusadas); o commit acima está no
GitHub e é o ponto de retorno. Cada etapa abaixo termina com um commit próprio e as suítes completas verdes.

## Decisões aprovadas

1. **Sem pontuação geral** de beleza ou harmonia (nem por categoria). Só indicadores técnicos reais: medidas,
   proporções, simetria, estrutura, pele — com faixa de referência, origem e confiança.
2. **Tema híbrido:** zona **clara** (nude, champagne, bege) na apresentação, personalização, consentimento e
   captura; zona **técnica** (azul profundo, azul acinzentado, grafite) em processamento, diagnóstico,
   medidas, 3D, simulação e Future Face. Dourado só em detalhes. Contraste WCAG AA.
3. **Relatório:** PDF gerado por **biblioteca** (dependência justificada; tipografia, fotos, tabelas, paginação,
   identidade) + **compartilhamento nativo** do aparelho (WhatsApp, e-mail…), com fallback de download.
   Opção de incluir fotos (e mapas de pontos). Sem links próprios.
4. **Nome:** "Aesthetic" em toda a experiência visível. Identificadores internos preservados
   (`faceform.*` no localStorage, `faceform-secure` no IndexedDB, `__faceform` dos testes, URL atual da Netlify).
5. **Equilíbrio de base:** só uso técnico interno — fora do app, do PDF e do JSON exportado.
6. **Consentimento** antes da primeira captura, separado em: idade, processamento, armazenamento opcional e
   autorização de compartilhamento (a cada envio). Privacidade acessível desde a entrada. Nenhuma foto é acessada
   ou processada antes da autorização.
7. **Presets** (Natural/Equilibrado/Definido): **não** nesta fase. Só as réguas existentes.
8. **Imagens:** ilustrações SVG na captura guiada; composição elegante na apresentação com espaços para fotos
   editoriais licenciadas no futuro; fotos reais do usuário nas análises.

## Preservação (não alterar sem justificativa técnica)

Motor de visão (MediaPipe local + TTA), captura guiada e suas **17 verificações de qualidade**, as **5 vistas**,
importação, vídeo e marcação manual, medidas com proveniência, simetria, pele, harmonia, simulação e calibração,
envelhecimento, 3D, persistência cifrada, guarda de saída e CSP, exportações HTML/JSON/impressão.

## Etapas

| Etapa | Conteúdo | Tipo | Complexidade |
|---|---|---|---|
| E0 | Checkpoint e plano | — | P |
| E1 | Zonas de cor, logo, tipografia, renomeação visível | Visual | M |
| E2 | Entrada, personalização, consentimento contextual, espaço para pagamento futuro | Estrutural | M |
| E3 | Captura sequencial sobre o modo guiado existente | Fluxo | G |
| E4 | Processamento com etapas reais | Estrutural | M |
| E5 | Diagnóstico em cartões, sem nota geral | Visual | M |
| E6 | Simulação e Future Face na zona técnica | Visual | P-M |
| E7 | Relatório PDF + compartilhamento nativo | Estrutural | G |
| E8 | Privacidade/LGPD | Texto | P-M |
| E9 | Navegação e responsividade | Visual | M |
| E10 | Validação final, aparelhos e deploy | Teste | M |

## Dependência adicionada (E7)

| Pacote | Versão (fixa) | Licença | Por quê | Custo |
|---|---|---|---|---|
| `pdfmake` | 0.3.14 | MIT | PDF com tipografia própria, tabelas com cabeçalho repetido, paginação ("Página x de y"), fotos e quebras controladas — o que `window.print()` não garante entre navegadores/iPhone | módulo à parte, carregado só ao gerar o PDF (~289 KB gzip); nada na abertura do app |

Fontes do PDF: Inter Light/Regular/SemiBold (SIL OFL 1.1), subconjunto Latin gerado a partir de `fonts-inter` 4.0
(~88 KB cada), em `public/fonts/pdf/` com a licença ao lado. São buscadas na própria origem do app; a política de
URL do pdfmake recusa qualquer outra, e a CSP/guarda de saída seguem iguais (`connect-src 'self'`).

## Registro de execução

| Etapa | Commit | O que entrou | Testes ao final |
|---|---|---|---|
| E0 | `86b1e30` | este plano e o checkpoint | — |
| E1a | `2fdbfbc` | cores em variáveis (sem mudança visual) | suítes completas |
| E1b+E2 | `f27c578` | zonas clara/técnica, marca, Inter, entrada, voz, consentimento em 4 partes | suítes completas |
| E3 | `6984794` | captura sequencial guiada das 5 vistas | 348 unitários · 73 E2E |
| E7–E8 | `f22bb1d` | PDF (pdfmake) + folha nativa de compartilhamento; aviso de privacidade | 352 · afetados 31/31 |
| E4 | `94d0cfe` | "Analisando seu rosto" com etapas reais | afetados verdes |
| E5 | `6712880` | diagnóstico em cartões; equilíbrio de base fora do app/JSON; zoom pela roda não rola a página | 355 · 80 E2E |
| E6 | `55da94e` | "Simulando: …" no simulador | afetados verdes |
| E9 | `937edde` | vírgula decimal nos textos exibidos; respiro sob o topo no celular; "Simulando" com altura fixa (réguas estáveis); revisão em iPhone SE/15, iPad e desktop sem rolagem horizontal | 355 · 76 E2E + 22 reexecutados após a correção |
| E10 | (ver log) | publicação na Netlify (deploy `6b12a3c3…`, https://faceform-ai-m02.netlify.app) | validação do site publicado 1/1; PDF com fotos gerado no site real (7 págs.), sem requisições externas |
| E11 | (ver log) | entrada com fotografia editorial em tela cheia; jornada Perfil → Privacidade → Captura (indicador de etapas, foto editorial, cartões de perfil com fotos, quatro cartões de consentimento com ícone e interruptor) | lógica de consentimento intacta; sem esferas/rostos geométricos como protagonistas; sem rolagem horizontal em 375×667 |
| C1 | (ver log) | leitura facial contínua (scanner): modos individual (câmera frontal) e profissional (câmera traseira), 5 vistas automáticas com validação de pose, estabilidade, nitidez, luz, expressão e rastreamento; detalhes em `docs/aesthetic/CAPTURA-SCANNER.md` | unitários + E2E com câmera simulada; teste em aparelho real pendente |
| C2 | (ver log) | reestruturação da experiência de captura: preparação → scanner em tela cheia (linha central luminosa, contorno, seta orbital 3D, indicadores Posição/Luz/Nitidez reais) → revisão (Refazer leitura / Aceitar e continuar → análise); ferramentas antigas recolhidas em "Outras formas de captura"; detalhes em `docs/aesthetic/CAPTURA-SCANNER.md` §7 | unitários + E2E com câmera simulada (12 cenários do scanner); teste em aparelho real pendente |
| C3 | (ver log) | tolerância de captura por vista (`VIEW_TOLERANCE` em `scanSession.ts`): frontal inalterada; oblíquas e perfis +10% de centralização e deslocamento; detalhes em `docs/aesthetic/CAPTURA-PENDENCIAS.md` | unitários (22) + E2E do scanner |

### Pendências conhecidas

- Teste em iPhone/Android **reais** (câmera, folha de compartilhamento, salvar PDF no Safari): só emulado aqui.
- O vídeo do app atual não chegou; a revisão foi feita sobre o próprio app.
- O script "Drawer" que a Netlify injeta no HTML é barrado pela CSP (1 aviso no console): desligar nas
  configurações do site na Netlify. Há um site duplicado (`-x2um`) que pode ser excluído.
- Fotos da tela de personalização (feminino/masculino/neutro) em `src/assets/voice/`, fornecidas pelo cliente; confirmar a licença de uso. Foto editorial da entrada/jornada em `src/assets/editorial/` (fornecida pelo cliente; confirmar licença); o bloco 4 (compartilhamento) segue informativo, sem interruptor, para preservar a regra "autorizado a cada envio"; monetização só como espaço no fluxo.

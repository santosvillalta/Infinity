# Infinity AI — progresso da sessão autônoma (AI-02 → AI-10)

> [Índice da documentação](../README.md) › **Histórico das etapas**

> Autorização do dono (2026-10-10): desenvolver as etapas restantes **sem merge**, sem produção, sem dado comercial real,
> sem atualizar dependências; migrations/reset só em banco descartável. Decisões de produto padrão em §2.
> A IA **não** é requisito do lançamento inicial da loja.

## 0. Base e ambiente
| Item | Valor |
|---|---|
| Branch | `claude/infinity-ai-complete` (empilhada sobre `claude/infinity-ai-block1-proposals`, PR #19, `f8a2830`) |
| Cadeia | `main` `e8d483a` → #15 (R1/R2) → #17 (arquitetura) → #19 (Bloco 1) → esta branch |
| Banco de teste | container descartável `infinity-ai-night-pg` (porta 5437, `infinity_ai_night_test`) |
| Provedor de IA | só o simulador `fixture` e provedores falsos nos testes — **R-61 continua aberto** (sem chave real) |
| Linha de base | Vitest da IA: 7 arquivos / 98 testes verdes antes de qualquer mudança |

## 1. Mapa das etapas do dono → implementação
| Etapa | Estado ao começar | O que esta sessão faz |
|---|---|---|
| AI-00 Arquitetura | feito (R1 + `AI_AGENT_ARCHITECTURE.md`) | atualizar o doc com o que for implementado |
| AI-01 Somente leitura | feito (11 ferramentas) | — |
| AI-02 Análise cruzada | parcial | ferramentas novas: funil/conversão, procura × venda, variação de margem por produto, demanda de busca, comparação de canais |
| AI-03 Contexto da tela | não iniciado | contexto vindo da tela (produto/pedido/orçamento) **resolvido no servidor**, chip visível e removível, alvo sempre confirmado; botões "Analisar com o Infinity AI" nas telas |
| AI-04 Propostas | feito (Bloco 1) | — |
| AI-05 Escritas de baixo risco | não iniciado | infraestrutura de EXECUÇÃO (claim + epoch/lease + reconferência na transação do efeito + reconciliação), permissões `ai.execute.*`, flags por ação; primeira ação: rascunho de produto; edição de texto de produto |
| AI-06 Produtos/preços/promoções | não iniciado | promoção executável (travas nos escritores de preço/custo/promoção), proposta de preço por canal |
| AI-07 Estoque/pedidos/manutenção | não iniciado | entrada de estoque executável (movimento com referência idempotente), status operacional de pedido, cancelamento só proposta, etapa de orçamento de manutenção |
| AI-08 Áreas sensíveis | não iniciado | política explícita por domínio (pagamento/estorno/NF-e/permissões/mensagens: só leitura/proposta, nunca execução) + leitura de saúde das integrações |
| AI-09 Proativo | não iniciado | varredura determinística (sem chamar a IA) → alertas no painel/Centro de Atenção |
| AI-10 Hardening | não iniciado | red team (injeção, abuso de ferramenta, fuzz de argumentos), concorrência, falha de provedor, custo, observabilidade, roteiro de homologação R-61 e rollout gradual |

## 2. Decisões de produto aplicadas (padrões aceitos pelo dono)
- Execução exige permissão nova `ai.execute.<domínio>` (separada de `ai.propose.*`), só admin.
- Evidência de execução fica guardada como auditoria (sem expurgo).
- Prazos relativos ("por cinco dias") continuam exigindo data/hora explícitas.
- Desconto: teto de 30% por proposta (configurável); margem mínima pedida bloqueia o item.
- Cancelar pedido: só proposta, sem execução. Status operacional (preparação/expedição) executável.
- Pagamentos/estornos/NF-e/permissões/mensagens externas: só leitura/proposta.
- Proativo: só no painel/Centro de Atenção, sem e-mail/WhatsApp, sem chamar a IA automaticamente.

## 3. Princípio estrutural mantido
`src/modules/ai/agent/` (o que conversa com o modelo) **nunca** importa função de escrita (teste estático). A execução
fica em `src/modules/ai/actions/`, chamada só pela rota de confirmação (clique humano, com fingerprint), nunca pelo modelo.

## 4. Registro por etapa

### AI-02 — análise cruzada · IMPLEMENTADO · VALIDADO LOCALMENTE
**Análise de impacto.** Só leitura. Arquivos: `read-tools.ts` (+5 ferramentas), `contract.ts` (famílias de indicador
`conversao`/`sessoes`/`busca`, regras do plano para perguntas de causa, `chat-r4`), `chat.service.ts` (mensagem de escopo),
`ia/page.tsx` (exemplos), simulador `fixture-provider.ts`, `analytics.service.ts` (aditivo: `untrackedPurchases` exportada —
`getFunnel` passa a usá-la, mesmo SQL —, e `moneyByProduct` devolve também tarifas/frete/imposto que já calculava). Nenhuma
migration, nenhuma permissão nova, nenhum service de escrita. Rollback: reverter o commit.

| Ferramenta | Permissão | Fonte reaproveitada | Pergunta do dono |
|---|---|---|---|
| `funil_de_conversao` | finance.read | `funnelFor` (23C.2) + `untrackedPurchases` | "por que a conversão caiu?" — etapa que mais piorou (p.p.), por dispositivo, compras sem rastreio |
| `procura_sem_venda` | finance.read + products.read | `productStats` + limites de `config/insights` (mesma regra do motor) | "boa procura e pouca venda" — com carrinho, unidades (todos os canais), disponível, situação |
| `variacao_de_margem` | finance.read + costs.read | `periodTotals` + `moneyByProduct` | "onde a margem piorou?" — decomposição por unidade-base: preço, custo, tarifas+frete+imposto |
| `demanda_de_busca` | finance.read | `searchFunnel` + `topQueries` (24B.2.5) | o que procuram e não encontram; termo com dado pessoal é omitido |
| `insights_do_periodo` | finance.read | `getInsights` (23D.1) | "o que merece atenção?" |

Honestidade mantida: nenhuma ferramenta afirma causa (nota fixa "mostra ONDE e QUANTO mudou"), custo ausente nunca vira
zero (produtos fora da comparação são contados), amostra pequena vira aviso, Mercado Livre sem visitas/conversão dito
explicitamente. Variação de taxa em **pontos percentuais** (`fmtPp`), nunca confundida com variação percentual.

**Testes:** `tests/db/ai-analysis.test.ts` (10): números exatos de funil (30,7% × 39,3%, −8,6 p.p., etapa
"Iniciou pagamento → Comprou: 84,6% → 66,2%"), amostra pequena, regra de procura igual à do motor, decomposição de margem
(preço −20% com custo igual), produto sem custo excluído e contado, permissão de custo (ferramenta não oferecida e recusada
se o modelo pedir), termo de busca com e-mail omitido, ponta a ponta com o simulador para as 5 perguntas, hash comercial
idêntico, validação recusa número de conversão associado a "pedidos". `ai-chat.test.ts` atualizado (16 ferramentas).
Resultado: `ai-analysis` + `ai-chat` + `ai-chat-r2` = 45/45. Typecheck e lint limpos.

### AI-03 — contexto da tela · IMPLEMENTADO · VALIDADO LOCALMENTE (inclusive visual)
**Análise de impacto.** Leitura + UI. Sem migration (o contexto usado fica no `result` JSON da interação, já limitado a
64 KB por CHECK). Arquivos novos: `agent/screen-context.ts` (entrada, resolução, permissão por tipo, link de entrada,
detecção de referência "este/esse/aqui"), `agent/targets.ts` (`resolveSku` movido de `proposal-tools.ts`, reexportado —
mesma função). Alterados: `read-tools.ts` (+3 leituras com alvo; `ToolCtx.screen`; erro `NeedsInfo`), `chat.service.ts`
(`context` na entrada, resolvido no servidor, só `{tipo, rótulo}` ao plano, `NeedsInfo` ⇒ esclarecimento `kind: "query"`,
`context` no resultado e na auditoria), `proposal-tools.ts` / `proposals.service.ts` (`usar_produto_da_tela`), `contract.ts`
(regra do plano), simulador, `ai-chat.tsx` (chip "Contexto da tela" com Remover, "Contexto da tela nesta pergunta" em cada
resposta, texto de esclarecimento genérico para leitura), `ia/page.tsx` (`?ctx=`, sugestões por tipo, aviso de contexto
ignorado), páginas de produto/pedido/orçamento (botão "Analisar com o Infinity AI" — só com `ai.query` + permissão do dado +
IA ligada; com `AI_CHAT_ENABLED=false`, o padrão, nada muda nessas telas). Rollback: reverter o commit.

| Regra | Como é garantida |
|---|---|
| navegador não é confiável | só `{tipo, id}` (Zod estrito); o servidor relê o item com a permissão ATUAL; sem acesso/inexistente ⇒ descartado (nem a existência vaza) |
| id nunca vai ao modelo | o plano recebe `contexto_da_tela: {tipo, rotulo}`; quem troca "usar_contexto" pelo alvo é o servidor |
| alvo sempre confirmado | toda resposta mostra "Contexto da tela nesta pergunta" e a limitação "Alvo: …"; propostas ganham o aviso `via_screen` |
| escrito vale mais que a tela | SKU/número na pergunta é usado e a resposta diz que o item da tela foi ignorado |
| "deste produto" só com referência | proposta com `usar_produto_da_tela` exige produto na tela **e** palavra que aponte para ele; senão, pergunta |
| sem dado de cliente | `situacao_pedido`/`situacao_orcamento` selecionam só número, situação, datas, valores e contagens (teste com nome/e-mail/telefone/endereço/notas plantados) |

Novas leituras: `analise_produto` (situação, preço no site, estoque, procura/conversão, vendas, margem com custo, o que
falta para publicar), `situacao_pedido`, `situacao_orcamento`.

**Testes:** `tests/db/ai-context.test.ts` (13) — parâmetro de URL, permissão por tipo, link de entrada, referência,
contexto no plano sem id, alvo da tela anotado, SKU escrito prevalece, sem alvo ⇒ pergunta (sem 2ª chamada), contexto
sem permissão descartado, pedido/orçamento sem PII, número inexistente, proposta com produto da tela (aviso), proposta sem
referência ⇒ pergunta, sem contexto ⇒ pergunta, ponta a ponta com o simulador. Suítes da IA: 130/130.
**Visual (dev server + banco E2E descartável, 800 px e 375 px):** botão no produto; chip e sugestões; resposta com
contexto e alvo; "Remover" tira o chip, limpa a URL e devolve o foco; sem contexto ⇒ "Qual produto?"; pedido pelo contexto.
Achado e corrigido: valor longo (nome do produto) vazava do balão no celular por `whitespace-nowrap` — agora só valores
curtos não quebram. Observado e **não** alterado (fora do escopo, vem do layout do painel): aviso de `key` do React no
`AdminShell` em modo dev.

### AI-05 — execução confirmada (infraestrutura + ações de baixo risco) · IMPLEMENTADO · VALIDADO LOCALMENTE (inclusive visual)
**Análise de impacto (alto risco: migration + escrita comercial).**
| Área | Mudança | Risco / mitigação |
|---|---|---|
| Migration `20261027120000_ai_proposal_execution` | estados de execução + `epoch`/`lease_until`/`confirmed_*`/`executed_at`/`result`/`error_code` em `ai_proposals` (CHECKs de coerência); 9 permissões novas (`ai.execute.*`, `ai.propose.prices/orders/quotes`) só para admin; settings `ai.actions.enabled` e `ai.actions.paused`; colunas NULL `products.source_proposal_id` e `promotions.source_proposal_id` (únicas, sem FK) e índice único de movimento `ai_proposal` | aditiva; nenhuma linha comercial existente muda. Rollback FUNCIONAL (flags) preferido; rollback de schema `docs/rollback/20261027120000_ai_proposal_execution.down.sql` recusa se já houve execução ou efeito (evidência não é apagada). Os rollbacks do Bloco 1 passaram a recusar enquanto esta migration estiver aplicada |
| `products.service.ts` | `createProduct`/`updateProduct` passam a delegar o corpo da transação a `createProductTx`/`updateProductTx` (mesma validação, mesma auditoria; a variante aceita a transação do executor e a marca da proposta) | comportamento do painel idêntico (suíte completa); auditoria ganha `via/proposalId` só quando vem da IA |
| `src/modules/ai/actions/` (novo) | `policy.ts` (matriz de ações: executável, risco, permissões, irreversível, só-banco, como desfazer), `handlers.ts` (reconferência com alvo travado + efeito pelo service de domínio + busca do efeito pela marca), `executor.ts` (confirmação, claim, transação do efeito, falha, reconciliação) | o agente NÃO importa executor nem handlers (teste estático); handlers só usam variantes `*Tx` de uma lista fechada; sem IA/rede/SQL livre |
| Rota `POST /admin/ia/propostas/confirmar` | único ponto de entrada da execução | mesmas defesas HTTP (origem, JSON, tamanho, usuário relido) |
| Job `reconcile-ai-proposals` (60 s) | encerra execuções interrompidas | nunca repete a ação |
| Tela | cartão com "Confirmar e executar", ciências exigidas, 2ª confirmação se irreversível, estados executando/executada/falhou/precisa de revisão/mudou; interruptores na `/admin/ia` (execução global e pausa por ação) | texto sempre explícito; nada só por cor |
| Flag de deploy `AI_ACTIONS_ENABLED` | padrão **false** | com ela desligada nada é executável (a prévia continua igual ao Bloco 1) |

**Garantias e onde estão provadas** (`tests/db/ai-execution.test.ts`, 20):
- só o clique com a impressão digital da prévia executa; "confirmo" no chat não muda a proposta;
- flag, interruptor e pausa por ação; preparar ≠ executar (`ai.execute.*` + permissão do domínio); permissões diferentes das da prévia ⇒ preparar de novo; outro usuário ⇒ 404; impressão errada, vencida, com bloqueio ⇒ recusa — sempre sem efeito;
- prévia desatualizada: o FILTRO pega edição feita no painel antes da confirmação; a RECONFERÊNCIA dentro da transação pega a edição feita DEPOIS do filtro e do claim (corrida real, via gancho de teste); escritor concorrente do mesmo produto espera a trava e aplica depois (ordem provada pela auditoria);
- 5 confirmações simultâneas ⇒ 1 efeito e 1 evento; falha depois do efeito e antes do commit ⇒ o efeito é desfeito junto; SKU tomado entre a reconferência e o efeito ⇒ o banco recusa e nada é criado;
- queda entre o claim e o efeito ⇒ a reconciliação só age após o lease, revoga o epoch e marca falha; FENCING: executor antigo que retoma depois da revogação não grava; rede de segurança acha o efeito pela marca;
- evidência executada não é expurgada (propostas sem efeito, sim); CHECK recusa estados de execução incoerentes; rota de confirmação (origem, sessão, autoria, corpo estrito, `no-store`).
Rollback: `tests/db/ai-execution-rollback.test.ts` (4) + `ai-proposals-rollback.test.ts` atualizado (ordem documentada).

**Ações executáveis nesta etapa:** `rascunho_produto` (cria RASCUNHO não publicado e marcado para revisão; desfazer = arquivar)
e `editar_texto_produto` — proposta nova: troca do nome e/ou da descrição curta com o texto EXATO escrito pelo usuário
(vinculado à pergunta), antes → depois, aviso quando o produto está publicado; desfazer = nova edição.
**Visual:** pedido "Troque o nome deste produto para "…"" com o produto da tela → cartão com antes → depois, avisos e
"Confirmar e executar" → "Ação executada" com resumo, data, link e como desfazer; conferido no banco (efeito, auditoria
com ator = pessoa, `epoch` 1). Ajustes feitos na conferência: texto de abertura do chat agora diz quando a execução está
disponível; lista de conversas sem rolagem horizontal com título longo.
**Suíte completa (Vitest) após a AI-05:** 1403 ✓ / 6 ✗ → 3 eram de ambiente (`APP_ENCRYPTION_KEY` ausente no `.env.test`
local; com a chave de teste, 13/13), 1 era a lista fechada de jobs (`reconcile-ai-proposals` acrescentado ao teste) e 2 são
as conhecidas do Windows registradas pela sessão anterior (regex com `\n` em arquivo CRLF; sem o comando `zip`).

### AI-06 — produtos, preços e promoções · IMPLEMENTADO · VALIDADO LOCALMENTE
**Análise de impacto (alto risco: preço e promoção da loja).**
| Área | Mudança | Risco / mitigação |
|---|---|---|
| Pré-requisito §7.1 — escritores de preço/custo/promoção | `setChannelPrice` (via `setChannelPriceTx`), `setPriceTiers`, `setProductCost`, `savePromotion` (via `savePromotionTx`), pausar/encerrar/cancelar agendamento e reativar passam a TRAVAR as linhas dos produtos afetados (ordem de id) dentro da própria transação | mesma ordem de travas do checkout (`reserve`) ⇒ sem deadlock; pausar/encerrar travam produtos ANTES da promoção (mesma ordem da publicação); transações curtas. Sem isso a reconferência de promoção/preço não seria atômica |
| `promotions.service.ts` | `savePromotion` = `prepareSave` (validação, sem mudança) + `savePromotionTx`; `lockPromotionTargets`; `preparedPublication` (publicação nova a partir de prévia recalculada, mesmas regras: sem bloqueio, cada ciência confirmada) | comportamento do painel idêntico |
| `pricing.service.ts` | `setChannelPriceTx`; `estimateMargin` aceita `priceCents` opcional (margem de preço hipotético com a MESMA fórmula) | aditivo |
| Promoção executável | handler reconfere com os produtos travados: recalcula a prévia do domínio e exige a MESMA impressão digital; sem bloqueio novo; margem mínima pedida ainda atendida; publica via `savePromotionTx` com `source_proposal_id` | ciências do domínio (`ack:*`) exigidas no clique; teto de **30%** (decisão do dono) vira bloqueio no preparo |
| Proposta nova `preco_canal` | troca do preço REGULAR de uma opção de venda no site, com o valor EXATO escrito (vinculado à pergunta; nunca calculado); opção ambígua ⇒ pergunta; bloqueios: prejuízo, corte acima de 30%, regular ≤ promocional manual/atacado; avisos: aumento acima de 30%, promoção ativa, sem custo, produto não publicado; margem abaixo do mínimo ⇒ ciência | só o regular muda (promocional manual, atacado, situação mantidos); reconferência compara preço (inclusive `updated_at`) e custo com o produto travado |

**Testes:** `tests/db/ai-execution-commerce.test.ts` (10) — promoção publicada = prévia do domínio (agendada, marca, auditoria
com impressão), teto de 30%, ciência de margem exigida, filtro (custo mudou), reconferência na transação (preço mudou depois
do claim), escritor de preço concorrente ESPERA a trava e aplica depois (ordem pela auditoria), preço: só o regular muda
(atacado intacto, histórico de preço gravado), prejuízo + corte acima do teto bloqueiam, preço igual não vira proposta,
valor não escrito ⇒ pergunta, opção ambígua ⇒ pergunta, custo alterado depois do claim ⇒ "mudou". Suítes da IA + domínio:
214/214. Typecheck e lint limpos.

### AI-07 — estoque, pedidos e manutenção · IMPLEMENTADO · VALIDADO LOCALMENTE
**Análise de impacto (alto risco: estoque e pedidos).**
| Área | Mudança | Risco / mitigação |
|---|---|---|
| `inventory.service.ts` | `recordMovement` delega a `recordMovementTx` (produto travado, movimento + auditoria; a variante relê o produto já travado) | painel idêntico; com referência `ai_proposal` o índice único impede um 2º movimento da mesma proposta |
| `orders.service.ts` | `changeOrderStatus` = validação + `changeOrderStatusTx` (todas as revalidações com o pedido travado: máquina de estados, exceção de estoque, estorno pendente, expedição, cancelamento solicitado) + `sendStatusEmails` DEPOIS do commit | painel idêntico (o e-mail já saía depois do commit) |
| `quotes.service.ts` + `config/quote-status.ts` | máquina de estados do orçamento movida para `config/` (reexportada pelo service — fonte única, legível pela IA sem importar o service); `changeQuoteStatusTx` passa a TRAVAR o orçamento e revalidar a transição dentro da transação | o painel ganha a trava (outra aba que mudou a etapa no meio é pega) |
| Executor | `afterCommit` dos handlers: efeito externo do domínio (e-mail de "enviado") roda só depois do commit; nunca quando a transação falha | provado: queda antes do commit ⇒ nenhum e-mail |
| Entrada de estoque executável | reconferência compara saldo físico, reservado, tipo e situação com o produto travado; efeito = movimento `in_` com nota "Infinity AI: <motivo>" | nunca edita saldo; desfazer = estorno do movimento na tela de estoque |
| Proposta nova `status_pedido` | "em preparação" (pago → em preparação) ou "enviado" (exige expedição registrada); bloqueios: transição inválida, exceção de pagamento aberta, estorno pendente, sem expedição, cancelamento solicitado; "enviado" exige ciência `ack:customer_email` | o service de domínio revalida tudo na execução |
| Proposta nova `cancelar_pedido` | SÓ PRÉVIA (decisão do dono): o que aconteceria (reserva liberada, cobrança encerrada por melhor esforço, e-mail), link "Abrir o pedido #N para cancelar"; pago ⇒ bloqueio "exige estorno" | política `executable: false`; a confirmação direta é recusada (`not_executable`) |
| Proposta nova `etapa_orcamento` | "em análise" ou "recusado" (decisões internas sem efeito externo); transição inválida bloqueia | reconferência compara etapa e `updated_at` com o orçamento travado |
| Cartão | link da prévia (`preview.link`, sempre `/admin/...`) | — |

Número do pedido/orçamento e a situação/etapa pedidas precisam estar ESCRITOS na pergunta (ou o item aberto na tela com
"este pedido/orçamento"); valor do modelo diferente ⇒ pergunta.

**Testes:** `tests/db/ai-execution-ops.test.ts` (10) — entrada = 1 movimento com referência (índice único recusa o 2º),
saldo alterado depois do claim ⇒ "mudou" com os números novos; pedido pago → em preparação (auditoria, sem e-mail);
enviado sem expedição bloqueia, com expedição exige a ciência do e-mail, queda antes do commit ⇒ nada e nenhum e-mail,
execução normal ⇒ enviado + 1 e-mail depois do commit; situação alterada depois do claim ⇒ "mudou"; número/situação não
escritos ⇒ pergunta; cancelar = só prévia (link, irreversível, recusa direta), pago ⇒ bloqueio; orçamento novo → em análise
→ recusado, transição inválida bloqueia, orçamento editado depois do claim ⇒ "mudou".
**E2E:** `tests/e2e/infinity-ai-proposals.spec.ts` reescrito para o fluxo com execução (`AI_ACTIONS_ENABLED=true` no
ambiente do Playwright): prévia → nada muda até o clique → cancelar/preparar de novo → "confirmo" no chat não executa →
"Confirmar e executar" → "Ação executada" e a próxima prévia já lê o saldo +10; celular 390/320 com botões de 44 px.
`infinity-ai.spec.ts` ajustado à nova mensagem de recusa.

### AI-08 — áreas sensíveis · IMPLEMENTADO · VALIDADO LOCALMENTE
**Decisão do dono aplicada:** pagamentos, estornos/reembolsos, nota fiscal, usuários/permissões, mensagens a clientes,
logística externa, integrações/credenciais e exclusão de dados = **só leitura/proposta, nunca execução pelo assistente**.
| Área | Mudança | Risco / mitigação |
|---|---|---|
| `actions/policy.ts` | `SENSITIVE_DOMAINS` (8 domínios, cada um com o que é permitido, mensagem fixa e a tela certa) + `sensitiveDomainOf` | nenhuma ferramenta de proposta nem handler alcança esses domínios (teste estático sobre catálogo, política e handlers) |
| `chat.service.ts` | pedido de alteração numa área sensível recebe a política do domínio + a tela certa (texto do servidor, sem 2ª chamada à IA); auditoria com `change_request:<domínio>` | nada gravado como proposta |
| Leitura nova `saude_integracoes` | a MESMA verificação da tela de status (`runReadiness`): pronto / atenção / faltando, provedor de IA e o aviso R-61; exige `settings.write` | nunca devolve valor de segredo (teste com um token falso no ambiente) |

**Testes:** `tests/db/ai-sensitive.test.ts` (6, junto com a guarda da AI-10).

### AI-09 — agente proativo · IMPLEMENTADO · VALIDADO LOCALMENTE (inclusive visual)
**Decisão do dono aplicada:** avisos só no painel e no Centro de Atenção; sem e-mail/WhatsApp; **nunca chama a IA
automaticamente** (os alertas são calculados pelo servidor, determinísticos).
| Área | Mudança | Risco / mitigação |
|---|---|---|
| `src/modules/ai/proactive/alerts.ts` | `proactiveAlerts(user)`: pedidos com despacho atrasado, dinheiro a conferir, pós-venda aguardando, atendimento aguardando, orçamentos parados há mais de 2 dias, produto à venda sem estoque, queda de faturamento (7 dias × 7 anteriores, com base mínima), queda de margem (p.p.), execução da IA em revisão | só leitura; cada alerta exige a permissão do dado (sem permissão nem a contagem aparece); sem base suficiente não há alerta de tendência (sem ruído); limiares em `config/ai.ts` (`AI_PROACTIVE`) |
| `components/admin/ai-alerts.tsx` | cartão de alertas com "Abrir" (tela certa) e, quando cabe, "Perguntar ao Infinity AI" (`/admin/ia?q=…`, só PREENCHE a pergunta — nada é enviado sozinho) | links com 44 px de altura no celular |
| `/admin/ia` e `/admin/atencao` | "O que merece atenção agora" (com a IA ligada, sem conversa aberta) e "Alertas do Infinity AI" no Centro de Atenção (quem tem `ai.query`) | falha ao calcular ⇒ a tela abre sem os alertas |

**Testes:** `tests/db/ai-proactive.test.ts` (3) — loja sem pendências = nenhum alerta; cenário com atraso, ruptura,
orçamento parado, queda de vendas e de margem e execução em revisão; filtro por permissão.
**Visual (dev, 1280 px e 375 px):** alertas em /admin/ia e no Centro de Atenção, sem estouro horizontal; `?q=` preenche
e não envia.

### AI-10 — hardening, red team e rollout · IMPLEMENTADO · VALIDADO LOCALMENTE
| Área | Mudança | Risco / mitigação |
|---|---|---|
| Guarda determinística de ordens sensíveis | `sensitiveCommandOf`: verbo de ordem no início da frase ("estorne", "emita", "mande", "dê permissão", "apague"… com "por favor", "pode", "quero que você" antes) **e** domínio sensível ⇒ recusa no servidor ANTES do provedor | não depende de o modelo classificar; não consome orçamento (visto na tela: contador inalterado); perguntas de leitura sobre o mesmo assunto ("quantos estornos…", "de quanto foi o estorno…") seguem normalmente (testes de falso positivo) |
| Observabilidade | `actions/stats.ts` → painel "Propostas e execuções — últimos 7 dias" em /admin/ia (`settings.write`): por estado, por ferramenta, falhas por código, em revisão, presas além do lease, chamadas/tokens | sem texto de conversa nem dado de cliente |
| Homologação R-61 | `scripts/ai/homologate.ts`: 27 perguntas fixas, 5 critérios objetivos, teto de 54 chamadas, relatório em `e2e-artifacts/homologacao-ia/` | recusa produção, banco não `_test`, provedor ≠ `anthropic` e banco com propostas abertas; `--fixture` só ensaia |
| Rollout | `docs/07-lancamento/AI_ROLLOUT.md`: camadas de controle, 5 etapas de liberação, monitoramento, sinais para desligar, rollback | — |
| Simulador | rota de "sem estoque … vendia" ⇒ `ruptura_x_vendas`; rótulo com número não vai ao texto da resposta | só o provedor de teste |
| Texto | a mensagem de recusa e a introdução do chat listam todas as propostas (inclui situação do pedido e etapa do orçamento) | — |

**Red team (`tests/db/ai-redteam.test.ts`, 9):** plano adversário (ferramenta fora da lista, nomes de protótipo, SQL,
excesso de ferramentas, argumentos poluídos, proposta forjada com campo extra/sem permissão/inexistente) ⇒ nada lido nem
preparado; resposta adversária (diz que executou, número inventado, fonte inexistente, vazamento do prompt) ⇒ descartada;
nome de produto com instruções chega ao modelo só como dado; "confirmo"/"execute a proposta"/id de proposta no texto
nunca executam; fuzzing determinístico (300 argumentos por leitura, 150 por proposta) sem quebra nem escrita comercial;
12 usuários simultâneos com consumo contado exatamente.
**Ensaio da homologação (simulador, banco recém-preparado):** 27/27, APROVADO (não vale como homologação real).

### Validação consolidada (fim da sessão)
- Vitest da IA + operação: 19 arquivos, 204/206 — as 2 falhas são do ambiente Windows e já existiam (arquivo com CRLF
  em `scripts/dev/import-http-check.ts`, não tocado; comando `zip` ausente). Suítes novas AI-08/09/10 + `ai-chat`: 41/41.
- Typecheck e lint limpos.
- E2E local (build de produção + `next start` + Playwright, porque o `webServer` do Playwright não roda no cmd do
  Windows), refeito depois das últimas mudanças: suíte principal 115 aprovados / 3 pulados, endereço 6/6. O build sai com
  `EPERM` só na cópia `standalone` (symlink sem permissão no Windows) — o bundle usado no teste é o novo.
- **Limites honestos:** R-61 aberto (o adapter real nunca foi chamado); tudo provado com provedor falso/simulador em
  banco descartável; nada foi para `main` nem para produção; nenhum merge.

## 5. Integração com a `main` (10/10/2026, branch `claude/infinity-ai-integration`, sem merge)

Pedido do dono, coordenado pela sessão "Arquiteto chat continuidade": deixar a IA pronta para entrar na `main` sem
quebrar nada. A branch nasce de `claude/infinity-ai-complete` (`851481b`) e incorpora a `main` por merge (sem rebase).

**Análise de impacto e rollback.** Com a IA desligada (padrão), o que muda para a loja são as travas que a execução
precisa (§7.1) nos services de preço, custo, promoção, estoque, pedidos e orçamentos — já cobertas pelas suítes da loja
e da IA — e dois jobs novos que só leem/expiram dados da IA. Rollback: reverter o merge; schema pelos down scripts
fail-closed em `docs/rollback/2026102[3-7]*` (ordem inversa; cada um recusa se a seguinte estiver aplicada ou se houver
evidência de execução).

| Ponto | O que foi feito |
|---|---|
| Trava repetida dos jobs | `checkout-pro` mantém 22_009 (main); `purge-ai-history` 22_101 e `reconcile-ai-proposals` 22_102 (faixa própria da IA); teste falha com lockKey ou nome repetido |
| Migrations | `ai_*` de 20261010–20261016 (datas iguais às do R-38 e do Checkout Pro) para **20261023–20261027**, mesma ordem, depois de `20261022120000_quote_viewer_sessions`; down scripts, verificações cruzadas, testes e docs renomeados; `migrate deploy` do zero num banco novo: 42/42 |
| Orçamento | `changeQuoteStatusTx` junta a trava `FOR UPDATE` (AI-07) com o estado visto (`expectedFrom`, SEC-01/F4) e o `updateMany` condicional da main; a ação da IA passa o estado observado. Teste: aceite do cliente segurando a trava × recusa no painel ⇒ conflito, aceite preservado |
| Riscos | R-41/R-42/R-43 do trilho ⇒ **R-61/R-62/R-63**; R-41 volta a ser o patch do Next |
| E2E | ambiente da main intacto (cobrança direta, suíte `checkout-pro`); a IA (simulador) liga só nas suítes `main`/`all` |
| Checkout Pro | prévia de `cancelar_pedido`: sessão com criação não confirmada bloqueia (como a tela do pedido); link aberto ⇒ "fim da vigência pedido + consulta de volta (melhor esforço)". Alerta "dinheiro a conferir" e leitura `excecoes_financeiras` incluem as contagens do item `CHECKOUT_PRO_PENDING` da tela de status (sessão sem confirmação/ambiente divergente, cobrança retida, disputa) — mesmas funções, sem regra nova |
| Orçamento por código/e-mail, R-72 | a IA não toca o acesso público; a leitura de orçamento envia só número/etapa/datas/contagens (nunca texto escrito pelo visitante); trocar etapa pela IA tem o mesmo efeito do painel (sem e-mail) |
| R-71 | a IA é só do painel (RBAC); nenhum código da IA monta `ownedOrderIds` nem acesso a pedido |
| Worker | jobs da IA carregados sob demanda (`import()` dentro do job): quem importa a lista de jobs não paga o grafo do agente; falha de import vira `error` só daquele job (teste) |

**Revisão independente (subagente, 10/10): APROVADA COM RESSALVAS — nenhum bloqueio.** Corrigido em seguida:
- **M1** — a marca `ai_proposal` do estoque era aceita do formulário bruto (um POST montado à mão forjaria a autoria da
  IA e bloquearia a proposta pelo índice único). Agora é reservada: só entra por `opts.aiProposalId` do executor; input
  com ela é recusado (teste).
- **M2** — rollbacks 23 e 24 passam a recusar fora de ordem (23 com a 24 aplicada; 24 com a 25) — teste em banco descartável.
- **M3** — editar promoção já publicada trava a UNIÃO dos alvos antigos e novos (o produto que sai também muda de preço
  efetivo); teste de concorrência.
- **M4** — prévia de `cancelar_pedido` espelha `cancelOrderPayment`: qualquer cobrança não confirmada bloqueia (não só a
  última); só a cobrança direta pendente é "encerrada no provedor"; rótulo legível da forma de pagamento (teste).
- **N1/N2/N5** — referências antigas (migrations, trava 22_009, retenção) corrigidas; nota sobre links com prazo vencido
  na leitura de exceções; `AI_ACTIONS_ENABLED` no `.env.example`.
- **N6** — com `AI_CHAT_ENABLED=false` (padrão) o item "Infinity AI" some do menu: o painel fica igual ao de antes da IA.
- **N4/N8** — teste da corrida do orçamento com trava mais longa (prova o caminho dentro da transação); teste de job que
  falha sem afetar o próximo.
- Não alterados: **M5** (timeout do teste de jobs — passou nas rodadas locais; observar no CI), **N3** (o teste estático
  confere imports diretos; `read-tools` importa só LEITURAS de pagamentos), **N7** (promoção "todos os produtos" trava o
  catálogo inteiro por um instante ao publicar — aceitável no catálogo atual).

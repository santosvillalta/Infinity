# Infinity AI — progresso da sessão autônoma (AI-02 → AI-10)

> Autorização do dono (2026-10-10): desenvolver as etapas restantes **sem merge**, sem produção, sem dado comercial real,
> sem atualizar dependências; migrations/reset só em banco descartável. Decisões de produto padrão em §2.
> A IA **não** é requisito do lançamento inicial da loja.

## 0. Base e ambiente
| Item | Valor |
|---|---|
| Branch | `claude/infinity-ai-complete` (empilhada sobre `claude/infinity-ai-block1-proposals`, PR #19, `f8a2830`) |
| Cadeia | `main` `e8d483a` → #15 (R1/R2) → #17 (arquitetura) → #19 (Bloco 1) → esta branch |
| Banco de teste | container descartável `infinity-ai-night-pg` (porta 5437, `infinity_ai_night_test`) |
| Provedor de IA | só o simulador `fixture` e provedores falsos nos testes — **R-41 continua aberto** (sem chave real) |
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
| AI-10 Hardening | não iniciado | red team (injeção, abuso de ferramenta, fuzz de argumentos), concorrência, falha de provedor, custo, observabilidade, roteiro de homologação R-41 e rollout gradual |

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
| Migration `20261016120000_ai_proposal_execution` | estados de execução + `epoch`/`lease_until`/`confirmed_*`/`executed_at`/`result`/`error_code` em `ai_proposals` (CHECKs de coerência); 9 permissões novas (`ai.execute.*`, `ai.propose.prices/orders/quotes`) só para admin; settings `ai.actions.enabled` e `ai.actions.paused`; colunas NULL `products.source_proposal_id` e `promotions.source_proposal_id` (únicas, sem FK) e índice único de movimento `ai_proposal` | aditiva; nenhuma linha comercial existente muda. Rollback FUNCIONAL (flags) preferido; rollback de schema `docs/rollback/20261016120000_ai_proposal_execution.down.sql` recusa se já houve execução ou efeito (evidência não é apagada). Os rollbacks do Bloco 1 passaram a recusar enquanto esta migration estiver aplicada |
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

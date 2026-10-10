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

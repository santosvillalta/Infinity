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

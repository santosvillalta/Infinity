# Infinity AI — Bloco 1: propostas e prévia, SEM execução comercial

> [Índice da documentação](../README.md) › **Arquitetura**

> Implementa o Bloco 1 de [`AI_AGENT_ARCHITECTURE.md`](AI_AGENT_ARCHITECTURE.md) (§12). **Nesta etapa a IA não altera
> produtos, estoque, preços nem promoções.** Ela entende o pedido, o servidor prepara uma PROPOSTA validada e a tela mostra
> a prévia. Não existe endpoint de execução, botão "Confirmar e executar" ou executor escondido atrás de flag.
> Comportamento do chat (somente leitura): [`HANDOFF_AI_R1.md`](../08-historico/HANDOFF_AI_R1.md).

## 0. Base
| Item | Valor |
|---|---|
| Branch | `claude/infinity-ai-block1-proposals`, empilhada sobre `claude/infinity-ai-agent-architecture` (PR #17, `de3b77e`), que está sobre `claude/infinity-ai-r1` (PR #15, `96e0f9c`) |
| Dependências não integradas | #15 e #17 abertos (sem merge no `main`). Nada copiado à mão de outras sessões |
| Cadeia atualizada (merges ENTRE BRANCHES, não merge de PR no `main`) | `main` `e8d483a` (com #14, #16, #18 e #8/R-38) → #15 `c23bd46` (inclui `requireCurrentUser` em `/admin/ia`; risco do patch do Next = R-41) → #17 `67bf24f` → #19 `854fc3a` |
| Migrations com o mesmo timestamp | **resolvido na integração com a `main`**: as da IA saíram de `20261010…`–`20261016…` (datas iguais às do R-38 e do Checkout Pro) para `20261023…ai_chat`, `20261024…ai_conversations`, `20261025…ai_proposals`, `20261026…ai_proposals_revoked` e `20261027…ai_proposal_execution`, depois da última da `main`; `migrate deploy` do zero aplica todas em ordem |

## 1. Análise de impacto (feita antes de editar)
**Arquivos e módulos**
| Área | Arquivo | Mudança |
|---|---|---|
| Catálogo de propostas (novo) | `src/modules/ai/agent/proposal-tools.ts` | 3 ferramentas só com `prepare()`; nenhuma importa service de escrita (teste estático) |
| Persistência/estados (novo) | `src/modules/ai/agent/proposals.service.ts` | criar, ler, cancelar, preparar de novo, expirar, expurgar |
| Datas explícitas e fingerprint (novo, puro) | `src/modules/ai/agent/proposal-model.ts` | canonicalização, sha256, datas em `America/Sao_Paulo` |
| Chat | `chat.service.ts`, `contract.ts` | intenção `propor_acao`; esclarecimento; resultado que aponta a proposta |
| Simulador de teste | `src/integrations/ai/fixture/fixture-provider.ts` | reconhece os 3 pedidos (só para E2E/Vitest) |
| Rotas | `src/app/(admin)/admin/ia/propostas/{cancelar,repreparar}/route.ts`, `propostas/[id]/route.ts` | mesmas defesas de `../http.ts` |
| Tela | `src/components/admin/ai-proposal-card.tsx`, `ai-chat.tsx`, `ia/page.tsx` | cartão "Proposta — nenhuma alteração realizada" |
| Permissões | `config/roles.ts` | `ai.propose.products`, `ai.propose.inventory`, `ai.propose.promotions` (só admin) |
| Configuração | `config/ai.ts`, `config/env.ts` | `AI_PROPOSALS`, flag `AI_PROPOSALS_ENABLED` |
| Banco | `prisma/migrations/20261025120000_ai_proposals`, `schema.prisma`, seed | tabela `ai_proposals` + permissões + interruptor |
| Job | `src/jobs/runner.ts` (`purge-ai-history`, já existente) | também expira e expurga propostas, em lote |

**Services de leitura/prévia reutilizados (inspecionados contra efeito colateral)**
- `previewPromotion` (`promotions.service.ts`): só `findMany`/`findFirst`, `resolveUnitPrice` (leitura), `costAt`
  (função SQL `STABLE`), `getSetting` (leitura). Não grava. Exige `products.write` (gate do próprio domínio).
- `getStock` (`inventory.service.ts`): agregações de leitura. Regra de kit `from_components` reaproveitada (a mesma de `recordMovement`).
- `skuExists`/`slugExists` (`products.repo.ts`), `slugify` (`lib/slug.ts`), `screenQuestion` (privacidade).
- **Não usados**: `createProduct`, `recordMovement`, `adjustStock`, `savePromotion`, `setChannelPrice`, `executeConfirmedTool`, qualquer
  mutação de pedido/pagamento/mensagem.

**Modelo de persistência** — tabela `ai_proposals` (§3). A conversa guarda só o id da proposta; a proposta não guarda o texto do chat.

**Permissões** — novas, por domínio, só admin (§4). Preparar não dá direito a executar; nenhuma permissão de execução existe.

**Migration e rollback** — aditiva (§6).

**Limites** — §5. **Testes** — §8.

## 2. Fluxo
```
pergunta → (flag + interruptor + ai.query) → PLANO (1 chamada ao provedor; a ferramenta de proposta só é oferecida
se o usuário tem ai.propose.<domínio> + permissões do dado) → servidor valida nome/argumentos/permissão
→ faltou dado? ⇒ PERGUNTA DE ESCLARECIMENTO (texto do servidor; nada gravado na proposta)
→ prepare(): resolve alvos sem ambiguidade, lê condições, calcula a prévia, bloqueios/avisos, fingerprint
→ grava ai_proposals (AWAITING_CONFIRMATION, expira em 15 min) + auditoria → cartão na conversa
```
Não há segunda chamada ao provedor para "explicar" a proposta: o cartão é inteiramente montado pelo servidor (números,
datas e condições vêm da prévia gravada). "Sim", "confirmo" ou "pode fazer" no chat são perguntas comuns e não executam nada.

## 3. Estados e dados
| Estado | Como chega | Sai para |
|---|---|---|
| `awaiting_confirmation` | preparo concluído | `expired` (relógio do servidor), `cancelled` (usuário ou "preparada de novo") |
| `expired` | `expires_at` passou (job ou leitura) | — (terminal) |
| `cancelled` | usuário (`user`), substituída por nova preparação (`superseded`) ou autorização mudou durante o preparo (`revoked`) | — (terminal) |

`EXECUTING`/`SUCCEEDED` não existem neste bloco: o `CHECK` do banco só aceita os três estados acima. `DRAFT` não é usado
(o preparo acontece numa só etapa no servidor; se falhar, nada é gravado).

Colunas: `id`, `user_id`, `conversation_id` (SET NULL), `chat_request_id` (SET NULL), `request_key`, `tool`, `tool_version`,
`targets`, `params`, `preview`, `observed`, `blockers`, `warnings`, `fingerprint`, `perms_fingerprint`, `status`,
`created_at`, `expires_at`, `closed_at`, `close_reason`, `superseded_by`.
Fingerprint = sha256 do JSON **canônico** (chaves ordenadas recursivamente) de `{tool, tool_version, targets, params, observed}`.
Identifica o conteúdo; não autoriza nada.

## 4. Permissões
| Proposta | Exige (cumulativo) |
|---|---|
| Rascunho de produto | `ai.query` + `ai.propose.products` + `products.read` |
| Entrada de estoque | `ai.query` + `ai.propose.inventory` + `products.read` |
| Promoção | `ai.query` + `ai.propose.promotions` + `products.write` (gate de `previewPromotion`); margem só com `costs.read` |
Toda leitura de proposta (cartão, histórico, rotas) reavalia essas permissões; perdeu ⇒ conteúdo não exibido.
**Durante o preparo** (revisão do PR #19): a sessão e as permissões são RELIDAS do banco (`loadSessionUser` + impressão de
permissões) dentro da transação de gravação e de novo depois de gravar; a prévia é montada com a sessão relida. Mudou no
meio (permissão revogada, `costs.read` retirado, usuário desativado) ⇒ nada é gravado, ou o que foi gravado é encerrado como
`cancelled`/`revoked` (com auditoria), e nada é entregue. Vale para o chat e para "preparar de novo".

## 5. Políticas e limites
| Item | Valor |
|---|---|
| Validade | 15 min após o preparo (relógio do servidor); abrir/recarregar/consultar não renova |
| Propostas ativas por usuário | 5 (`awaiting_confirmation` não vencidas) |
| Itens por promoção | 20 SKUs |
| Quantidade de entrada | inteiro de 1 a 100.000 |
| Motivo | 3 a 120 caracteres, sem dado pessoal |
| Tamanho | `preview` ≤ 32 KB, `observed` ≤ 16 KB, `targets`/`blockers`/`warnings` ≤ 8 KB, `params` ≤ 4 KB (CHECK no banco) |
| Retenção | terminais apagadas 30 dias após expirar/cancelar; ledger e auditoria seguem as próprias políticas; apagar a conversa não apaga a proposta |
| Datas de promoção | só datas e horas EXPLÍCITAS escritas pelo usuário (`dd/mm/aaaa hh:mm`), em `America/Sao_Paulo`; "cinco dias", "até o fim de semana" etc. ⇒ pergunta |
| Margem mínima pedida | item abaixo ⇒ bloqueio; margem não calculável (sem custo ou sem `costs.read`) ⇒ bloqueio; nada removido em silêncio |
| Fidelidade ao pedido | argumentos do modelo NÃO são confiáveis e precisam estar VINCULADOS à operação ATUAL (quantidade, motivo, SKU/lista de SKUs, desconto, margem mínima, período e campos do rascunho). A pergunta atual manda: se ela traz um valor para o campo, o do modelo tem de ser esse (mais de um candidato ⇒ pergunta). Quantidade e desconto vêm da frase com o verbo da operação; números negados ("não 100") ou citados como exemplo não contam. O histórico só COMPLETA o que falta numa continuação da MESMA operação pendente (esclarecimentos imediatamente anteriores da mesma ferramenta, visíveis ao usuário) — operação encerrada, outra ferramenta ou "Nova conversa" não fornecem valores. Margem mínima pedida omitida, reduzida ou trocada ⇒ pergunta; margem não pedida ⇒ não é inventada. Não é um parser de linguagem natural: o servidor só confere o valor proposto |
| Cancelamento | transição condicional + evento de auditoria na MESMA transação: falha de um desfaz o outro; cliques concorrentes ⇒ uma transição e um evento |
A retenção acima vale só para propostas que NÃO produzem efeito. A retenção de evidências de execução (Bloco 2) precisa de decisão própria.

## 6. Migration e rollback
`20261025120000_ai_proposals` (aditiva, idempotente): permissões + `role_permissions` (admin), interruptor `ai.proposals.enabled`, tabela `ai_proposals`.
- **Desligamento funcional** (sem tocar no schema): `AI_PROPOSALS_ENABLED=false` (deploy) ou interruptor `ai.proposals.enabled=false`
  (na hora). O planejador deixa de oferecer propostas; preparar de novo é recusado; cancelar e ver continuam funcionando.
`20261026120000_ai_proposals_revoked` (aditiva): acrescenta o motivo de encerramento `revoked` (rollback próprio, fail-closed).
- **Rollback de schema** (`docs/rollback/20261025120000_ai_proposals.down.sql`, reverte as duas migrations). Sequência:
  1. interruptor `ai.proposals.enabled = false` (na hora, todas as instâncias) e, no deploy seguinte, `AI_PROPOSALS_ENABLED=false`;
  2. esperar as propostas abertas expirarem (15 min) ou cancelá-las;
  3. backup; rodar o script.
  O script **trava a tabela antes de conferir** — espera qualquer gravação em andamento e impede novas — e recusa sem
  alterar nada se o interruptor estiver ligado, se houver proposta aguardando dentro da validade ou estado fora dos três do
  Bloco 1. O código reconfere o interruptor dentro da transação de gravação. Desligar a flag NÃO interrompe uma requisição
  já iniciada: por isso a trava + reconferência (corrida provada em `tests/db/ai-proposals-rollback.test.ts`: com o script
  anterior, uma proposta gravada por um preparo em andamento era apagada pelo DROP).
  Preserva `ai_usage_reservations`, `audit_logs` e o histórico do chat. Nenhum dado comercial ou financeiro é tocado.
  Provado em banco DESCARTÁVEL: recusa sem alteração parcial, rollback permitido nas condições acima e reaplicação.

## 7. Riscos residuais
- Provider real NÃO homologado (R-61): a qualidade do plano para propostas só está provada com o simulador.
- A prévia não reserva nada: preço, custo, estoque e promoções podem mudar depois (o Bloco 2 terá de reconferir — §7.1 da arquitetura).
- A minimização do motivo é por regex (R-63).
- A conferência de evidência é LITERAL e conservadora: quantidade por extenso ("dez unidades"), dois números na frase da
  operação ("10 ou 20 unidades") ou uma correção sem o verbo da operação podem virar pergunta em vez de proposta. É o lado
  seguro (nunca uma proposta divergente); a experiência com o provider real precisa ser avaliada na homologação.
- Entre a última reconferência da autorização e a entrega há uma janela mínima; uma revogação nesse intervalo é pega na
  próxima leitura (toda leitura compara a impressão de permissões gravada com a atual).

## 8. Testes
| Arquivo | Prova |
|---|---|
| `src/modules/ai/agent/__tests__/proposal-model.test.ts` | fingerprint canônico (ordem de chaves não importa; conteúdo importa); datas só com dia/mês/ANO + hora; datas impossíveis; virada de mês (28/02 → 04/03) e de ano (29/12 → 02/01) lidas literalmente; prazos relativos reconhecidos |
| `src/modules/ai/agent/__tests__/proposal-tools.static.test.ts` | nenhum import de função de escrita comercial no caminho de preparação; catálogo só lê; service só escreve em `ai_proposals`; não há rota/botão/estado de execução; ferramentas legadas fora do agente |
| `tests/db/ai-proposals.test.ts` | as 3 propostas; esclarecimento em vez de valor inventado; quantidade inválida; SKU inexistente/ambíguo; kit derivado; datas ambíguas e datas inventadas pelo modelo; margem abaixo/desconhecida/sem permissão de custo; "estes produtos" só com lista exibida; follow-up; permissões cumulativas; flag e interruptor; ferramenta não oferecida; isolamento; revogação no histórico; parâmetros adulterados; expiração sem renovação; cancelar; preparar de novo (uma substituta só); idempotência (inclusive paralela); limite de ativas em paralelo; "confirmo" no chat; CHECK do banco contra estados de execução; retenção/job; apagar conversa preservando a proposta; **hash linha a linha de 22 tabelas comerciais idêntico antes e depois** |
| `tests/db/ai-proposals-route.test.ts` | origem, formato, tamanho, sem sessão, usuário desativado, outro usuário (404), campos extras (400), leitura sem renovar, `no-store` |
| `tests/e2e/infinity-ai-proposals.spec.ts` | cartão real no build de produção (1280/390/320), nenhum controle de execução, saldo igual entre duas preparações, recarregar sem nova chamada, cancelar/preparar de novo com foco no título, esclarecimento, rascunho com ausências, sem erro de hidratação |
| `tests/db/ai-proposals-review.test.ts` | revisão do PR #19 (cada caso falhava no `4478eae`): revogação de permissão de proposta, de `costs.read` ou desativação do usuário DURANTE o preparo (barreira real: LOCK em `products`) — no chat e ao preparar de novo; modelo que troca quantidade, SKU ou percentual, inventa motivo/rascunho, omite ou reduz a margem; follow-up legítimo; interação oculta não serve de evidência; cancelamento concorrente |
| `tests/db/ai-proposals-review.test.ts` (bloco 2b, revisão 2) | cada caso falhava no `3a1a815`: dois números na mesma pergunta; número negado/de exemplo; quantidade, SKU, motivo, margem (15% × 25%), desconto e período de operação ANTERIOR; correção explícita no follow-up. Preservados: follow-up que completa só o motivo, nova operação na mesma conversa, "Nova conversa" sem herança, parâmetros gravados = prévia mostrada |
| `tests/db/ai-proposals-atomic.test.ts` | falha da auditoria desfaz o cancelamento; falha do update não gera evento |
| `tests/db/ai-proposals-rollback.test.ts` | banco descartável: recusa com interruptor ligado e com proposta válida (sem alteração parcial); corrida preparo × rollback; rollback permitido preservando auditoria, consumo e chat; reaplicação; rollback ISOLADO de `20261026120000_ai_proposals_revoked` (recusa com linha `revoked` sem alteração; sem dados incompatíveis volta ao CHECK antigo; reaplicação) |
| `src/modules/ai/agent/__tests__/ia-page-session.test.ts` | usuário desativado com sessão válida em `/admin/ia` ⇒ `/admin/login`, nada consultado (mesmo caminho do teste do PR #14) |

## 9. Decisões do dono aplicadas neste bloco
Permissão própria de preparo por domínio (só admin); validade de 15 min sem renovação; retenção de 30 dias para propostas
terminais SEM efeito; lista inicial (rascunho de produto, entrada de estoque, promoção); margem mínima pedida BLOQUEIA (item
abaixo ou não calculável); datas ambíguas exigem início e fim explícitos (nenhuma regra para "cinco dias"); ferramentas
legadas de aliases fora do agente. **Continuam pendentes para o Bloco 2:** retenção das evidências de execução, regra de
prazos relativos, homologação do provider real (R-61) e os pré-requisitos de §7.1/§7.2 da arquitetura.

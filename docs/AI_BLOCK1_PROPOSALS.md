# Infinity AI — Bloco 1: propostas e prévia, SEM execução comercial

> Implementa o Bloco 1 de [`AI_AGENT_ARCHITECTURE.md`](AI_AGENT_ARCHITECTURE.md) (§12). **Nesta etapa a IA não altera
> produtos, estoque, preços nem promoções.** Ela entende o pedido, o servidor prepara uma PROPOSTA validada e a tela mostra
> a prévia. Não existe endpoint de execução, botão "Confirmar e executar" ou executor escondido atrás de flag.
> Comportamento do chat (somente leitura): [`HANDOFF_AI_R1.md`](HANDOFF_AI_R1.md).

## 0. Base
| Item | Valor |
|---|---|
| Branch | `claude/infinity-ai-block1-proposals`, empilhada sobre `claude/infinity-ai-agent-architecture` (PR #17, `de3b77e`), que está sobre `claude/infinity-ai-r1` (PR #15, `96e0f9c`) |
| Dependências não integradas | #15 e #17 abertos (sem merge). Nada copiado à mão de outras sessões |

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
| Banco | `prisma/migrations/20261012120000_ai_proposals`, `schema.prisma`, seed | tabela `ai_proposals` + permissões + interruptor |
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
| `cancelled` | usuário, ou substituída por uma nova preparação | — (terminal) |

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
A retenção acima vale só para propostas que NÃO produzem efeito. A retenção de evidências de execução (Bloco 2) precisa de decisão própria.

## 6. Migration e rollback
`20261012120000_ai_proposals` (aditiva, idempotente): permissões + `role_permissions` (admin), interruptor `ai.proposals.enabled`, tabela `ai_proposals`.
- **Desligamento funcional** (sem tocar no schema): `AI_PROPOSALS_ENABLED=false` (deploy) ou interruptor `ai.proposals.enabled=false`
  (na hora). O planejador deixa de oferecer propostas; preparar de novo é recusado; cancelar e ver continuam funcionando.
- **Rollback de schema**: `docs/rollback/20261012120000_ai_proposals.down.sql` — recusa se houver proposta aguardando dentro da
  validade ou qualquer estado fora dos três permitidos; apaga a tabela, as permissões novas e o interruptor; preserva
  `ai_usage_reservations` e `audit_logs`. Nenhum dado comercial ou financeiro é tocado (não há nenhum na tabela).

## 7. Riscos residuais
- Provider real NÃO homologado (R-41): a qualidade do plano para propostas só está provada com o simulador.
- A prévia não reserva nada: preço, custo, estoque e promoções podem mudar depois (o Bloco 2 terá de reconferir — §7.1 da arquitetura).
- A minimização do motivo é por regex (R-43).

## 8. Testes
| Arquivo | Prova |
|---|---|
| `src/modules/ai/agent/__tests__/proposal-model.test.ts` | fingerprint canônico (ordem de chaves não importa; conteúdo importa); datas só com dia/mês/ANO + hora; datas impossíveis; virada de mês (28/02 → 04/03) e de ano (29/12 → 02/01) lidas literalmente; prazos relativos reconhecidos |
| `src/modules/ai/agent/__tests__/proposal-tools.static.test.ts` | nenhum import de função de escrita comercial no caminho de preparação; catálogo só lê; service só escreve em `ai_proposals`; não há rota/botão/estado de execução; ferramentas legadas fora do agente |
| `tests/db/ai-proposals.test.ts` | as 3 propostas; esclarecimento em vez de valor inventado; quantidade inválida; SKU inexistente/ambíguo; kit derivado; datas ambíguas e datas inventadas pelo modelo; margem abaixo/desconhecida/sem permissão de custo; "estes produtos" só com lista exibida; follow-up; permissões cumulativas; flag e interruptor; ferramenta não oferecida; isolamento; revogação no histórico; parâmetros adulterados; expiração sem renovação; cancelar; preparar de novo (uma substituta só); idempotência (inclusive paralela); limite de ativas em paralelo; "confirmo" no chat; CHECK do banco contra estados de execução; retenção/job; apagar conversa preservando a proposta; **hash linha a linha de 22 tabelas comerciais idêntico antes e depois** |
| `tests/db/ai-proposals-route.test.ts` | origem, formato, tamanho, sem sessão, usuário desativado, outro usuário (404), campos extras (400), leitura sem renovar, `no-store` |
| `tests/e2e/infinity-ai-proposals.spec.ts` | cartão real no build de produção (1280/390/320), nenhum controle de execução, saldo igual entre duas preparações, recarregar sem nova chamada, cancelar/preparar de novo com foco no título, esclarecimento, rascunho com ausências, sem erro de hidratação |

## 9. Decisões do dono aplicadas neste bloco
Permissão própria de preparo por domínio (só admin); validade de 15 min sem renovação; retenção de 30 dias para propostas
terminais SEM efeito; lista inicial (rascunho de produto, entrada de estoque, promoção); margem mínima pedida BLOQUEIA (item
abaixo ou não calculável); datas ambíguas exigem início e fim explícitos (nenhuma regra para "cinco dias"); ferramentas
legadas de aliases fora do agente. **Continuam pendentes para o Bloco 2:** retenção das evidências de execução, regra de
prazos relativos, homologação do provider real (R-41) e os pré-requisitos de §7.1/§7.2 da arquitetura.

# HANDOFF — Etapa 26 (comunicação, atendimento e central de suporte)

> [Índice da documentação](../README.md) › **Histórico das etapas**

> Arquivo de progresso curto (proteção contra perda de contexto). Estado detalhado: `PROJECT_CONTEXT.md`.

## Bloco atual
FECHAMENTO — ETAPA 26 CONCLUÍDA E HARDENED (RESEND REAL PENDENTE DE CONFIGURAÇÃO). Aguardando revisão. NÃO iniciar Etapa 27.

## 26.0 — PREFLIGHT (concluído)
Estado de partida: Etapa 25 CONCLUÍDA E HARDENED; 15 migrations (última `20260930120000_logistics_returns`); prévia `next start -p 3300` (PID 44796, banco `infinity_store_preview_test`, build `.next-e2e`, iniciada pelo Claude na Etapa 25); :3000 livre (não tocar); Docker `infinity-store-db-1` ativo. Arquivos alterados desde o fechamento da 25: nenhum (verificado por data).

### O que JÁ EXISTE (não reimplementar)
| Tema | Onde | Observação |
|---|---|---|
| Página de contato | `app/(storefront)/institucional/[slug]` (`contato`) | e-mail/WhatsApp só de `settings` (`storeContact()`); sem canal → "em configuração" |
| Ajuda contextual do pedido | `components/store/account/after-sales-ui.tsx: SupportBox` + `afterSalesConfig.supportTopics` | só abre mailto/WhatsApp com nº do pedido + tópico; analytics `support_topic_selected` (código) |
| Links de atendimento | Minha Conta (atalho "Atendimento" → contato), header/rodapé → contato | nenhum atendimento persistido |
| E-mails | `modules/notifications/notifications.service.ts` + porta `EmailSender` + adapters `resend`/`console`/`outbox` | idempotência por `audit_logs` (`email.sent.*`), falha `email.failed`; HTML montado dentro do service (sem templates centrais) |
| Outbox de prévia | `integrations/email/outbox` + `/dev/caixa-de-saida` | recusado em produção |
| Log de entrega | NÃO existe tabela; só auditoria sent/failed | sem "pendente", sem retry |
| Notificações in-app / admin | NÃO existem (só badges do menu: `getNavBadges`) | |
| Notas internas | `orders.internalNote`, `after_sales_requests.internal_note`, `quotes.adminNotes` (campo único, sobrescrito) | nenhuma thread |
| Anexos | privado `PrivateFileStorage` (manutenção, pós-venda, etiqueta); `image-sanitize.ts` (JPEG/PNG/WebP por conteúdo, remove EXIF); `lib/private-file-response.ts` | PDF de cliente NÃO é aceito hoje |
| Rate limit | `lib/rate-limit.ts` (memória, por processo) | limites em `config/*` |
| Jobs | `src/jobs/runner.ts` (advisory lock; lockKeys 22_001…22_006) | |
| RBAC | `config/roles.ts` (admin, financeiro, estoque, atendimento) + tabelas; migration insere permissões novas | |
| Readiness | `EMAIL` BLOCKED sem `RESEND_API_KEY`/`EMAIL_FROM` real; `TEST_ADAPTERS` BLOCKED com outbox | |

## GATE 25.1 — resultado: PASSOU (com 2 ajustes pequenos e 1 decisão registrada)
- Não havia `HANDOFF_25.1`; a "25.1" do desenho da Etapa 25 é o bloco de concorrência (concluído, `stage25-concurrency` 9/9).
- **UX de pedido inexistente/alheio** (pendência pequena e segura, concluída agora): `components/store/account/not-accessible.tsx` — MESMA tela para inexistente e alheio (nada do pedido é revelado), agora mostra "Você está conectado como <nome> (e-mail parcialmente oculto)" + "Sair e entrar com outra conta". Motivo: na revisão da 25 o usuário abriu links do Fábio logado com outra conta e interpretou como "página não existe". O `h1` foi mantido (E2E de IDOR continuam valendo).
- **IDOR preservado**: dono no `where` (`getCustomerOrderDetail(me.id, …)`), inalterado.
- **Contador do menu Pós-venda**: a doc da 25 dizia "= precisa de ação", mas `getNavBadges` ainda contava recebidas + em análise. Corrigido para `pendingAfterSalesCount()` (mesmo `NEEDS_ACTION` da aba).
- **`refunds.execute`**: política VIGENTE = admin + atendimento (preserva quem já estornava); financeiro NÃO tem; estoque NÃO tem. Restringir continua decisão do negócio (NEEDS_REVIEW) — sem regressão funcional. Na Etapa 26, as permissões de suporte (`support.*`) são SEPARADAS e não concedem estorno/estoque/envio/fiscal (teste).

## Desenho da Etapa 26 (decisões)
- Domínio novo `modules/support/`: `support_cases` (número público sequencial — cliente nunca vê UUID), `support_messages` (autor customer/staff/system; visibilidade public/internal; nota interna só staff — CHECK no banco), `support_attachments` (privado, ligado à mensagem).
- Estados: `waiting_staff` → `waiting_customer` → `resolved` (+ reabrir). "Aberto" = os dois primeiros. Sem "fechado", sem SLA, sem "atrasado".
- Vínculos opcionais resolvidos NO SERVIDOR: pedido (por número + dono), solicitação de pós-venda/devolução do mesmo pedido (do próprio cliente); coluna `quote_id` prevista para o futuro (sem fluxo agora). Atendimento NUNCA altera pedido/devolução/estorno/orçamento.
- Leitura: `customer_last_read_at` / `staff_last_read_at` + `last_staff_message_at` / `last_customer_message_at` (monotônicos com GREATEST).
- Idempotência: chave do cliente por mensagem (`client_key` único por caso) e por criação (`create_key` único por cliente).
- E-mail: `notification_deliveries` (pending/sent/failed, erro só como código, sem destinatário gravado) + templates centrais `modules/notifications/templates.ts`; retry por job `retry-notifications` (lockKey 22_007). Resposta da equipe/caso resolvido → 1 e-mail; resposta do cliente → sem e-mail (badge no painel).
- RBAC: `support.read`, `support.reply`, `support.manage` (admin + atendimento).

## Checkpoints
### BLOCO 26.1 — modelo, migration, serviços — STATUS: CONCLUÍDO
- ALTERAÇÕES: `config/support.ts` (fonte única de categorias; `afterSalesConfig.supportTopics` e o enum de analytics derivam dela; nova categoria "Reembolso" na ajuda do pedido), `config/roles.ts` (+`support.read/reply/manage` → admin, atendimento), `prisma/schema.prisma` + migration `20261001120000_support` (aditiva; CHECKs de estado/categoria/visibilidade, nota interna só da equipe, mensagem IMUTÁVEL por trigger, analytics +4 eventos, permissões), `scripts/dev/rollback-26.sql`, `modules/support/{support-model,attachment-validate,support.service}.ts`, `modules/notifications/{templates,deliveries.service}.ts`, rota `POST /api/suporte`, anexos `/minha-conta/suporte/anexos/[id]` e `/admin/atendimento/anexos/[id]`, job `retry-notifications` (22_007), menu "Atendimento" + permissão por rota + badge "aguardando equipe", `tests/db/setup.ts` (truncateAll inclui as tabelas novas).
- MIGRATION: aplicada SÓ em `infinity_store_test`. Prévia e dev: ainda não.
- BUG REAL (testes): entrega de e-mail presa em `pending` — `next_attempt_at`/`created_at` vinham do `now()` do Postgres/Docker (à frente) e o claim compara com o relógio do Node. Corrigido: tempos da entrega pelo relógio da aplicação.
- TESTES: `stage26-support` 23/23, `stage26-route` 4/4 (rota real, só a sessão simulada), unit `support-model` 5, `attachment-validate` 4, `templates` 3, `roles` 3.
- PORTAS: prévia :3300 PARADA (era minha; precisava liberar a DLL do Prisma para `prisma generate`). Será reconstruída no fechamento.

### BLOCO 26.2 — UI cliente + painel — STATUS: CONCLUÍDO
- Cliente: `/minha-conta/suporte` (+ `novo`, `[numero]`), `components/store/account/{support-ui,support-thread,not-accessible}.tsx`, navegação "Atendimento" com ponto discreto, ajuda do pedido → atendimento contextual, "Tenho uma dúvida sobre minha devolução", contato público orientando. Painel: `/admin/atendimento` (+ `[numero]`, `actions.ts`), `components/admin/support-forms.tsx` (texto controlado, não se perde em falha), linha na Visão Geral.
- BUGS REAIS achados na validação e corrigidos: (1) seletor de pedido perdia a pré-seleção vinda de pedido antigo (> 20 pedidos) — o pedido pedido entra na lista se for do cliente, limite 50 + dica (teste de regressão); (2) texto sr-only do indicador escapava da faixa rolável e esticava a página em 320 px (`relative` no link); (3) seletor de responsável mostrava "Sem responsável" depois de "Atribuir a mim" (select não controlado mantinha o valor antigo — `key`); (4) botão "Preciso de ajuda com este pedido" estourava 320 px (quebra de linha).

### FECHAMENTO — evidências
- Vitest **780/781** (única falha: exportação — Windows sem `zip`, prova Linux/CI pendente). typecheck/lint limpos.
- Build de produção limpo `.next-e2e` (compilação/tipos/páginas OK; exit 1 só pela cópia standalone EPERM do Windows); `tsconfig.json`/`next-env.d.ts` restaurados.
- E2E contra `next start -p 3300` (prévia `_test`): Etapa 26 **8/8** (2 rodadas + rodada final no lote); regressão (stage25, pos-compra, conta, checkout, catálogo, produto, busca, manutenção + 26): **57 aprovados + 3 pulados por desenho + 1 falha** (busca L — fixture de eventos gravada em 25/09 com datas relativas; a janela "7 dias × 28 anteriores" andou; a etapa não toca busca); endereço **6/6**.
- Cenários consumidos pela REVISÃO MANUAL (auditoria: `admin@infinity.local` concluiu/cancelou solicitações da Elisa em 27/09 18:53–18:54 UTC; confirmou o estorno manual do cenário K da 25 em 26/09 16:12 UTC): restaurados só em `_test` — `reset-after-sales-demo.ts` (3 solicitações fixas da Elisa) e `prepare-stage25.ts --novo-conjunto` (novo A–N = 204–217; os antigos ficaram como estavam; nenhum estorno/estoque editado).
- React #418 (hidratação) INTERMITENTE nas páginas de pedido da conta, só com captura de página inteira/redimensionamento durante a hidratação (~5–10% das cargas). Experimento: build com layout/navegação da Etapa 25 → continua (inclusive em pedido sem nada da Etapa 26 no HTML inicial) ⇒ pré-existente. REQUER REVISÃO (não bloqueia; causa raiz não identificada).
- Migration: `_test` (rollback PROVADO: tabelas/registro removidos → `migrate deploy` reaplicou), prévia `_test`, dev (backup `backups/infinity_store-pre-26-20260927-172538.dump`, validado com `pg_restore -l`). Dev depois: 16 migrations, 0 pedidos/clientes/atendimentos, 14 produtos, 170 eventos (inalterado).
- Capturas: `test-results/stage26/` (10 telas × 1440/1280/768/390/320 = 50).
- Prévia deixada: http://localhost:3300 (banco `infinity_store_preview_test`), adapters de teste ligados (outbox, fixtures).

## CORREÇÃO PRIORITÁRIA (antes da 26A) — admin sem acesso ao Atendimento — CONCLUÍDA
- SINTOMA: admin logado via "Atendimento" no menu e `/admin/atendimento` redirecionava para `/admin?sem-permissao=1` ("Você não tem acesso àquela área").
- CAUSA RAIZ: **sessão stale + duas fontes de verdade**. O middleware decidia pela lista de permissões gravada no JWT NO LOGIN (válido 8 h); menu, páginas e serviços usam `loadSessionUser` (banco, desde a 23B). A sessão do revisor foi emitida antes da migration `20261001120000_support` (prévia migrada 27/09 19:27 UTC; revisão do admin 18:53 UTC) → token sem `support.*`, banco com. Role/seed/guard corretos: admin e atendimento têm `support.read/reply/manage` no banco.
- CORREÇÃO: `src/middleware.ts` (runtime Node) relê o usuário do banco (`loadSessionUser`) e decide por `modules/auth/admin-route-guard.ts: adminRouteDecision` (permissão explícita da rota, sem bypass por papel). `lib/auth.config.ts`: o JWT só identifica (id + iat); papéis/permissões não entram mais no token e são removidos de tokens antigos. Mudança de RBAC vale na próxima requisição (concessão e revogação), sem novo login.
- TESTES: `src/modules/auth/__tests__/admin-route-guard.test.ts` (fila/detalhe/anexo por papel; sem bypass; menu visível ⇔ rota liberada para TODO papel e item; JWT sem snapshot) e `tests/db/rbac-26a.test.ts` (banco: admin lista/abre/responde/nota/atribui; atendimento abre; estoque/financeiro sem menu, rota barrada, serviço nega; papel só-suporte não abre pós-venda/estoque/pedidos/financeiro; sessão emitida antes ganha e perde a permissão sem novo login). Vitest 789/790 (só exportação/Windows). E2E stage26 8/8 + fluxos-criticos (1ª rodada) com a prévia reconstruída.
- `refunds.execute` (inalterado): admin + atendimento. Decisão desejada (atendimento não executa movimentação financeira final) = PENDÊNCIA do bloco de RBAC da 26A.

## Pendências (próxima etapa, NÃO iniciada)
Resend real (credencial + domínio verificado); sinal de atendimento no Centro de Atenção (se fizer sentido sem score); antivírus de anexos; política de retenção/anonimização; marcador de leitura por atendente (hoje um para a equipe); indicador da navegação atualizar sem recarga; migrar e-mails antigos para os templates centrais; causa raiz do #418 intermitente; reseed temporal da fixture de busca; prova Linux/CI.

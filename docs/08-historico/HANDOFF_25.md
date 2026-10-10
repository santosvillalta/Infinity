# HANDOFF — Etapa 25 (logística e pós-venda operacional)

> [Índice da documentação](../README.md) › **Histórico das etapas**

> Arquivo de progresso curto (proteção contra perda de contexto). Estado detalhado: `PROJECT_CONTEXT.md`.

## Bloco atual
25.0 — preflight e higiene (em andamento)

## 25.0 — preflight
- Estado de partida confirmado: 14 migrations (última `20260929120000_after_sales`), 24B.3 CONCLUÍDA E HARDENED.
- Higiene: a sessão Claude anterior (343e47fb) seguiu viva em paralelo e às 21:21–21:25 de 25/09 RECRIOU `.next-e2e-limpo`, alterou `tsconfig.json`/`next-env.d.ts` (apontando para `.next-e2e-limpo/types`) e subiu `next start -p 3002`. Resolvido: processo encerrado (árvore Claude, ociosa), pasta removida, `tsconfig.json`/`next-env.d.ts` restaurados para `.next`. Exclusões `.next-*` já cobrem git/Docker/export.
- Portas: 3300 = prévia de produção desta sessão (banco `infinity_store_preview_test`, build `.next-e2e`); 3000/3001/3002 livres.

## Mapa de domínio (achados do preflight)
- `ShippingProvider` só tem `quote()`; `Shipment` tem `events Json`, `labelUrl`, `status` (pending, label_created, posted, in_transit, delivered, returned, lost).
- `registerShipment`/`changeOrderStatus` NÃO travam o pedido (risco nº 1).
- `refundPayment` NÃO considera estornos anteriores nem é idempotente (clique duplo = 2 estornos no gateway; teto só `payment.amountCents`). Não existe tabela de estorno: só `payment_transactions` (kind `refund` existe e não é usado).
- Estoque vendável = soma de `inventory_movements` (imutável, trigger sem negativo). `return_` existe no enum e é positivo.
- RBAC vem do banco (roles/permissions); permissões novas só pelo seed — migration precisa inserir (idempotente).

## Decisões de desenho (25.0)
- Ordem de lock documentada: `orders` → `after_sales_requests` → `return_cases` → `shipments`/`return_shipments` → `payments` → `products` (estoque).
- HOLD de expedição: cancelamento ativo (open/under_review/approved) bloqueia `registerShipment` e `changeOrderStatus→shipped`, revalidado sob `FOR UPDATE` do pedido. Sem status novo de pedido.
- Tracking: porta NOVA `modules/shipping/ports/logistics-provider.ts` (capabilities `track`/`reverseLabel`), separada do `ShippingProvider.quote()` (não força adapters de cotação). Registro por código em `shipments.tracking_provider`. Melhor Envio: rastreio exige id de etiqueta comprada pelo ME (não existe no fluxo atual) → UNSUPPORTED declarado; fixture só fora de produção.
- Eventos: tabela `shipment_tracking_events` (normalizados, dedupe por `dedupe_key`, sem payload bruto), para envio original E reverso (CHECK exatamente um).
- Pedido → entregue por tracking: reconciliador explícito, DESLIGADO por padrão (`config/logistics.ts`), NEEDS_REVIEW.
- Devolução operacional: `return_cases` (1 por solicitação aprovada, idempotente), `return_items` (qtd na unidade do item do pedido — pacotes/unidades), `return_shipments` (separado de `shipments` para não contaminar `orderHasLeftStock`).
- Quarentena/danificado: SÓ contadores no `return_items` (bucket lógico), nenhum movimento; "vendável" = movimento `return_` único por decisão (índice único). Kit `from_components`: sem reposição automática (NEEDS_REVIEW).
- Estorno: ledger novo `payment_refunds` (não existia tabela; `payment_transactions` é log de transição). Teto = pago − estornos ativos, sob `FOR UPDATE` do pagamento + trigger. Sem gateway → `manual_pending` (nunca sucesso inventado). Frete fora da automação (NEEDS_REVIEW). Permissão nova `refunds.execute` (admin) inserida pela migration.

## Migration
`20260930120000_logistics_returns` (aditiva) — aplicada em `infinity_store_test` e `infinity_store_preview_test`. **Dev: ainda NÃO** (aplicar só após backup, no fechamento).
- ATENÇÃO: o arquivo da migration foi EDITADO depois de aplicado nos dois `_test` (permissão também para atendimento). No fechamento: rodar o ROLLBACK documentado nos dois `_test` (script `scripts/dev/rollback-25.sql`, a criar), apagar a linha em `_prisma_migrations`, `migrate deploy` de novo (checksum final) — isso também PROVA o rollback. Só então backup + deploy no dev.
- RBAC: `refunds.execute` = admin + atendimento (preserva o aprovado: atendimento já estornava). NEEDS_REVIEW restringir.

## Checkpoints
### BLOCO 25.1 — concorrência — STATUS: CONCLUÍDO
- ALTERAÇÕES: `orders.service` (`lockOrder`, `shippingHold`; `registerShipment` e `changeOrderStatus` revalidam sob `FOR UPDATE`; schema de expedição `.strict()` + `trackingProvider`), `config/logistics.ts` (`SHIPPING_HOLD_MESSAGE`, ordem de lock).
- TESTES: `tests/db/stage25-concurrency.test.ts` 9/9 (hold aberto/em análise/aprovado/recusado; corridas B e C com lock segurado + prova em `pg_locks`; laço A com Promise.all ×8). Regressão: after-sales 10/10, orders 11/11.
- RISCOS: nenhum novo; `postedAt` não é mais sobrescrito ao corrigir dados de envio já postado (melhoria).
- LINKS: SEM PÁGINA VISUAL DIRETA (a mensagem aparece no painel no bloco 25.6).

### BLOCO 25.2 — tracking — STATUS: EM ANDAMENTO
- Feito: porta `logistics-provider.ts`, registro `logistics.registry.ts` (+ `safeTrackingUrl`), fixture `integrations/shipping/fixture`, ME declarado sem capacidade, `tracking.service.ts` (claim/cooldown, timeout, dedupe, só-para-frente, reconciliador desligado), job `sync-tracking` (lockKey 22006), env `LOGISTICS_PROVIDER_MODE`/`PAYMENT_GATEWAY_MODE`.
- Falta: testes de tracking; UI.

### BLOCO 25.2 — tracking — STATUS: SERVIÇO CONCLUÍDO (UI pendente em 25.6)
- TESTES: `src/modules/shipping/__tests__/tracking-model.test.ts` 5/5; `tests/db/stage25-tracking.test.ts` 9/9 (dedupe, falha preserva estado, cooldown atômico 5→1 chamada, sem capacidade, timeout, job).
- Fixture: eventos em MINUTOS após a postagem (evento no futuro distante é descartado pelo serviço — trava anti-relógio).

### BLOCO 25.5 (parte serviço) — estorno — STATUS: SERVIÇO CONCLUÍDO
- `modules/payments/refunds.service.ts` (ledger, teto sob lock, idempotência, manual_pending, confirm/cancel manual, teto de devolução, fecha cancelamento quando estorno total conclui).
- `refundPayment` legado passa pelo ledger (exige `refunds.execute`; mantém mensagem e auditoria `payment.refunded` em todo estorno CONCLUÍDO).
- Porta `PaymentGateway.refund(..., idempotencyKey)`; MP usa a chave do estorno (corrige colisão de 2 parciais de mesmo valor). Gateway de teste `integrations/payments/fixture` só p/ pagamentos `gateway="fixture"` fora de produção.
- Regressão: payments 16/16, refund-stock 8/8, orders 11/11, hardening, finance, seed, config OK.

### BLOCOS 25.3/25.4/25.5 — devolução, recebimento, inspeção, estoque, estorno, cancelamento — STATUS: SERVIÇOS CONCLUÍDOS
- `modules/returns/returns.service.ts` (authorizeReturn, createReturnShipment provider|manual, cancelReturn, receiveReturn, inspectReturnItem, resolveQuarantine, getReturnForAdmin/Customer, readReturnLabel), `config/returns.ts`, `modules/after-sales/cancellation.service.ts` (executeCancellation), e-mails `sendReturnEmail`/`sendRefundEmail`.
- TESTES: `tests/db/stage25-returns.test.ts` 20/20. Total Etapa 25 integração: 38/38 (+5 unit).
- BUG REAL achado pelos testes e corrigido: checagem de chave de idempotência ANTES do lock (clique duplo simultâneo estourava índice único) — agora lock do pedido primeiro em refunds/envio reverso/inspeção/quarentena + fallback P2002.
- Permissões: operar devolução = `orders.status`; voltar ao vendável/quarentena = + `inventory.write`; estorno = `refunds.execute`.

### BLOCO 25.6 — UI + anexos — STATUS: IMPLEMENTADO (validação visual pendente)
- Anexos: `modules/after-sales/attachments.service.ts`, rota `POST /api/pos-venda/fotos` (CSRF origem), leitura `/minha-conta/anexos/[id]` (dono) e `/admin/pos-venda/arquivos/{foto|etiqueta}/[id]` (RBAC); etiqueta cliente `/minha-conta/devolucoes/etiqueta/[id]`; `lib/private-file-response.ts`.
- Admin: `/admin/pos-venda` (abas Precisa de ação / Devoluções + filtro de tipo; badge por linha; contador do menu = "precisa de ação"), `/admin/pos-venda/[id]` (blocos solicitação, pedido, envio original+rastreio, executar cancelamento, autorizar devolução, devolução (tabela por item), envio reverso (etiqueta/manual), rastreio reverso, recebimento, inspeção+estoque, quarentena, reembolso, fotos, histórico), componente `components/admin/ops-action.tsx` (ANTES→DEPOIS do servidor, "Entendi", trava no envio). `/admin/pedidos/[id]`: hold explica e esconde a expedição, rastreio automático (select), eventos + atualizar, estornos do ledger, chave `k`.
- Cliente: `/minha-conta/pedidos/[numero]` — rastreio com eventos/última atualização, destaque "o que depende de você", `ReturnCard` (etapas reais, envio reverso separado, baixar etiqueta, reembolso), fotos (`PhotoUpload`), instrução real (`settings.returns.instructions`, vazia = nada inventado).
- TESTES: `stage25-attachments` 4/4, `returns-model` 4/4.

### Fechamento parcial (preparo)
- readiness: `TEST_ADAPTERS` (BLOCKED se fixture/outbox ligados) e `TRACKING` (WARNING: integração real pendente).
- ROLLBACK PROVADO: `scripts/dev/rollback-25.sql` executado nos 2 bancos `_test` (tabelas/colunas/permissão removidas; 95 pedidos da prévia intactos) → `migrate deploy` reaplicou a versão final (15 migrations, "up to date").
- Fixtures prévia: `scripts/e2e/prepare-stage25.ts` (cliente Fábio, senha em `scripts/e2e/accounts.ts`), env `LOGISTICS_PROVIDER_MODE=fixture PAYMENT_GATEWAY_MODE=fixture`. Mapa em auditoria `fixture.stage25.scenarios` (`--json`); `--fresh` cria cenário novo p/ E2E. Prévia atual: A=108 B=109 C=110 D=111 E=112 F=113 G=114 H=115 I=116 J=117 K=118 L=119 M=120 N=121 (estados conferidos no banco).

### Dev + build + E2E
- Backup dev: `backups/infinity_store-pre-25-20260926-094612.dump` (validado: 63 tabelas). Migration aplicada no dev (15, up to date); dev continua 0 pedidos / 0 clientes / 170 eventos.
- Build limpo `.next-e2e`: compilação/tipos/19 páginas OK, BUILD_ID; exit 1 só pela cópia do standalone (24 EPERM symlink Windows). Scripts de apoio no scratchpad (env25.ps1/build25.ps1): restaura tsconfig/next-env.
- Prévia: `next start -p 3300`, banco `infinity_store_preview_test`, LOGISTICS_PROVIDER_MODE/PAYMENT_GATEWAY_MODE=fixture, EMAIL_TRANSPORT=outbox, ADDRESS_LOOKUP_PROVIDER=fixture.
- `tests/e2e/stage25.spec.ts` 5/5. Corrigidos na validação: (tela) botão da etiqueta sem quebra em 320 px; (tela) grade do detalhe do pós-venda crescendo até a tabela em ≤768 px (`grid-cols-1`); (teste) regex com NBSP do R$, PNG inválido, `details` já aberto, rótulo ambíguo.

### FECHAMENTO — STATUS: ETAPA 25 CONCLUÍDA E HARDENED (integrações reais pendentes)
- Vitest **739/740** (só exportação/Windows). Novo teste de inventário de jobs atualizado (`sync-tracking`).
- E2E build de produção: principal **45 + 3 pulados por desenho** · endereço **6/6** · Etapa 25 **5/5** (2 rodadas seguidas). Metodologia igual à 24B.3 (endereço em rodada separada).
- Achados de ambiente (não da Etapa 25, investigados com prova): (a) lote E2E único com `checkout-endereco` + `checkout` + `conta` faz `conta` 2º teste falhar por estado em memória do servidor (checkout/carrinho/cotação NÃO alterados na etapa); (b) 1 teste de analytics 23C.2 intermitente por relógios misturados (Node `paidAt` × `now()` do Postgres/Docker; `collect.ts:224`, pré-existente) — REQUER REVISÃO.
- typecheck/lint limpos; dev: 15 migrations, 0 pedidos/clientes/solicitações/devoluções/estornos, 170 eventos (inalterado); capturas em `test-results/stage25/` (21).
- Prévia deixada rodando: http://localhost:3300 (banco `infinity_store_preview_test`, fixtures ligadas). Links verificados com sessão real (29/29 = 200).

## Pendências para a próxima etapa
Integração real de rastreio/etiqueta (Melhor Envio com compra de etiqueta) e estorno real (MP com credencial); sinais de pós-venda no Centro de Atenção; política de frete no estorno; `refunds.execute` para atendimento; kit na devolução; reconciliador de entrega por rastreio; relógio único em analytics; rate limit/cooldown compartilhados (multi-instância); prova Linux/CI (exportação, fluxos-criticos, atencao).

# HANDOFF — Etapa 24B.3 (pós-compra) → Etapa 25

> [Índice da documentação](../README.md) › **Histórico das etapas**

Reconciliação de 26/09/2026. Nenhum código de aplicação alterado nesta reconciliação. Detalhe funcional em `PROJECT_CONTEXT.md` (seção "Pós-compra — Etapa 24B.3").

## Estado final

**24B.3 — CONCLUÍDA E HARDENED.** Central do pós-compra (estados separados de pedido × pagamento × envio × solicitação × documento), solicitações de cancelamento/devolução **para análise**, fila `/admin/pos-venda`, e-mails idempotentes, analytics sem PII.

Regras confirmadas no código e nos testes:
- solicitação de cancelamento ≠ pedido cancelado; solicitação de devolução ≠ mercadoria recebida;
- aprovar/concluir não altera pagamento, estoque, envio nem fiscal (integração + E2E + consulta na prévia);
- estorno ≠ reposição de estoque (regra da 23B, `stockOnRefund`, intacta);
- dono no `where` (IDOR), `.strict()` (mass assignment), Server Actions com checagem de Origin (CSRF), rate limit por cliente, índice único parcial (idempotência), `version` (concorrência otimista no painel), auditoria na mesma transação.

## Testes (reproduzidos nesta sessão)

| Conjunto | Resultado |
|---|---|
| Unit + integração da 24B.3 (`after-sales*`, `order-view`, `password-policy`) | 23/23 |
| Vitest completo | **688/689** — falha única: `tests/db/ops.test.ts` (exportação); WSL sem `zip`/`unzip` |
| E2E `pos-compra` (build de produção) | 5/5 |
| E2E `conta`, `checkout`, `catalogo`, `produto`, `busca`, `manutencao` | 40 aprovados + 3 pulados por desenho (exemplo só em `next dev`) |
| E2E `checkout-endereco` | 6/6 |
| E2E `fluxos-criticos` (29), `atencao` (1) | **não executados** — exigem `reset.sh` (WSL sem `psql`/`node`) |
| typecheck / lint | limpos |

Alvo E2E: build limpo `NEXT_DIST_DIR=.next-e2e`, `next start -p 3300`, banco `infinity_store_preview_test`, `EMAIL_TRANSPORT=outbox`, `ADDRESS_LOOKUP_PROVIDER=fixture`. Antes: `scripts/e2e/reset-after-sales-demo.ts`.

## Migrations

14; última `20260929120000_after_sales` (aditiva). `migrate status` "up to date" em `infinity_store` (dev), `infinity_store_test` e `infinity_store_preview_test`. `migrate diff` banco × schema: só as diferenças conhecidas do SQL manual (defaults `gen_random_uuid()`, índices trgm/parciais, `search_vector`, nomes de índice, `ON UPDATE`) — nenhuma coluna/tabela divergente.

## RISCO TÉCNICO Nº 1 DA ETAPA 25

> **createAfterSalesRequest trava Order com FOR UPDATE, mas registerShipment/changeOrderStatus não participam da mesma estratégia de locking; cancelamento solicitado e expedição simultânea precisam ser serializados/revalidados na Etapa 25.**

Hoje o efeito é nulo (a solicitação não cancela nada; uma pessoa decide) e o teste de concorrência atual não detecta o caso. Não corrigido na 24B.3 por ser fluxo de envio (alto risco) sem regressão provada.

## Achados

1. Risco acima.
2. **Higiene de build (resolvido no fechamento operacional):** `.next-e2e-limpo` não estava coberto. `.gitignore` (`/.next-*/`), `.dockerignore` (`.next-*`) e `scripts/ops/export.sh` (exclusão ancorada `./.next-*` + checagem de vazamento `-path './.next-*'`) agora cobrem qualquer distDir alternativo; `.next` normal e o Dockerfile inalterados. Prova com o mesmo `tar` do script: 0 diretórios `.next*`, 456/456 arquivos de código, `src/*/storage` presentes. `.next-e2e-limpo` removido (artefato, sem referências). Restam `.next` (dev), `.next-preview` (prévia dev) e `.next-e2e` (build de produção da reconciliação).
3. **Build no Windows:** `next build` sai com código 1 na cópia do `standalone` (EPERM de symlink). Artefatos de `next start` íntegros. O build também injeta `<distDir>/types` no `tsconfig.json` (revertido).
4. Processos da sessão anterior (3001 `next dev`, 3002 `next start`) — comprovadamente iniciados pelo Claude (horário de criação = comando no transcript) — encerrados. Porta 3000 não estava em uso.

## Pendências / limitações

- Prova Linux/CI da exportação e dos E2E `fluxos-criticos`/`atencao`.
- Rate limits, recibos de busca e caches em memória (uma instância).
- `TRACKING_LINKS` vazio; sem `ShippingProvider.track()`.
- Produção bloqueada pelos itens da seção 11m (domínio, Mercado Pago, Resend, chave de cifra, catálogo, frete, dados legais, hospedagem).

## Passa para a Etapa 25

`track()` + job de eventos logísticos; link externo por transportadora da lista segura; logística reversa (`returns`, `return_items`, `return_shipments`); recebimento → inspeção → decisão de estoque (movimento `return_` só se revendável); estorno a partir da solicitação pelo fluxo existente; trava do pedido também na expedição (achado 1); anexos quando apropriado. NF-e real fica fora, sem revisão própria.

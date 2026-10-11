-- R-87 — pedido feito SEM entrar na conta (decisão do dono, 10 e 11/10/2026). ADITIVA.
-- A marca diz que a sessão da conta não prova quem comprou: na conta, o pedido aparece sem endereço, observação, nota
-- fiscal e Pagar; a página pública do pedido exige a permissão do pedido (R-71). Ver docs/05-seguranca/R-87_PEDIDO_SEM_CONTA.md.
-- Rollback: docs/rollback/20261028130000_orders_placed_without_account.down.sql (DROP COLUMN; nada mais depende dela).
-- Revisão do PR #38 (M-5): o padrão é MARCADO (lado seguro) — pedido criado por código antigo na janela do deploy, ou por
-- caminho futuro que esqueça o campo, nasce "sem conta"; o checkout grava o valor explicitamente.
ALTER TABLE "orders" ADD COLUMN "placed_without_account" BOOLEAN NOT NULL DEFAULT true;

-- Pedidos ANTIGOS: ficam marcados (padrão), EXCETO os com prova de sessão — auditoria `order.placed` feita pelo cliente —
-- e que não são de orçamento (o pedido de orçamento é público; o cliente é ligado pelo e-mail). Na dúvida, marcado.
UPDATE "orders" o SET "placed_without_account" = false
WHERE o."source" <> 'quote'
  AND EXISTS (SELECT 1 FROM "audit_logs" a
              WHERE a."entity_type" = 'order' AND a."action" = 'order.placed' AND a."entity_id" = o."id"::text AND a."actor_type" = 'customer');

-- Troca (decisão do dono): motivo NOVO da devolução, `exchange` ("Quero trocar o produto"), combinada na análise — sem tipo novo.
ALTER TABLE "after_sales_requests" DROP CONSTRAINT IF EXISTS "after_sales_requests_reason_check";
ALTER TABLE "after_sales_requests" ADD CONSTRAINT "after_sales_requests_reason_check"
  CHECK ("reason" IN ('changed_mind','exchange','wrong_product','damaged','incompatible','delay','payment_issue','other'));

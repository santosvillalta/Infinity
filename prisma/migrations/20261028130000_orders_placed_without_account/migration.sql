-- R-87 — pedido feito SEM entrar na conta (decisão do dono, 10 e 11/10/2026). ADITIVA.
-- A marca diz que a sessão da conta não prova quem comprou: na conta, o pedido aparece sem endereço, observação, nota
-- fiscal e Pagar; a página pública do pedido exige a permissão do pedido (R-71). Ver docs/05-seguranca/R-87_PEDIDO_SEM_CONTA.md.
-- Rollback: docs/rollback/20261028130000_orders_placed_without_account.down.sql (DROP COLUMN; nada mais depende dela).
ALTER TABLE "orders" ADD COLUMN "placed_without_account" BOOLEAN NOT NULL DEFAULT false;

-- Pedidos ANTIGOS: marcados, exceto os com prova de sessão (auditoria `order.placed` feita pelo cliente). Pedido de orçamento
-- sempre marcado (o pedido de orçamento é público; o cliente é ligado pelo e-mail). Na dúvida, marcado (decisão do dono).
UPDATE "orders" o SET "placed_without_account" = true
WHERE o."source" = 'quote'
   OR NOT EXISTS (SELECT 1 FROM "audit_logs" a
                  WHERE a."entity_type" = 'order' AND a."action" = 'order.placed' AND a."entity_id" = o."id"::text AND a."actor_type" = 'customer');

-- Troca (decisão do dono): motivo NOVO da devolução, `exchange` ("Quero trocar o produto"), combinada na análise — sem tipo novo.
ALTER TABLE "after_sales_requests" DROP CONSTRAINT IF EXISTS "after_sales_requests_reason_check";
ALTER TABLE "after_sales_requests" ADD CONSTRAINT "after_sales_requests_reason_check"
  CHECK ("reason" IN ('changed_mind','exchange','wrong_product','damaged','incompatible','delay','payment_issue','other'));

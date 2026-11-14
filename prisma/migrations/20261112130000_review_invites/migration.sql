-- CONVITE PARA AVALIAR POR E-MAIL — quem comprou, com ou sem conta (docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md; R-218).
-- ADITIVA: duas tabelas novas, nenhuma coluna nova em tabela existente.
--  * review_invite_optouts: quem pediu para NÃO receber pedidos de avaliação. Guarda só o HMAC do e-mail normalizado (nunca o e-mail).
--  * product_review_invite_uses: o link de avaliar vale UMA vez por (pedido, produto). A linha nasce na MESMA transação da avaliação
--    e fica mesmo se a avaliação for apagada depois (o link continua gasto).
-- Rollback: docs/rollback/20261112130000_review_invites.down.sql.
CREATE TABLE "review_invite_optouts" (
  "email_hash" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "review_invite_optouts_pkey" PRIMARY KEY ("email_hash"),
  CONSTRAINT "review_invite_optouts_hash_chk" CHECK ("email_hash" ~ '^[A-Za-z0-9_-]{43}$')
);

CREATE TABLE "product_review_invite_uses" (
  "order_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "review_id" UUID,
  "used_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "product_review_invite_uses_pkey" PRIMARY KEY ("order_id", "product_id")
);
ALTER TABLE "product_review_invite_uses" ADD CONSTRAINT "product_review_invite_uses_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_review_invite_uses" ADD CONSTRAINT "product_review_invite_uses_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_review_invite_uses" ADD CONSTRAINT "product_review_invite_uses_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "product_reviews"("id") ON DELETE SET NULL ON UPDATE CASCADE;

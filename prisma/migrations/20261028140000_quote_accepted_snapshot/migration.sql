-- R-102 — foto dos valores que o CLIENTE aprovou (total, subtotal, desconto, frete, itens), gravada na aprovação e conferida na
-- conversão em pedido. ADITIVA; nula para orçamentos aceitos antes desta versão (precisam ser reabertos e reenviados).
-- Ver docs/03-funcionalidades/R-102_ORCAMENTO_VALORES_APOS_ACEITE.md.
-- Rollback: docs/rollback/20261028140000_quote_accepted_snapshot.down.sql (DROP COLUMN; nada mais depende dela).
ALTER TABLE "quotes" ADD COLUMN "accepted_snapshot" JSONB;

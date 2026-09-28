-- Etapa 12 — idempotência do checkout: um pedido por chave (retry do usuário não duplica pedido/reserva).
ALTER TABLE orders ADD COLUMN idempotency_key text;
CREATE UNIQUE INDEX orders_idempotency_key_uq ON orders (idempotency_key) WHERE idempotency_key IS NOT NULL;
-- Origem do pedido (site/orçamento) para o histórico; default cobre os existentes.
ALTER TABLE orders ADD COLUMN source text NOT NULL DEFAULT 'site';

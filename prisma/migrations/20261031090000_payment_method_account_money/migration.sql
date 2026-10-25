-- CP-07 (docs/04-pagamentos/CP07_SALDO_E_DEBITO.md): saldo do Mercado Pago paga o pedido no Checkout Pro.
-- Aditiva. Rollback: o Postgres não remove valor de enum sem recriar o tipo — reverter o código; o valor fica, inofensivo.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'account_money';

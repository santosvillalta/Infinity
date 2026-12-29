-- R-231: o último pedido feito deste carrinho, para um envio repetido ir para ele. Coluna nula; o passado não é preenchido.
ALTER TABLE "carts" ADD COLUMN "last_order_id" UUID;

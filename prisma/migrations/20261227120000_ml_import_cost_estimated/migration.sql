-- R-229: venda importada do Mercado Livre anterior ao primeiro custo pode usar o custo de hoje, por decisão do dono. A marca diz que é ESTIMADO.
-- Aditiva: coluna com padrão; o código antigo a ignora.
ALTER TABLE "channel_order_items" ADD COLUMN "cost_estimated" BOOLEAN NOT NULL DEFAULT false;

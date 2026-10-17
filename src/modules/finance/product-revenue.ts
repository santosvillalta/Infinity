import { Prisma } from "@/generated/prisma/client";

/**
 * Receita do PRODUTO — fonte única (pacote financeiro, revisão do PR #77, A2 e M1; docs/03-funcionalidades/PACOTE_FINANCEIRO.md §9
 * e §10): itens − desconto − estorno da linha da view, SEM o frete cobrado. O lucro por produto também não desconta o frete pago: o
 * frete é do pedido e do canal, que o mostram à parte. Vale nos dois canais (no Mercado Livre é a "margem dos itens, antes do frete").
 * Usada por `moneyByProduct`, o "por produto" do Financeiro, o resumo do produto e os indicadores com filtro de produto/categoria.
 * `alias` = prefixo da view na consulta (por exemplo, "l."); é sempre uma constante do código, nunca entrada de usuário.
 */
export const productRevenueSql = (alias = "") => Prisma.raw(`(${alias}items_revenue_cents - ${alias}discount_cents - ${alias}refunded_cents)`);

/**
 * Colunas de dinheiro de `v_sale_lines_profit` conforme o filtro (§10 e §11): com filtro de PRODUTO ou CATEGORIA, a receita do
 * produto (sem frete), frete pago 0 e lucro sem o frete pago — o mesmo número do card do produto e de `moneyByProduct`; sem filtro,
 * o resultado da loja (com o frete), direto da view. Usadas pelos indicadores (`totals`), pelo detalhe (`getMetricDrill`) e pelo
 * gráfico da Visão Geral (`series`), para os três somarem o mesmo.
 */
export const saleMoneyCols = (produto?: string, categoria?: string) => (produto || categoria
  ? { revenue: productRevenueSql(), shipping: Prisma.raw("0"),
      profit: Prisma.sql`(${productRevenueSql()} - cost_cents - channel_fee_cents - gateway_fee_cents - tax_cents)` }
  : { revenue: Prisma.raw("revenue_cents"), shipping: Prisma.raw("shipping_cost_cents"), profit: Prisma.raw("profit_cents") });

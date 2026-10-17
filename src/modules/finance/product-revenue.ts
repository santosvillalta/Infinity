import { Prisma } from "@/generated/prisma/client";

/**
 * Receita do PRODUTO — fonte única (pacote financeiro, revisão do PR #77, A2 e M1; docs/03-funcionalidades/PACOTE_FINANCEIRO.md §9
 * e §10): itens − desconto − estorno da linha da view, SEM o frete cobrado. O lucro por produto também não desconta o frete pago: o
 * frete é do pedido e do canal, que o mostram à parte. Vale nos dois canais (no Mercado Livre é a "margem dos itens, antes do frete").
 * Usada por `moneyByProduct`, o "por produto" do Financeiro, o resumo do produto e os indicadores com filtro de produto/categoria.
 * `alias` = prefixo da view na consulta (por exemplo, "l."); é sempre uma constante do código, nunca entrada de usuário.
 */
export const productRevenueSql = (alias = "") => Prisma.raw(`(${alias}items_revenue_cents - ${alias}discount_cents - ${alias}refunded_cents)`);

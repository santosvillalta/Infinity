/**
 * CATÁLOGO EXCLUSIVO DE FERRAMENTAS DE LEITURA — Infinity AI R1 (AI-01/AI-02).
 * Regras (verificadas por teste):
 *  - SÓ LEITURA. Cada ferramenta chama um serviço de domínio de leitura auditado contra efeito colateral. Este arquivo
 *    NÃO importa `../tools` (ferramentas de escrita de aliases da busca) nem nenhuma função de escrita/verificação no
 *    provedor de pagamento. Não há SQL livre, Prisma genérico, arquivo, URL, shell ou variável de ambiente.
 *  - O modelo só NOMEIA uma ferramenta e propõe argumentos; o servidor procura o nome numa allowlist (Map — nunca
 *    índice de objeto, então `__proto__`/`constructor` não resolvem nada), valida os argumentos com Zod `.strict()` e
 *    checa a permissão do DADO antes de executar. Permissão negada ⇒ a ferramenta nem é oferecida nem executada.
 *  - Saída determinística: métricas já formatadas pelo servidor (o modelo só pode repetir estes textos), tabela com o
 *    TOTAL real (nunca truncada em silêncio), notas de definição/limitação e link interno montado pelo servidor.
 *  - Nada de dado pessoal: sem nome/e-mail/telefone/documento/endereço de cliente, sem notas internas, sem mensagens.
 */
import { z } from "zod";
import type { Permission } from "@config/roles";
import { AI_CHAT } from "@config/ai";
import { PAYMENT_EXCEPTION_LABEL, type PaymentExceptionKind } from "@config/payments";
import { groupByCode } from "@config/maintenance";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";
import { periodTotals, lateToShipOrders } from "@/modules/insights/insights.service";
import { getInsights } from "@/modules/insights/engine.service";
import { getProductPerformance, getCostCoverage, getStockoutVsSales } from "@/modules/finance/finance.service";
import { listStockOverview } from "@/modules/inventory/inventory.service";
import { quoteQueue } from "@/modules/quotes/quotes.service";
import { openPaymentExceptionSummary } from "@/modules/payments/payment-exceptions.service";
import { unconfirmedPaymentCount } from "@/modules/payments/payment-creation.service";
import { unconfirmedRefundCount } from "@/modules/payments/refunds.service";
import { pendingAfterSalesCount } from "@/modules/after-sales/after-sales.service";
import { db } from "@/lib/db";
import { fmtDate, fmtInt, fmtMoney, fmtPct, periodArg, relChange, resolvePeriod, type ResolvedPeriod } from "./periods";

export type MetricKind = "brl" | "count" | "percent" | "text";
export type ToolMetric = { key: string; label: string; value: string; kind: MetricKind };
export type ToolTable = { columns: string[]; rows: string[][]; total: number; shown: number };
export type ToolOutput = {
  title: string;
  period: { label: string; comparison?: string; note?: string } | null;
  metrics: ToolMetric[];
  table: ToolTable | null;
  notes: string[];
  href: string | null;
};
export type ToolCtx = { user: SessionUser; now: Date };
type PermRule = { all: Permission[]; any?: Permission[] };
type ReadTool<S extends z.ZodTypeAny> = {
  name: string; purpose: string; argsHelp: string; permission: PermRule; sources: string[]; timeoutMs: number;
  input: S; run: (ctx: ToolCtx, args: z.infer<S>) => Promise<ToolOutput>;
};

const MAX_ROWS = AI_CHAT.maxRowsPerTool;
const canCost = (u: SessionUser) => hasPermission(u, "finance.read") && hasPermission(u, "costs.read");
/** texto vindo do BANCO é dado não confiável: sem marcação/controle/bidi, tamanho limitado */
export const safeData = (s: string, max = 80) => s.replace(/<[^>]*>/g, "").replace(/[<>]/g, "")
  .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁤⁦-⁩﻿]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const table = (columns: string[], rows: string[][], total: number): ToolTable => ({ columns, rows: rows.slice(0, MAX_ROWS), total, shown: Math.min(rows.length, MAX_ROWS, total) });
const truncNote = (shown: number, total: number) => (total > shown ? [`A lista mostra ${shown} de ${total} itens; os números agregados consideram todos.`] : []);
const periodOf = (p: ResolvedPeriod) => ({ label: p.current.label, comparison: p.previous.label, note: p.comparisonNote });
const STATUS_QUOTE: Record<string, string> = { new_: "novo", in_progress: "em análise", sent: "enviado ao cliente", accepted: "aceito (aguarda conversão)", rejected: "recusado", expired: "expirado", converted: "convertido" };
const SALES_DEF = "Faturamento = itens de pedidos pagos/em preparação/enviados/entregues + vendas importadas do Mercado Livre. Cancelados e estornados ficam fora; estorno parcial não é descontado; frete cobrado do cliente não entra.";

const noArgs = z.object({}).strict();
const periodOnly = (def: z.infer<typeof periodArg>) => z.object({ periodo: periodArg.default(def) }).strict();

// ------------------------------------------------------------------ catálogo
const vendasPeriodo: ReadTool<z.ZodObject<{ periodo: z.ZodDefault<typeof periodArg>; canal: z.ZodDefault<z.ZodEnum<["all", "site", "mercado_livre"]>> }, "strict">> = {
  name: "vendas_periodo",
  purpose: "Vendas de um período (faturamento, pedidos, itens, ticket médio) comparadas com o período anterior equivalente.",
  argsHelp: "periodo: hoje | semana_atual | semana_passada | 7d | 30d | mes_atual | mes_passado (padrão semana_atual); canal: all | site | mercado_livre (padrão all)",
  permission: { all: ["finance.read"] }, sources: ["v_sale_lines_profit"], timeoutMs: AI_CHAT.toolTimeoutMs,
  input: z.object({ periodo: periodArg.default("semana_atual"), canal: z.enum(["all", "site", "mercado_livre"]).default("all") }).strict(),
  async run({ user, now }, a) {
    const p = resolvePeriod(a.periodo, now);
    const [cur, prev] = await Promise.all([periodTotals(p.current, a.canal), periodTotals(p.previous, a.canal)]);
    const m: ToolMetric[] = [
      { key: "faturamento", label: "Faturamento no período", value: fmtMoney(cur.revenueCents), kind: "brl" },
      { key: "faturamento_anterior", label: "Faturamento no período de comparação", value: fmtMoney(prev.revenueCents), kind: "brl" },
      { key: "pedidos", label: "Pedidos no período", value: fmtInt(cur.orders), kind: "count" },
      { key: "pedidos_anterior", label: "Pedidos no período de comparação", value: fmtInt(prev.orders), kind: "count" },
      { key: "itens", label: "Itens vendidos no período", value: fmtInt(cur.items), kind: "count" },
      { key: "ticket", label: "Ticket médio no período", value: cur.ticketCents == null ? "sem pedidos" : fmtMoney(cur.ticketCents), kind: cur.ticketCents == null ? "text" : "brl" },
    ];
    const v = relChange(cur.revenueCents, prev.revenueCents);
    m.push({ key: "variacao_faturamento", label: "Variação do faturamento", value: v == null ? "sem base de comparação (período anterior zerado)" : fmtPct(v), kind: v == null ? "text" : "percent" });
    const notes = [SALES_DEF, p.comparisonNote];
    if (canCost(user)) {
      if (cur.missingCostLines > 0) { m.push({ key: "margem", label: "Margem do período", value: "indisponível — há vendas sem custo", kind: "text" }); m.push({ key: "linhas_sem_custo", label: "Linhas vendidas sem custo", value: fmtInt(cur.missingCostLines), kind: "count" }); notes.push("Margem incompleta não é apresentada: custo ausente nunca vira zero."); }
      else if (cur.marginRatio != null && cur.profitCents != null) {
        m.push({ key: "lucro", label: "Lucro de contribuição do período", value: fmtMoney(cur.profitCents), kind: "brl" }, { key: "margem", label: "Margem de contribuição do período", value: fmtPct(cur.marginRatio), kind: "percent" });
        notes.push("Lucro/margem de CONTRIBUIÇÃO = receita − custo do produto − tarifas − frete real − imposto configurado; não é lucro líquido (não inclui despesas fixas).");
      }
    }
    return { title: `Vendas — ${a.canal === "all" ? "todos os canais" : a.canal === "site" ? "site" : "Mercado Livre"}`, period: periodOf(p), metrics: m, table: null, notes, href: "/admin/financeiro" };
  },
};

const produtosMaisVendidos: ReadTool<z.ZodObject<{ periodo: z.ZodDefault<typeof periodArg>; ordem: z.ZodDefault<z.ZodEnum<["faturamento", "unidades"]>>; limite: z.ZodDefault<z.ZodNumber> }, "strict">> = {
  name: "produtos_mais_vendidos",
  purpose: "Produtos com mais vendas no período, por faturamento ou por itens vendidos.",
  argsHelp: "periodo (padrão 30d); ordem: faturamento | unidades (padrão faturamento); limite: 1 a 10 (padrão 5)",
  permission: { all: ["finance.read"] }, sources: ["v_sale_lines_profit", "products"], timeoutMs: AI_CHAT.toolTimeoutMs,
  input: z.object({ periodo: periodArg.default("30d"), ordem: z.enum(["faturamento", "unidades"]).default("faturamento"), limite: z.number().int().min(1).max(10).default(5) }).strict(),
  async run({ user, now }, a) {
    const p = resolvePeriod(a.periodo, now);
    const perf = await getProductPerformance(user, { from: p.current.from, to: p.current.to }, 500);
    const all = [...perf.topByRevenue].sort((x, y) => (a.ordem === "unidades" ? y.itemsCount - x.itemsCount : y.revenueCents - x.revenueCents));
    const cost = canCost(user);
    const cols = ["SKU", "Produto", "Itens", "Pedidos", "Faturamento", ...(cost ? ["Margem"] : [])];
    const rows = all.slice(0, a.limite).map((i) => [safeData(i.sku, 40), safeData(i.name), fmtInt(i.itemsCount), fmtInt(i.ordersCount), fmtMoney(i.revenueCents),
      ...(cost ? [i.missingCostLines > 0 ? "sem custo" : i.marginRatio == null ? "—" : fmtPct(i.marginRatio)] : [])]);
    const m: ToolMetric[] = all.slice(0, a.limite).map((i, k) => ({ key: `produto_${k + 1}`, label: `${k + 1}º: ${safeData(i.name)}`, value: a.ordem === "unidades" ? `${fmtInt(i.itemsCount)} itens` : fmtMoney(i.revenueCents), kind: a.ordem === "unidades" ? "text" : "brl" }));
    m.push({ key: "produtos_com_venda", label: "Produtos com venda no período", value: fmtInt(all.length), kind: "count" });
    return { title: `Produtos mais vendidos (${a.ordem})`, period: { label: p.current.label }, metrics: m, table: { ...table(cols, rows, all.length), shown: rows.length },
      notes: [SALES_DEF, "\"Itens\" é a quantidade de ofertas vendidas (um pacote conta 1); unidades de estoque podem ser maiores.", ...(cost ? ["Margem por produto só aparece quando TODAS as linhas têm custo."] : []), ...truncNote(rows.length, all.length)],
      href: "/admin/financeiro" };
  },
};

const estoqueBaixo: ReadTool<typeof noArgs> = {
  name: "estoque_baixo",
  purpose: "Produtos com estoque disponível igual ou abaixo do mínimo cadastrado (perto de acabar ou já zerados).",
  argsHelp: "sem argumentos",
  permission: { all: ["products.read"] }, sources: ["products", "stock (disponível = em estoque − reservado)"], timeoutMs: AI_CHAT.toolTimeoutMs,
  input: noArgs,
  async run({ user }) {
    const low = await listStockOverview(user, { lowOnly: true });
    const sorted = [...low].sort((x, y) => x.stock.available - y.stock.available);
    const rows = sorted.map((r) => [safeData(r.sku, 40), safeData(r.name), fmtInt(r.stock.available), fmtInt(r.stockMin), r.status === "active" ? "à venda" : r.status === "draft" ? "rascunho" : String(r.status)]);
    const zerados = sorted.filter((r) => r.stock.available <= 0).length;
    return { title: "Estoque no mínimo ou abaixo", period: null,
      metrics: [{ key: "total", label: "Produtos no estoque mínimo ou abaixo", value: fmtInt(sorted.length), kind: "count" }, { key: "zerados", label: "Produtos sem disponível (≤ 0)", value: fmtInt(zerados), kind: "count" }],
      table: table(["SKU", "Produto", "Disponível", "Mínimo", "Situação"], rows, sorted.length),
      notes: ["Disponível = em estoque − reservado (pedidos aguardando pagamento reservam). Inclui rascunhos.", ...truncNote(Math.min(rows.length, MAX_ROWS), sorted.length)], href: "/admin/estoque?low=1" };
  },
};

const riscoDeRuptura: ReadTool<z.ZodObject<{ periodo: z.ZodDefault<z.ZodEnum<["7d", "30d"]>> }, "strict">> = {
  name: "risco_de_ruptura",
  purpose: "Produtos que, no ritmo de vendas recente, devem acabar em poucos dias (dias de cobertura estimados pelo motor de insights).",
  argsHelp: "periodo: 7d | 30d (padrão 30d) — janela usada para medir o ritmo de vendas",
  permission: { all: ["finance.read"] }, sources: ["motor de insights (risco_estoque)"], timeoutMs: AI_CHAT.toolTimeoutMs,
  input: z.object({ periodo: z.enum(["7d", "30d"]).default("30d") }).strict(),
  async run({ user }, a) {
    const r = await getInsights(user, { periodo: a.periodo, tipo: "risco_estoque" });
    const items = r.insights.filter((i) => i.type === "risco_estoque");
    const rows = items.map((i) => [safeData(i.product?.sku ?? "", 40), safeData(i.product?.name ?? i.title), i.metrics?.available != null ? fmtInt(i.metrics.available) : "—",
      i.metrics?.daysOfCover != null ? `${fmtInt(i.metrics.daysOfCover)} dia(s)` : "—", i.confidence]);
    const insuf = (r.insufficient ?? []).filter((x) => x.type === "risco_estoque").length;
    return { title: "Risco de acabar o estoque", period: { label: r.range?.label ?? a.periodo },
      metrics: [{ key: "em_risco", label: "Produtos com risco de ruptura", value: fmtInt(items.length), kind: "count" }, { key: "sem_ritmo", label: "Produtos sem vendas suficientes para estimar o ritmo", value: fmtInt(insuf), kind: "count" }],
      table: table(["SKU", "Produto", "Disponível", "Cobertura estimada", "Confiança"], rows, items.length),
      notes: ["Cobertura = disponível ÷ ritmo de vendas da janela; é estimativa, não previsão garantida.", ...truncNote(Math.min(rows.length, MAX_ROWS), items.length)], href: "/admin/insights?tipo=risco_estoque" };
  },
};

const rupturaXVendas: ReadTool<z.ZodObject<{ periodo: z.ZodDefault<z.ZodEnum<["7d", "30d", "mes_atual"]>> }, "strict">> = {
  name: "ruptura_x_vendas",
  purpose: "Relação OBSERVÁVEL entre produtos sem estoque agora e as vendas deles no período atual × anterior.",
  argsHelp: "periodo: 7d | 30d | mes_atual (padrão 30d)",
  permission: { all: ["finance.read", "products.read"] }, sources: ["products", "v_sale_lines"], timeoutMs: AI_CHAT.toolTimeoutMs,
  input: z.object({ periodo: z.enum(["7d", "30d", "mes_atual"]).default("30d") }).strict(),
  async run({ user, now }, a) {
    const p = resolvePeriod(a.periodo, now);
    const r = await getStockoutVsSales(user, p.current, p.previous, MAX_ROWS);
    const rows = r.items.map((i) => [safeData(i.sku, 40), safeData(i.name), fmtInt(i.available), fmtInt(i.unitsPrevious), fmtInt(i.unitsCurrent)]);
    return { title: "Produtos sem estoque × vendas", period: periodOf(p),
      metrics: [{ key: "sem_estoque", label: "Produtos à venda sem disponível agora", value: fmtInt(r.total), kind: "count" },
        { key: "vendiam_e_pararam", label: "Sem estoque agora, com venda no período anterior e nenhuma no atual", value: fmtInt(r.soldBeforeNotNow), kind: "count" },
        { key: "venderam_nos_dois", label: "Sem estoque agora, com venda nos dois períodos", value: fmtInt(r.soldInBoth), kind: "count" }],
      table: table(["SKU", "Produto", "Disponível", "Unid. período anterior", "Unid. período atual"], rows, r.total),
      notes: ["Observação, não causa: sem histórico diário de disponibilidade não dá para saber quantos dias cada produto ficou sem estoque nem atribuir a queda à ruptura.",
        "Unidades = unidades-base vendidas (pacotes convertidos).", p.comparisonNote, ...truncNote(rows.length, r.total)], href: "/admin/estoque?low=1" };
  },
};

const pedidosAtencao: ReadTool<typeof noArgs> = {
  name: "pedidos_que_precisam_de_atencao",
  purpose: "Pedidos que exigem ação agora: despacho atrasado, pagos para preparar, aguardando pagamento, pós-venda e cobranças não confirmadas.",
  argsHelp: "sem argumentos",
  permission: { all: ["orders.read"] }, sources: ["orders", "after_sales_requests", "payments"], timeoutMs: AI_CHAT.toolTimeoutMs,
  input: noArgs,
  async run({ now }) {
    const [late, toShip, unpaid, afterSales, unconfirmed] = await Promise.all([
      lateToShipOrders(MAX_ROWS, now.getTime()),
      db.order.count({ where: { status: { in: ["paid", "preparing"] } } }),
      db.order.count({ where: { status: "awaiting_payment" } }),
      pendingAfterSalesCount(), unconfirmedPaymentCount(),
    ]);
    const rows = late.items.map((o) => [`#${o.number}`, o.status === "paid" ? "pago" : "em preparação", o.paidAt ? fmtDate(o.paidAt) : "—", fmtDate(o.deadline)]);
    return { title: "Pedidos que precisam de atenção", period: { label: `situação em ${fmtDate(now)}` },
      metrics: [
        { key: "atrasados", label: "Pedidos com despacho atrasado", value: fmtInt(late.total), kind: "count" },
        { key: "a_preparar", label: "Pedidos pagos para preparar e enviar", value: fmtInt(toShip), kind: "count" },
        { key: "sem_pagar", label: "Pedidos aguardando pagamento", value: fmtInt(unpaid), kind: "count" },
        { key: "pos_venda", label: "Solicitações de pós-venda aguardando a equipe", value: fmtInt(afterSales), kind: "count" },
        { key: "cobranca_nao_confirmada", label: "Cobranças com resultado não confirmado pelo Mercado Pago", value: fmtInt(unconfirmed), kind: "count" },
      ],
      table: table(["Pedido", "Situação", "Pago em", "Prazo de despacho"], rows, late.total),
      notes: ["Atrasado = prazo de despacho (dias úteis configurados) vencido e ainda sem postagem.", "Cobrança não confirmada NÃO é recusada nem aprovada: o resultado é desconhecido até a conciliação.",
        ...(late.scanLimitReached ? ["Mais de 1.000 pedidos pendentes: a contagem de atrasados considera os 1.000 mais antigos."] : []), ...truncNote(rows.length, late.total)],
      href: "/admin/operacao?filtro=atrasados" };
  },
};

function quoteTool(kind: "products" | "maintenance"): ReadTool<typeof noArgs> {
  const maint = kind === "maintenance";
  return {
    name: maint ? "fila_de_manutencao" : "orcamentos_aguardando",
    purpose: maint ? "Situação da fila de pedidos de manutenção (orçamentos de manutenção): novos, em análise, enviados, aceitos e os sintomas mais frequentes."
      : "Orçamentos de produtos que aguardam uma ação: novos/em análise (da loja), enviados (do cliente) e aceitos (conversão).",
    argsHelp: "sem argumentos",
    permission: { all: ["quotes.write"] }, sources: ["quotes", ...(maint ? ["quote_issues"] : [])], timeoutMs: AI_CHAT.toolTimeoutMs,
    input: noArgs,
    async run({ user, now }) {
      const q = await quoteQueue(user, kind, MAX_ROWS, now);
      const c = (s: string) => q.counts[s as keyof typeof q.counts] ?? 0;
      const rows = q.items.map((i) => [`#${i.number}`, STATUS_QUOTE[i.status] ?? i.status, `${fmtInt(i.ageDays)} dia(s)`, i.validUntil ? `${fmtDate(i.validUntil)}${i.expired ? " (vencida)" : ""}` : "—",
        ...(maint ? [i.issueGroups.map((g) => groupByCode(g)?.label ?? g).join(", ") || "—"] : [fmtInt(i.pendingPriceItems)])]);
      const m: ToolMetric[] = [
        { key: "aguardando_loja", label: "Aguardando a loja (novos + em análise)", value: fmtInt(c("new_") + c("in_progress")), kind: "count" },
        { key: "novos", label: "Novos", value: fmtInt(c("new_")), kind: "count" },
        { key: "em_analise", label: "Em análise", value: fmtInt(c("in_progress")), kind: "count" },
        { key: "aguardando_cliente", label: "Enviados, aguardando o cliente", value: fmtInt(c("sent")), kind: "count" },
        { key: "aceitos", label: "Aceitos, aguardando conversão em pedido", value: fmtInt(c("accepted")), kind: "count" },
      ];
      const oldest = q.items.find((i) => i.status === "new_" || i.status === "in_progress");
      if (oldest) m.push({ key: "mais_antigo", label: "Mais antigo aguardando a loja", value: `#${oldest.number}, há ${fmtInt(oldest.ageDays)} dia(s)`, kind: "text" });
      if (maint) for (const g of q.issueGroups.slice(0, 5)) m.push({ key: `sintoma_${g.groupCode}`, label: `Sintomas: ${groupByCode(g.groupCode)?.label ?? g.groupCode}`, value: fmtInt(g.symptoms), kind: "count" });
      return { title: maint ? "Fila de manutenção" : "Orçamentos aguardando ação", period: { label: `situação em ${fmtDate(now)}` }, metrics: m,
        table: table(["Orçamento", "Situação", "Idade", "Validade", ...(maint ? ["Sintomas (grupos)"] : ["Itens sem preço"])], rows, q.openTotal),
        notes: ["Sem dados do cliente: a consulta mostra só número, situação e datas.", ...(maint ? ["Sintomas são os OBSERVADOS pelo cliente — não são diagnóstico."] : []), ...truncNote(rows.length, q.openTotal)],
        href: "/admin/orcamentos" };
    },
  };
}

const lacunasDeCusto: ReadTool<z.ZodObject<{ periodo: z.ZodDefault<typeof periodArg> }, "strict">> = {
  name: "lacunas_de_custo",
  purpose: "Onde faltam dados para avaliar margem: produtos sem custo cadastrado e vendas do período sem custo.",
  argsHelp: "periodo (padrão 30d) — usado para as vendas sem custo",
  permission: { all: ["costs.read"] }, sources: ["v_products_without_cost", "v_sale_lines_profit"], timeoutMs: AI_CHAT.toolTimeoutMs,
  input: periodOnly("30d"),
  async run({ user, now }, a) {
    const p = resolvePeriod(a.periodo, now);
    const r = await getCostCoverage(user, p.current, MAX_ROWS);
    const m: ToolMetric[] = [{ key: "produtos_sem_custo", label: "Produtos sem custo cadastrado", value: fmtInt(r.productsWithoutCostTotal), kind: "count" }];
    const notes = ["Sem custo, custo/lucro/margem ficam indisponíveis — nunca são tratados como zero."];
    if (r.sales) {
      m.push({ key: "linhas_sem_custo", label: "Linhas vendidas sem custo no período", value: `${fmtInt(r.sales.linesWithoutCost)} de ${fmtInt(r.sales.lines)}`, kind: "text" },
        { key: "faturamento_sem_custo", label: "Faturamento sem custo no período", value: fmtMoney(r.sales.revenueWithoutCostCents), kind: "brl" });
      if (r.sales.revenueCents > 0) m.push({ key: "parcela_sem_custo", label: "Parcela do faturamento sem custo", value: fmtPct(r.sales.revenueWithoutCostCents / r.sales.revenueCents), kind: "percent" });
    } else notes.push("Vendas sem custo não exibidas: exige também a permissão de relatórios financeiros.");
    const rows = r.productsWithoutCost.map((x) => [safeData(x.sku, 40), safeData(x.name), x.kind === "bundle" ? "kit" : "simples", x.status === "active" ? "à venda" : x.status]);
    return { title: "Lacunas para avaliar margem", period: r.sales ? { label: p.current.label } : null, metrics: m,
      table: table(["SKU", "Produto", "Tipo", "Situação"], rows, r.productsWithoutCostTotal), notes: [...notes, ...truncNote(rows.length, r.productsWithoutCostTotal)], href: "/admin/custos" };
  },
};

const excecoesFinanceiras: ReadTool<typeof noArgs> = {
  name: "excecoes_financeiras",
  purpose: "Exceções financeiras JÁ registradas que precisam de atenção: pagamentos recebidos fora do fluxo normal, cobranças e estornos com resultado não confirmado.",
  argsHelp: "sem argumentos",
  permission: { all: ["orders.read"] }, sources: ["payment_exceptions", "payments", "payment_refunds"], timeoutMs: AI_CHAT.toolTimeoutMs,
  input: noArgs,
  async run({ user, now }) {
    const [ex, cobr, est] = await Promise.all([openPaymentExceptionSummary(MAX_ROWS), unconfirmedPaymentCount(), hasPermission(user, "refunds.execute") ? unconfirmedRefundCount() : Promise.resolve(null)]);
    const label = (k: string) => PAYMENT_EXCEPTION_LABEL[k as PaymentExceptionKind]?.title ?? k;
    const m: ToolMetric[] = [{ key: "excecoes_abertas", label: "Exceções de pagamento abertas", value: fmtInt(ex.total), kind: "count" }];
    for (const k of ex.byKind) m.push({ key: `excecao_${k.kind}`, label: label(k.kind), value: fmtInt(k.count), kind: "count" });
    m.push({ key: "cobrancas_nao_confirmadas", label: "Cobranças com resultado não confirmado", value: fmtInt(cobr), kind: "count" });
    if (est !== null) m.push({ key: "estornos_nao_confirmados", label: "Estornos com resultado não confirmado", value: fmtInt(est), kind: "count" });
    const rows = ex.items.map((i) => [`#${i.orderNumber}`, label(i.kind), fmtDate(i.openedAt)]);
    return { title: "Exceções financeiras registradas", period: { label: `situação em ${fmtDate(now)}` }, metrics: m,
      table: table(["Pedido", "Exceção", "Aberta em"], rows, ex.total),
      notes: ["A IA só CONSULTA: não resolve, não estorna, não aloca estoque e não verifica no Mercado Pago — isso é feito nas telas próprias.",
        "Pagamento com resultado desconhecido não é recusado, aprovado nem dinheiro disponível.", "Pagamento aprovado com exceção NÃO é pedido normalmente atendível.",
        ...(est === null ? ["Estornos não confirmados não exibidos: exige a permissão de estorno."] : []), ...truncNote(rows.length, ex.total)],
      href: "/admin/pedidos" };
  },
};

// ------------------------------------------------------------------ allowlist (Map: nome → definição)
type AnyTool = ReadTool<z.ZodTypeAny>;
const ALL: AnyTool[] = [vendasPeriodo, produtosMaisVendidos, estoqueBaixo, riscoDeRuptura, rupturaXVendas, pedidosAtencao, quoteTool("products"), quoteTool("maintenance"), lacunasDeCusto, excecoesFinanceiras] as unknown as AnyTool[];
const CATALOG: ReadonlyMap<string, AnyTool> = new Map(ALL.map((t) => [t.name, Object.freeze(t)]));
export const READ_TOOL_NAMES: readonly string[] = Object.freeze(ALL.map((t) => t.name));

export const toolAllowed = (u: SessionUser, t: Pick<AnyTool, "permission">) =>
  t.permission.all.every((p) => hasPermission(u, p)) && (!t.permission.any || t.permission.any.some((p) => hasPermission(u, p)));

/** Ferramentas que ESTE usuário pode usar (as únicas oferecidas ao modelo). */
export function toolsFor(u: SessionUser) { return ALL.filter((t) => toolAllowed(u, t)); }

/** Busca segura por nome: só string simples da allowlist (nunca propriedade herdada). */
export function getReadTool(name: unknown): AnyTool | null {
  if (typeof name !== "string" || !/^[a-z_]{3,40}$/.test(name)) return null;
  return CATALOG.get(name) ?? null;
}

/**
 * AGENTE PROATIVO — Infinity AI, AI-09. O painel avisa sem ninguém perguntar: pedidos atrasados, dinheiro com resultado
 * não confirmado, estoque crítico, margem e vendas caindo, clientes esperando e execuções do assistente que exigem
 * revisão. Decisões do dono aplicadas:
 *  - DETERMINÍSTICO: nenhum alerta chama o provedor de IA (sem custo, sem texto inventado). Cada alerta é uma contagem
 *    ou comparação feita pelo servidor com os MESMOS serviços de leitura do painel (sem regra nova de negócio);
 *  - só no painel (aqui, na tela do Infinity AI e no Centro de Atenção) — sem e-mail, WhatsApp ou notificação externa;
 *  - por permissão do DADO: quem não vê o dado não recebe o alerta (nem a contagem);
 *  - só LEITURA: nada é gravado, nem "observação" (por isso não usa `getAttentionItems`, que registra observações).
 * Cada alerta aponta a tela que resolve (`href`) e uma pergunta pronta para o assistente (`ask`) — a pessoa decide.
 */
import { AI_PROACTIVE } from "@config/ai";
import { db } from "@/lib/db";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";
import { lateToShipOrders, periodTotals } from "@/modules/insights/insights.service";
import { unconfirmedPaymentCount } from "@/modules/payments/payment-creation.service";
import { unconfirmedRefundCount } from "@/modules/payments/refunds.service";
import { openPaymentExceptionCount } from "@/modules/payments/payment-exceptions.service";
import { checkoutSessionAttentionCounts } from "@/modules/payments/checkout-sessions.service";
import { checkoutChargeAttentionCounts } from "@/modules/payments/checkout-charges.service";
import { pendingAfterSalesCount } from "@/modules/after-sales/after-sales.service";
import { supportQueueSummary } from "@/modules/support/support.service";
import { fmtInt, fmtMoney, fmtPct } from "@/modules/ai/agent/periods";

export type AlertSeverity = "importante" | "atencao" | "informacao";
export type ProactiveAlert = {
  code: string; severity: AlertSeverity; title: string; detail: string;
  /** tela que resolve (sempre /admin/...) */
  href: string;
  /** pergunta pronta para o Infinity AI (null quando o assunto não tem ferramenta de leitura) */
  ask: string | null;
};
export const SEVERITY_ORDER: Record<AlertSeverity, number> = { importante: 0, atencao: 1, informacao: 2 };
export const SEVERITY_TEXT: Record<AlertSeverity, string> = { importante: "Importante", atencao: "Atenção", informacao: "Informação" };

const DAY = 86_400_000;
const span = (from: number, to: number) => ({ from: new Date(from), to: new Date(to), label: "", days: Math.max(1, Math.round((to - from) / DAY)) });

/**
 * Alertas que ESTE usuário pode ver agora. Cada verificação é independente: uma falha de leitura derruba só aquele
 * alerta (registrado no log, sem dado), nunca a tela.
 */
export async function proactiveAlerts(user: SessionUser, now = new Date()): Promise<ProactiveAlert[]> {
  const out: ProactiveAlert[] = [];
  const can = (p: Parameters<typeof hasPermission>[1]) => hasPermission(user, p);
  const T = AI_PROACTIVE;
  const tryAlert = async (code: string, fn: () => Promise<ProactiveAlert | null>) => {
    try { const a = await fn(); if (a) out.push(a); } catch (e) { console.error("[ai-proactive]", code, (e as Error)?.name ?? "erro"); }
  };

  if (can("orders.read")) {
    await tryAlert("late_orders", async () => {
      const r = await lateToShipOrders(0, now.getTime());
      return r.total ? { code: "late_orders", severity: "importante", title: `${fmtInt(r.total)} pedido(s) com despacho atrasado`, detail: "O prazo de despacho configurado venceu e ainda não houve postagem.", href: "/admin/operacao?filtro=atrasados", ask: "Quais pedidos precisam de atenção?" } : null;
    });
    await tryAlert("money_unconfirmed", async () => {
      // Checkout Pro (a forma de pagamento da loja): as MESMAS contagens do item CHECKOUT_PRO_PENDING da tela de status —
      // criação não confirmada, conta/ambiente divergente, cobrança retida sem efeito e disputa aberta. "Prazo vencido" fica
      // de fora (é o fim normal de link não pago; a tela de status continua mostrando).
      const [pay, exc, cs, cc] = await Promise.all([unconfirmedPaymentCount(), openPaymentExceptionCount(), checkoutSessionAttentionCounts(), checkoutChargeAttentionCounts()]);
      const ref = can("refunds.execute") ? await unconfirmedRefundCount() : 0;
      const cpSessions = cs.unknown + cs.envMismatch;
      const n = pay + exc + ref + cpSessions + cc.held + cc.disputes;
      return n ? { code: "money_unconfirmed", severity: "importante", title: `${fmtInt(n)} situação(ões) de dinheiro exigem conferência`,
        detail: [pay ? `${fmtInt(pay)} cobrança(s) com resultado não confirmado` : "", exc ? `${fmtInt(exc)} pagamento(s) recebido(s) fora do fluxo normal` : "",
          ref ? `${fmtInt(ref)} estorno(s) não confirmado(s)` : "", cpSessions ? `${fmtInt(cpSessions)} pagamento(s) pelo Mercado Pago (Checkout Pro) sem confirmação ou com conta/ambiente divergente` : "",
          cc.held ? `${fmtInt(cc.held)} cobrança(s) do Checkout Pro retida(s) sem efeito` : "", cc.disputes ? `${fmtInt(cc.disputes)} cobrança(s) em disputa no Mercado Pago (expedição bloqueada)` : ""]
          .filter(Boolean).join("; ") + ". O assistente só consulta: resolva na tela do pedido (e, no Checkout Pro, no painel do Mercado Pago).",
        href: exc || pay || ref || !can("settings.write") ? "/admin/pedidos?pagamento=excecao" : "/admin/status", ask: "Quais exceções financeiras estão abertas?" } : null;
    });
    await tryAlert("after_sales", async () => {
      const n = await pendingAfterSalesCount();
      return n ? { code: "after_sales", severity: "atencao", title: `${fmtInt(n)} solicitação(ões) de pós-venda aguardando a equipe`, detail: "Cancelamentos e devoluções pedidos pelos clientes.", href: "/admin/pos-venda", ask: null } : null;
    });
  }
  if (can("support.read")) {
    await tryAlert("support_waiting", async () => {
      const s = await supportQueueSummary(now);
      return s.waiting ? { code: "support_waiting", severity: s.urgent ? "importante" : "atencao", title: `${fmtInt(s.waiting)} conversa(s) de clientes aguardando resposta`,
        detail: s.urgent ? `${fmtInt(s.urgent)} marcada(s) como urgente(s) pelo motor de prioridade.` : "Clientes esperando a equipe no atendimento.", href: "/admin/atendimento", ask: null } : null;
    });
  }
  if (can("quotes.write")) {
    await tryAlert("quotes_waiting", async () => {
      const n = await db.quote.count({ where: { status: { in: ["new_", "in_progress"] }, createdAt: { lt: new Date(now.getTime() - T.quoteWaitingDays * DAY) } } });
      return n ? { code: "quotes_waiting", severity: "atencao", title: `${fmtInt(n)} orçamento(s) aguardando a loja há mais de ${T.quoteWaitingDays} dias`, detail: "Novos ou em análise, sem resposta ao cliente.", href: "/admin/orcamentos", ask: "Como está a fila de manutenção?" } : null;
    });
  }
  if (can("products.read")) {
    await tryAlert("stockout", async () => {
      // produtos À VENDA sem disponível (em estoque − reservado ≤ 0): o cliente vê "indisponível"
      const [r] = await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND deleted_at IS NULL AND NOT allow_backorder
        AND NOT (kind = 'bundle' AND bundle_stock_mode = 'from_components') AND stock_on_hand_cached - stock_reserved_cached <= 0`;
      const n = Number(r.n);
      return n ? { code: "stockout", severity: "atencao", title: `${fmtInt(n)} produto(s) à venda sem estoque disponível`, detail: "Aparecem como indisponíveis na loja.", href: "/admin/estoque?low=1", ask: "Quais produtos estão perto de acabar?" } : null;
    });
  }
  if (can("finance.read")) {
    const t = now.getTime(); const w = T.compareDays * DAY;
    await tryAlert("sales_drop", async () => {
      const [cur, prev] = await Promise.all([periodTotals(span(t - w, t), "all"), periodTotals(span(t - 2 * w, t - w - 1), "all")]);
      if (prev.orders < T.minOrdersForTrend || prev.revenueCents <= 0) return null;
      const ratio = cur.revenueCents / prev.revenueCents;
      return ratio < 1 - T.salesDropRatio ? { code: "sales_drop", severity: "atencao", title: `Faturamento dos últimos ${T.compareDays} dias ${fmtPct(1 - ratio)} abaixo dos ${T.compareDays} dias anteriores`,
        detail: `${fmtMoney(cur.revenueCents)} × ${fmtMoney(prev.revenueCents)} (definição dos relatórios). Correlação, não causa — veja funil, estoque e preços.`, href: "/admin/financeiro", ask: `Por que a conversão do site mudou nos últimos ${T.compareDays === 7 ? "7" : "30"} dias?` } : null;
    });
    if (can("costs.read")) await tryAlert("margin_drop", async () => {
      const [cur, prev] = await Promise.all([periodTotals(span(t - w, t), "all"), periodTotals(span(t - 2 * w, t - w - 1), "all")]);
      if (cur.marginRatio == null || prev.marginRatio == null || cur.missingCostLines > 0 || prev.missingCostLines > 0 || prev.orders < T.minOrdersForTrend) return null;
      const dpp = (cur.marginRatio - prev.marginRatio) * 100;
      return dpp <= -T.marginDropPp ? { code: "margin_drop", severity: "atencao", title: `Margem de contribuição caiu ${Math.abs(dpp).toFixed(1).replace(".", ",")} p.p. em ${T.compareDays} dias`,
        detail: `${fmtPct(cur.marginRatio)} × ${fmtPct(prev.marginRatio)}. Pode ser preço, custo, tarifa ou mix de produtos.`, href: "/admin/financeiro", ask: `Onde a margem piorou nos últimos ${T.compareDays === 7 ? "7" : "30"} dias?` } : null;
    });
  }
  if (can("ai.query")) {
    await tryAlert("ai_review", async () => {
      // execuções do PRÓPRIO usuário que pedem revisão humana ou falharam nas últimas 24 h
      const [review, failed] = await Promise.all([db.aiProposal.count({ where: { userId: user.id, status: "needs_review" } }),
        db.aiProposal.count({ where: { userId: user.id, status: "failed", closedAt: { gt: new Date(now.getTime() - DAY) } } })]);
      return review || failed ? { code: "ai_review", severity: review ? "importante" : "informacao", title: review ? `${fmtInt(review)} execução(ões) do Infinity AI precisam de revisão` : `${fmtInt(failed)} execução(ões) do Infinity AI falharam nas últimas 24 h`,
        detail: review ? "O resultado não pôde ser confirmado automaticamente: confira na tela do domínio antes de tentar de novo." : "Nada foi alterado por elas; veja o motivo no cartão da proposta.", href: "/admin/ia", ask: null } : null;
    });
  }
  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.code.localeCompare(b.code));
}

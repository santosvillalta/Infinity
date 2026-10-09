/**
 * Infinity AI — rodada de experiência e precisão: conversas com histórico de 7 dias, follow-ups, respostas diretas com
 * números SÓ por referência do servidor, e a leitura financeira "bruto × estornos". Banco `_test`; provedores falsos.
 * Cada caso falharia com o comportamento anterior (uma pergunta só, números livres no texto, fixture que confundia
 * "mês passado" com "mês atual", estorno parcial ignorado, histórico sem expiração).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import { AI_CHAT } from "@config/ai";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setAiProviderForTests } from "@/modules/ai/provider";
import type { AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";
import { FixtureAiProvider } from "@/integrations/ai/fixture/fixture-provider";
import { resetBreakerForTests } from "@/modules/ai/circuit-breaker";
import { askAi, deleteConversation, getConversation, listConversations, purgeAiHistory, type ChatResult } from "@/modules/ai/agent/chat.service";
import { getGrossAndRefunds } from "@/modules/finance/finance.service";
import { checkMonth, resolvePeriod, shortSpan } from "@/modules/ai/agent/periods";
import { validateAnswer, type Segment } from "@/modules/ai/agent/contract";
import type { ToolMetric } from "@/modules/ai/agent/read-tools";

class Recording extends FixtureAiProvider {
  calls: AiInterpretRequest[] = []; gate: Promise<void> | null = null;
  async interpret(req: AiInterpretRequest) { this.calls.push(req); if (req.outputName === "planejar_consulta" && this.gate) await this.gate; return super.interpret(req); }
}
const fx = new Recording();
type Answered = Extract<ChatResult, { status: "answered" }>;
const ask = (u: SessionUser, question: string, conversationId: string | null = null, requestKey = randomUUID(), now?: Date) => askAi(u, { question, requestKey, conversationId }, { now });
const text = (segs: Segment[]) => segs.map((s) => (s.t === "text" ? s.v : `[${s.key}=${s.value}|${s.label}|${s.period ?? ""}|${s.channel ?? ""}]`)).join("");
const refs = (r: ChatResult) => (r as Answered).answer.resposta.filter((s): s is Extract<Segment, { t: "ref" }> => s.t === "ref");

let admin: SessionUser; let siteId = ""; let mlId = ""; let customerId = "";
// "mês passado" em relação ao relógio real (os pedidos de teste são criados no mês passado)
const now0 = new Date();
const lastMonthMid = (() => { const l = new Date(now0.getTime() - 3 * 3_600_000); return new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth() - 1, 15, 15)); })();
const twoMonthsAgo = new Date(Date.UTC(lastMonthMid.getUTCFullYear(), lastMonthMid.getUTCMonth() - 1, 10, 15));

async function paidOrder(total: number, opts: { shipping?: number; status?: "paid" | "delivered" | "cancelled" | "refunded"; placedAt?: Date; refunds?: { amount: number; status: string }[]; paid?: boolean } = {}) {
  const placedAt = opts.placedAt ?? lastMonthMid; const shipping = opts.shipping ?? 0; const paid = opts.paid ?? true;
  const o = await db.order.create({ data: { channelId: siteId, customerId, status: opts.status ?? "delivered", subtotalCents: total - shipping, shippingCents: shipping, totalCents: total,
    customerSnapshot: { name: "Cliente Secreto Financeiro", email: "fin.secreto@exemplo.com" }, shippingAddress: {}, placedAt, paidAt: paid ? placedAt : null } });
  if (!paid) return o;
  const p = await db.payment.create({ data: { orderId: o.id, gateway: "fixture", method: "pix", status: "approved", amountCents: total } });
  for (const r of opts.refunds ?? []) await db.paymentRefund.create({ data: { paymentId: p.id, orderId: o.id, amountCents: r.amount, status: r.status, mode: "gateway", reason: "cancellation", idempotencyKey: randomUUID() } });
  return o;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = true;
  siteId = (await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } })).id;
  mlId = (await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } })).id;
  customerId = (await db.customer.create({ data: { email: "fin.secreto@exemplo.com", name: "Cliente Secreto Financeiro" } })).id;
  // mês passado (site): A estorno TOTAL · B estorno PARCIAL · C estorno DESCONHECIDO · D cancelado SEM pagamento ·
  // E cancelado E estornado em DUAS partes (+1 estorno que falhou) — deve descontar UMA vez · F normal com frete
  await paidOrder(10_000, { status: "refunded", refunds: [{ amount: 10_000, status: "succeeded" }] });
  await paidOrder(20_000, { refunds: [{ amount: 5_000, status: "succeeded" }] });
  await paidOrder(30_000, { refunds: [{ amount: 30_000, status: "unknown" }] });
  await paidOrder(8_000, { status: "cancelled", paid: false });
  await paidOrder(15_000, { status: "cancelled", refunds: [{ amount: 6_000, status: "succeeded" }, { amount: 9_000, status: "succeeded" }] });
  await db.paymentRefund.create({ data: { paymentId: (await db.payment.findFirstOrThrow({ where: { amountCents: 15_000 } })).id, orderId: (await db.order.findFirstOrThrow({ where: { totalCents: 15_000 } })).id, amountCents: 1_000, status: "failed", mode: "gateway", reason: "cancellation", idempotencyKey: randomUUID() } });
  await paidOrder(12_000, { shipping: 2_000 });
  // mês retrasado: um pedido do site; mês passado no ML: um pedido importado (sem dados de estorno)
  await paidOrder(7_000, { placedAt: twoMonthsAgo });
  await db.channelOrder.create({ data: { channelId: mlId, externalOrderId: "ML-R2", orderedAt: lastMonthMid, grossCents: 9_000, importedFrom: "spreadsheet",
    items: { create: [{ externalSku: "X", quantity: 3, baseUnits: 3, unitPriceCents: 3_000 }] } } });
  // manutenção: nenhum aguardando a loja, dois aguardando o CLIENTE
  for (const n of [1, 2]) await db.quote.create({ data: { name: "Cliente Manut", email: `m${n}@exemplo.com`, phone: "11999990000", status: "sent", kind: "maintenance" } });
});
beforeEach(() => { setAiProviderForTests(fx); resetBreakerForTests(); fx.calls = []; fx.gate = null; });
afterEach(async () => { await db.aiChatRequest.deleteMany(); await db.aiConversation.deleteMany(); await db.aiUsageReservation.deleteMany(); });
afterAll(() => { setAiProviderForTests(undefined); (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = false; });

describe("Precisão financeira — bruto × estornos", () => {
  it("bruto inclui pagos depois estornados; estorno parcial e total descontados UMA vez; desconhecido à parte; cancelado sem pagamento fora; ML indisponível (não zero)", async () => {
    const p = resolvePeriod("mes_passado", now0);
    const r = await getGrossAndRefunds(admin, p.current, "all");
    expect(r.site).toMatchObject({ paidOrders: 5, grossCents: 87_000, shippingCents: 2_000, merchandiseCents: 85_000,
      refundedCents: 30_000,                // 10.000 (total) + 5.000 (parcial) + 15.000 (cancelado + 2 partes) — o "failed" não conta
      afterRefundsCents: 57_000, grossWithoutRefundedOrdersCents: 42_000,   // sem A, B e E: C (30.000) + F (12.000)
      fullyRefundedOrders: 2, partiallyRefundedOrders: 1, unconfirmedRefundCents: 30_000, unconfirmedRefundCount: 1, cancelledUnpaidOrders: 1, refundsCappedOrders: 0 });
    expect(r.mercadoLivre).toEqual({ orders: 1, grossCents: 9_000, refundsAvailable: false });
  });

  it("pergunta composta: responde bruto E sem os estornados, cada número com período e canal; ML marcado como indisponível", async () => {
    const r = await ask(admin, "No mês passado quanto faturei bruto e quanto ficou sem contar os pedidos estornados?");
    expect(r.status).toBe("answered");
    const keys = refs(r).map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["bruto_total", "apos_estornos_site", "sem_pedidos_estornados_site"]));
    const byKey = Object.fromEntries(refs(r).map((x) => [x.key, x]));
    expect(byKey.sem_pedidos_estornados_site.value).toMatch(/420,00/);
    expect(byKey.apos_estornos_site.value).toMatch(/570,00/);
    expect(byKey.bruto_total.channel).toBe("todos os canais");
    expect((r as Answered).caveats.join(" ")).toMatch(/Mercado Livre.*desconhecido \(não é zero\)/);
    expect((r as Answered).caveats.join(" ")).toMatch(/estornos com resultado ainda não confirmado/);
    const sent = JSON.stringify(fx.calls.map((c) => c.context));
    expect(sent).not.toMatch(/Cliente Secreto|fin\.secreto/);
  });
});

describe("Períodos e follow-up na mesma conversa", () => {
  it("virada de ano e mês específico: janeiro → 'mês passado' é dezembro do ano anterior; mês futuro é recusado", () => {
    const jan = new Date("2027-01-15T12:00:00-03:00");
    const p = resolvePeriod("mes_passado", jan);
    expect(p.current.from.toISOString()).toBe(new Date("2026-12-01T00:00:00-03:00").toISOString());
    expect(p.previous.from.toISOString()).toBe(new Date("2026-11-01T00:00:00-03:00").toISOString());
    const e = resolvePeriod("mes_especifico", jan, "2026-12");
    expect(e.current.to.toISOString()).toBe(new Date(new Date("2027-01-01T00:00:00-03:00").getTime() - 1).toISOString());
    expect(checkMonth("mes_especifico", "2027-02", jan)).toMatch(/futuro/);
    expect(checkMonth("mes_passado", "2026-12", jan)).toMatch(/só vale/);
  });

  it("'Quanto vendi no mês passado?' → 'E no mês anterior?' → 'Só no Mercado Livre.' → 'E quantos pedidos foram?'", async () => {
    const a1 = await ask(admin, "Quanto vendi no mês passado?");
    expect(a1.status).toBe("answered");
    const conv = (a1 as Answered).conversationId!;
    expect(fx.calls[0].context).toMatchObject({ conversa_anterior: [] });                  // conversa nova: nada herdado
    const cur = resolvePeriod("mes_passado", now0); const prevKey = cur.previous.from.toISOString();
    const a2 = await ask(admin, "E no mês anterior?", conv);
    expect(a2.status).toBe("answered");
    const plan2 = (await db.aiChatRequest.findFirstOrThrow({ where: { id: (a2 as Answered).requestId } })).plan as { tool: string; args: { periodo: string; mes: string } }[];
    expect(plan2[0]).toMatchObject({ tool: "vendas_periodo", args: { periodo: "mes_especifico" } });
    expect(resolvePeriod("mes_especifico", now0, plan2[0].args.mes).current.from.toISOString()).toBe(prevKey);
    expect(refs(a2)[0].period).toBe(shortSpan(cur.previous));                               // o número vem COM o período do mês retrasado
    const a3 = await ask(admin, "Só no Mercado Livre.", conv);
    const plan3 = (await db.aiChatRequest.findFirstOrThrow({ where: { id: (a3 as Answered).requestId } })).plan as { args: { canal: string } }[];
    expect(plan3[0].args).toMatchObject({ canal: "mercado_livre", periodo: "mes_especifico" });
    const a4 = await ask(admin, "E quantos pedidos foram?", conv);
    const r4 = refs(a4);
    expect(r4[0]).toMatchObject({ key: "pedidos", channel: "Mercado Livre" });
    // o contexto do plano é LIMITADO e não carrega números nem respostas
    const planCtx = fx.calls.filter((c) => c.outputName === "planejar_consulta").at(-1)!.context as { conversa_anterior: unknown[] };
    expect(planCtx.conversa_anterior.length).toBeLessThanOrEqual(AI_CHAT.maxHistoryTurns);
    expect(JSON.stringify(planCtx.conversa_anterior)).not.toMatch(/R\$|\d+,\d\d/);
    // nova conversa não carrega filtros ocultos
    const n = await ask(admin, "E quantos pedidos foram?");
    expect(n).toMatchObject({ status: "refused", reason: "out_of_scope" });
  });
});

describe("Contrato da resposta — números só por referência", () => {
  const metric = (key: string, family: ToolMetric["family"], value: string, label: string, period = "01/09/2026 a 30/09/2026"): ToolMetric => ({ key, label, value, kind: "count", family, period, channel: "site" });
  const known = { sources: new Map([
    ["F1", { metrics: [metric("aguardando_loja", "orcamentos", "0", "Aguardando a loja"), metric("faturamento", "faturamento", "R$ 0,00", "Faturamento"), metric("faturamento_anterior", "faturamento", "R$ 70,00", "Faturamento (comparação)", "01/08/2026 a 31/08/2026"), metric("pedidos", "pedidos", "3", "Pedidos")], periodLabel: "01/09/2026 a 30/09/2026", channel: "site" }],
    ["F2", { metrics: [metric("estornos_confirmados_site", "estorno", "R$ 0,00", "Estornos confirmados (site)")], periodLabel: "01/09/2026 a 30/09/2026", channel: "site" }],
  ]) };
  const ans = (resposta: string, extra: object = {}) => ({ situacao: "respondida", resposta, avisos: [], faltou: [], fontes: ["F1"], ...extra });

  it("'9 solicitações' quando a fonte diz zero → descartada (algarismo de 0 a 9 fora de referência)", () => {
    expect(validateAnswer(ans("Há 9 solicitações aguardando a loja: {F1.aguardando_loja}."), known)).toMatchObject({ ok: false, reason: "unreferenced_number" });
    expect(validateAnswer(ans("Há 0 solicitações."), known)).toMatchObject({ ok: false, reason: "unreferenced_number" });
    const ok = validateAnswer(ans("Nenhuma solicitação aguarda a loja: {F1.aguardando_loja}."), known);
    expect(ok.ok && text(ok.value.resposta)).toContain("[aguardando_loja=0|Aguardando a loja|01/09/2026 a 30/09/2026|site]");
  });

  it("valor certo com o indicador errado → descartada; período trocado fica VISÍVEL com o período real", () => {
    expect(validateAnswer(ans("Pedidos: {F1.faturamento}."), known)).toMatchObject({ ok: false, reason: "indicator_mismatch" });
    expect(validateAnswer(ans("O faturamento foi {F1.pedidos}."), known)).toMatchObject({ ok: false, reason: "indicator_mismatch" });
    const swapped = validateAnswer(ans("Neste período o faturamento foi {F1.faturamento_anterior}."), known);
    expect(swapped.ok && text(swapped.value.resposta)).toContain("Faturamento (comparação)|01/08/2026 a 31/08/2026");
  });

  it("fontes diferentes com o mesmo valor: cada referência carrega a SUA fonte e o seu indicador", () => {
    const r = validateAnswer(ans("Faturamento: {F1.faturamento}; estornos: {F2.estornos_confirmados_site}.", { fontes: ["F1", "F2"] }), known);
    expect(r.ok).toBe(true);
    const segs = r.ok ? r.value.resposta.filter((s): s is Extract<Segment, { t: "ref" }> => s.t === "ref") : [];
    expect(segs.map((s) => [s.source, s.label])).toEqual([["F1", "Faturamento"], ["F2", "Estornos confirmados (site)"]]);
    expect(validateAnswer(ans("Faturamento: {F3.faturamento}."), known)).toMatchObject({ ok: false, reason: "unknown_source" });
  });
});

describe("Filas — vazia × sem espera da equipe", () => {
  it("manutenção: zero aguardando a loja NÃO vira 'fila vazia' — a resposta traz os que aguardam o cliente", async () => {
    const r = await ask(admin, "Como está a fila de manutenção?");
    const byKey = Object.fromEntries(refs(r).map((x) => [x.key, x.value]));
    expect(byKey).toMatchObject({ em_aberto: "2", aguardando_loja: "0", aguardando_cliente: "2" });
    expect(JSON.stringify(fx.calls.map((c) => c.context))).not.toMatch(/Cliente Manut|m1@exemplo/);
  });
});

describe("Histórico de 7 dias — persistência, isolamento, expiração e exclusão", () => {
  it("recarregar/reabrir não chama a IA; outro usuário e conversationId trocado → 404 sem consumir; permissão mudada → não exibe", async () => {
    const r = await ask(admin, "Quanto vendi no mês passado?");
    const conv = (r as Answered).conversationId!;
    const calls = fx.calls.length; const reservations = await db.aiUsageReservation.count();
    const list = await listConversations(admin);
    expect(list.map((c) => c.id)).toEqual([conv]);
    const opened = await getConversation(admin, conv);
    expect(opened.messages).toHaveLength(1);
    expect(opened.messages[0].result.status).toBe("answered");
    expect(fx.calls.length).toBe(calls); expect(await db.aiUsageReservation.count()).toBe(reservations);
    // isolamento
    const role = await db.role.findUniqueOrThrow({ where: { code: "admin" } });
    const other = (await loadSessionUser((await db.user.create({ data: { email: `outro-${randomUUID().slice(0, 6)}@t.local`, passwordHash: "x", name: "Outro", roles: { create: [{ roleId: role.id }] } } })).id))!;
    await expect(getConversation(other, conv)).rejects.toThrow(/não encontrad/);
    expect(await listConversations(other)).toEqual([]);
    await expect(ask(other, "E no mês anterior?", conv)).rejects.toThrow(/não encontrad/);
    await expect(deleteConversation(other, { conversationId: conv })).rejects.toThrow(/não encontrad/);
    expect(await db.aiUsageReservation.count()).toBe(reservations);
    // permissão de dado retirada → o histórico financeiro não é exibido a quem perdeu o acesso
    const fin = await db.role.create({ data: { code: `fin-${randomUUID().slice(0, 6)}`, name: "fin", permissions: { create: (await db.permission.findMany({ where: { code: { in: ["ai.query", "finance.read"] } } })).map((p) => ({ permissionId: p.id })) } } });
    const u = await db.user.create({ data: { email: `fin-${randomUUID().slice(0, 6)}@t.local`, passwordHash: "x", name: "Fin", roles: { create: [{ roleId: fin.id }] } } });
    const finUser = (await loadSessionUser(u.id))!;
    const fr = await ask(finUser, "Quanto vendi no mês passado?");
    await db.rolePermission.deleteMany({ where: { roleId: fin.id, permission: { code: "finance.read" } } });
    const after = (await loadSessionUser(u.id))!;
    const view = await getConversation(after, (fr as Answered).conversationId!);
    expect(view.messages[0].result).toMatchObject({ status: "error", reason: "session" });
    expect(JSON.stringify(view.messages[0].result)).not.toMatch(/R\$/);
  });

  it("cada interação expira 7 dias após criada (relógio controlado); abrir não renova; o job APAGA o texto e conversas vazias; ledger intacto", async () => {
    const t0 = new Date("2026-10-01T10:00:00-03:00");
    const r = await ask(admin, "Quanto vendi no mês passado?", null, randomUUID(), t0);
    const conv = (r as Answered).conversationId!;
    const row = await db.aiChatRequest.findFirstOrThrow({ where: { id: (r as Answered).requestId } });
    expect(row.expiresAt.getTime() - t0.getTime()).toBe(7 * 86_400_000);
    const reservations = await db.aiUsageReservation.count();
    const beforeEnd = new Date(t0.getTime() + 7 * 86_400_000 - 60_000); const afterEnd = new Date(t0.getTime() + 7 * 86_400_000 + 60_000);
    expect((await getConversation(admin, conv, beforeEnd)).messages).toHaveLength(1);
    expect((await db.aiChatRequest.findFirstOrThrow({ where: { id: row.id } })).expiresAt).toEqual(row.expiresAt);   // abrir não renova
    expect(await listConversations(admin, afterEnd)).toEqual([]);                                                     // vencido nunca é exibido
    await expect(getConversation(admin, conv, afterEnd)).rejects.toThrow(/não encontrad/);
    expect(await purgeAiHistory(afterEnd)).toEqual({ requests: 1, conversations: 1, proposalsExpired: 0, proposalsPurged: 0 });                              // APAGADO de fato
    expect(await db.aiChatRequest.count({ where: { id: row.id } })).toBe(0);
    expect(await db.aiConversation.count({ where: { id: conv } })).toBe(0);
    expect(await db.aiUsageReservation.count()).toBe(reservations);
  });

  it("excluir a conversa enquanto a resposta está a caminho: nada é recriado; consumo continua contado", async () => {
    const first = await ask(admin, "Quanto vendi no mês passado?");
    const conv = (first as Answered).conversationId!;
    let release!: () => void; fx.gate = new Promise<void>((ok) => { release = ok; });
    const pending = ask(admin, "E no mês anterior?", conv);
    await new Promise((ok) => setTimeout(ok, 200));
    expect(await deleteConversation(admin, { conversationId: conv })).toEqual({ deleted: true });
    release();
    const late = await pending;
    expect(late).toMatchObject({ status: "error", reason: "cancelled" });
    expect(await db.aiConversation.count({ where: { id: conv } })).toBe(0);
    expect(await db.aiChatRequest.count({ where: { conversationId: conv } })).toBe(0);
    expect(await db.aiUsageReservation.count()).toBeGreaterThanOrEqual(3);          // 2 da 1ª pergunta + o plano da 2ª
  });

  it("pergunta recusada por dado pessoal não é guardada nem cria conversa", async () => {
    const r = await ask(admin, "Pedidos do cliente 390.533.447-05 no mês passado?");
    expect(r).toMatchObject({ status: "refused", reason: "privacy" });
    expect(await db.aiConversation.count()).toBe(0);
    expect(await db.aiChatRequest.count()).toBe(0);
  });
});

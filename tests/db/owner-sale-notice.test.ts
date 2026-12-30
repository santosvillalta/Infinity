/**
 * Aviso de venda / de novo pedido de orçamento para o DONO — banco `_test`, serviços reais, e-mail em memória.
 * Ver docs/03-funcionalidades/AVISO_DE_VENDA.md.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { expireReservations, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import * as Pay from "@/modules/payments/payments.service";
import { allocateStockForException } from "@/modules/payments/payment-exceptions.service";
import * as Q from "@/modules/quotes/quotes.service";
import { requestPublicMaintenance } from "@/modules/quotes/maintenance.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { retryDeliveries } from "@/modules/notifications/deliveries.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { notifyOwnerSale, OWNER_SETTINGS } from "@/modules/notifications/owner-notices";
import { shipDeadline } from "@/modules/insights/insights.service";
import { getOwnerNoticeSettings, updateOwnerNoticeSettings } from "@/modules/store-settings/store-settings.service";
import { getAlertSettings, updateAlertSettings } from "@/modules/security-alerts/alerts-settings.service";
import { alertsDestination } from "@/modules/security-alerts/alerts.service";
import { runReadiness } from "@/modules/ops/readiness";

const OWNER = "dono.loja@exemplo.com";
const ALERTS_KEY = "notifications.alerts_email";
const sent: EmailMessage[] = [];
let failMail = false;
let n = 0;
const sales = () => sent.filter((m) => m.to === OWNER && /^Nova venda nº/.test(m.subject));
const quoteNotices = () => sent.filter((m) => m.to === OWNER && /^Novo pedido de (orçamento|manutenção) nº/.test(m.subject));
const setOwner = (email: string, quotes = true) => Promise.all([
  db.setting.upsert({ where: { key: OWNER_SETTINGS.email }, create: { key: OWNER_SETTINGS.email, value: email, type: "string", group: "notifications", label: "x" }, update: { value: email } }),
  db.setting.upsert({ where: { key: OWNER_SETTINGS.quoteRequests }, create: { key: OWNER_SETTINGS.quoteRequests, value: quotes, type: "boolean", group: "notifications", label: "x" }, update: { value: quotes } }),
]);
const buyer = async () => { const email = `comprador${++n}@exemplo.com`; return { id: await customer(email), email }; };
const contact = () => ({ name: "Carla Dias", email: `carla${++n}@exemplo.com`, phone: "11988887777" });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { if (failMail) throw new Error("provedor fora"); sent.push(m); return { id: null }; } });
}, 120_000);
beforeEach(async () => { failMail = false; await setOwner(OWNER); Q.resetPublicQuoteRequestLimitsForTests(null); });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("aviso de venda — no ponto em que o pedido vira pago", () => {
  it("pedido PAGO → UM aviso ao dono com o prazo da regra do painel, itens, total, frete e só cidade/UF (sem dados pessoais do cliente)", async () => {
    const b = await buyer();
    const before = sales().length;
    const o = await orderFor(b.id, b.email, "paid");
    const [m, ...rest] = sales().slice(before);
    expect(rest).toHaveLength(0);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { paidAt: true, items: { select: { product: { select: { leadTimeDays: true } } } } } });
    const fallback = ((await db.setting.findUnique({ where: { key: "shipping.default_lead_time_days" } }))?.value as number) ?? 0;
    const deadline = await shipDeadline(order.paidAt, order.items.map((i) => i.product.leadTimeDays), fallback);
    const ddmm = deadline!.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
    expect(m.subject).toBe(`Nova venda nº ${o.orderNumber} — prepare o pacote e despache até ${ddmm}`);
    expect(m.text).toContain(`/admin/pedidos/${o.orderId}`);
    expect(m.text).toContain("São Paulo/SP");
    expect(m.text).toContain("Envio (teste)");
    for (const secret of ["Cliente Teste", b.email, "11999990000", "Rua Teste", "04567"]) expect(`${m.text}${m.html}`, secret).not.toContain(secret);
  });

  it("layout único do #68 e SEM os contatos de Empresa (R-121): com WhatsApp e e-mail configurados em Empresa, o aviso ao dono não os leva; leva os textos explicativos e a foto do próprio site", async () => {
    for (const [key, value] of [["store.whatsapp_number", "11912345678"], ["store.email", "contato@r121venda.exemplo.com"]] as const)
      await db.setting.upsert({ where: { key }, update: { value: value as never }, create: { key, value: value as never, type: "string", group: "store", label: key } });
    try {
      const b = await buyer();
      const before = sales().length;
      await orderFor(b.id, b.email, "paid");
      const m = sales().slice(before)[0]!;
      expect(m, "aviso de venda").toBeTruthy();
      expect(m.html).toContain("#ff3355");                                              // layout único (barra de cores da marca)
      expect(m.html + m.text).not.toMatch(/wa\.me|mailto:|WhatsApp:|E-mail:|contato@r121venda|91234-5678|11912345678/);
      for (const t of ["O que fazer agora:", "Por que o cliente não aparece aqui?", "Ver pedido no painel"]) expect(m.text, t).toContain(t);
    } finally { await db.setting.deleteMany({ where: { key: { in: ["store.whatsapp_number", "store.email"] } } }); }
  });

  it("reprocessar o mesmo pagamento (webhook/job/reparo) e chamar o aviso de novo → nenhum segundo e-mail", async () => {
    const b = await buyer();
    const o = await orderFor(b.id, b.email, "paid");
    const count = sales().length;
    const p = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" });
    await notifyOwnerSale(o.orderId); await notifyOwnerSale(o.orderId);
    expect(sales().length).toBe(count);
    expect(await db.notificationDelivery.count({ where: { entityType: "order", entityId: o.orderId, eventKey: { startsWith: "owner." } } })).toBe(1);        // R-241 B-2: o aviso ao CLIENTE (order.payment_approved) também mora na fila; aqui contam os do dono
  });

  it("sem e-mail configurado → nada sai e nada fica na fila", async () => {
    await setOwner("");
    const b = await buyer();
    const o = await orderFor(b.id, b.email, "paid");
    expect(await db.notificationDelivery.count({ where: { entityType: "order", entityId: o.orderId, eventKey: { startsWith: "owner." } } })).toBe(0);
    expect(sales().filter((m) => m.text.includes(o.orderId))).toHaveLength(0);
  });

  it("aguardando pagamento e pagamento PENDENTE → nada", async () => {
    const b = await buyer();
    const o = await orderFor(b.id, b.email, "awaiting_payment");
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
    await Pay.applyPaymentStatus(p.id, "pending", { source: "manual" });
    expect(await db.notificationDelivery.count({ where: { entityType: "order", entityId: o.orderId } })).toBe(0);
  });

  it("pago SEM estoque → nada (a exceção aparece no painel); ao alocar o estoque, o aviso sai uma vez", async () => {
    const b = await buyer();
    const o = await orderFor(b.id, b.email, "awaiting_payment");
    await expireReservations(new Date(Date.now() + 31 * 60_000));                                    // a reserva venceu
    const { available } = await getStock(ctx.productId);
    await recordMovement(admin, { productId: ctx.productId, type: "out", quantity: available, note: "teste aviso de venda: sem estoque" });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
    await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    const ex = await db.paymentException.findFirstOrThrow({ where: { orderId: o.orderId, kind: "paid_without_stock" } });
    expect(await db.notificationDelivery.count({ where: { entityType: "order", entityId: o.orderId } })).toBe(0);
    await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: available, note: "teste aviso de venda: reposição" });
    expect(await allocateStockForException(admin, ex.id)).toMatchObject({ resolved: true });
    expect(await db.notificationDelivery.count({ where: { entityType: "order", entityId: o.orderId, eventKey: { startsWith: "owner." } } })).toBe(1);
    expect(sales().filter((m) => m.text.includes(o.orderId))).toHaveLength(1);
  });

  it("provedor de e-mail FORA: o pagamento e o pedido ficam iguais; o aviso fica 'failed' e o job manda depois, uma vez", async () => {
    failMail = true;
    const b = await buyer();
    const o = await orderFor(b.id, b.email, "paid");
    failMail = false;
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect((await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).status).toBe("approved");
    const d = await db.notificationDelivery.findFirstOrThrow({ where: { entityType: "order", entityId: o.orderId } });
    expect(d).toMatchObject({ status: "failed", lastError: "send_failed" });
    await retryDeliveries(new Date(Date.now() + 10 * 60_000));
    await retryDeliveries(new Date(Date.now() + 20 * 60_000));
    expect(sales().filter((m) => m.text.includes(o.orderId))).toHaveLength(1);
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { id: d.id } })).status).toBe("sent");
  });
});

describe("aviso de novo pedido de orçamento / manutenção", () => {
  it("pedido PÚBLICO de orçamento → um aviso, com os itens e SEM contato nem texto livre do cliente; reenvio do mesmo pedido não repete", async () => {
    const c = contact(); const before = quoteNotices().length;
    const payload = { ...c, items: [{ offerId: ctx.off100, quantity: 3 }, { description: "SEGREDO-TEXTO-LIVRE painel antigo", quantity: 2 }], message: "SEGREDO-MENSAGEM", idempotencyKey: crypto.randomUUID() };
    const r = await Q.requestPublicQuote(payload, { ip: null });
    await Q.requestPublicQuote(payload, { ip: null });
    const [m, ...rest] = quoteNotices().slice(before);
    expect(rest).toHaveLength(0);
    expect(m.subject).toBe(`Novo pedido de orçamento nº ${r.quoteNumber}`);
    expect(m.text).toContain("item descrito pelo cliente");
    expect(m.text).toContain(`/admin/orcamentos/${r.quoteId}`);
    for (const secret of [c.name, c.email, c.phone, "SEGREDO-TEXTO-LIVRE", "SEGREDO-MENSAGEM"]) expect(`${m.text}${m.html}`, secret).not.toContain(secret);
  });

  it("pedido PÚBLICO de manutenção → um aviso de manutenção, com os grupos de defeito", async () => {
    const before = quoteNotices().length;
    const r = await requestPublicMaintenance({ issues: ["image_flickering", "panel_part_dark"], details: "SEGREDO-DETALHE", contact: contact() }, [], { ip: null });
    const [m] = quoteNotices().slice(before);
    expect(m.subject).toBe(`Novo pedido de manutenção nº ${r.quoteNumber}`);
    expect(m.text).not.toContain("SEGREDO-DETALHE");
  });

  it("opção desligada → nada; orçamento criado pela equipe (manual) → nada", async () => {
    await setOwner(OWNER, false);
    const before = quoteNotices().length;
    await Q.requestPublicQuote({ ...contact(), items: [{ offerId: ctx.off100, quantity: 1 }] }, { ip: null });
    await setOwner(OWNER, true);
    await Q.requestQuote({ ...contact(), items: [{ offerId: ctx.off100, quantity: 1 }] }, "manual");
    expect(quoteNotices().length).toBe(before);
  });
});

describe("painel Empresa e prontidão", () => {
  it("a seção da tela Empresa salva o e-mail e a opção (cria a configuração se faltar); e-mail inválido é recusado", async () => {
    await db.setting.deleteMany({ where: { key: { in: [OWNER_SETTINGS.email, OWNER_SETTINGS.quoteRequests] } } });
    expect(await getOwnerNoticeSettings(admin)).toEqual({ email: "", quoteRequests: true });          // sem configuração: vazio e opção ligada (padrão)
    await updateOwnerNoticeSettings(admin, { email: "vendas@exemplo.com", quoteRequests: false });
    expect(await getOwnerNoticeSettings(admin)).toEqual({ email: "vendas@exemplo.com", quoteRequests: false });
    await expect(updateOwnerNoticeSettings(admin, { email: "nao-e-email", quoteRequests: true })).rejects.toThrow();
    // M-1 do Revisor (#64): o e-mail de avisos de venda é o destino de RESERVA dos alertas de segurança (#70) — só se esvazia quando o campo de alertas
    // tem um e-mail válido (aqui, o de alertas do próprio teste); sem isso, esvaziar desligaria os alertas em silêncio
    await db.setting.upsert({ where: { key: ALERTS_KEY }, update: { value: "alertas@exemplo.com" as never }, create: { key: ALERTS_KEY, value: "alertas@exemplo.com" as never, type: "string", group: "notifications", label: "E-mail para alertas de segurança" } });
    await updateOwnerNoticeSettings(admin, { email: "", quoteRequests: true });                      // apagar = parar de enviar (os alertas seguem pelo campo próprio)
    expect(await getOwnerNoticeSettings(admin)).toEqual({ email: "", quoteRequests: true });
    await db.setting.deleteMany({ where: { key: ALERTS_KEY } });
  });

  it("M-1 do Revisor: NÃO esvazia o e-mail de avisos de venda quando o campo de alertas está vazio, marcador ou inválido (é o destino de reserva dos alertas); trocar por outro e-mail válido pode; nada é gravado na recusa", async () => {
    const auditar = () => db.auditLog.count({ where: { action: "setting.updated", entityId: OWNER_SETTINGS.email } });
    for (const alertas of [null, "", "   ", "[CONFIGURAR_ALERTS_EMAIL]", "isso-nao-e-email"] as const) {
      if (alertas === null) await db.setting.deleteMany({ where: { key: ALERTS_KEY } });
      else await db.setting.upsert({ where: { key: ALERTS_KEY }, update: { value: alertas as never }, create: { key: ALERTS_KEY, value: alertas as never, type: "string", group: "notifications", label: "E-mail para alertas de segurança" } });
      await setOwner(OWNER);
      const antes = await auditar();
      await expect(updateOwnerNoticeSettings(admin, { email: "", quoteRequests: true }), String(alertas)).rejects.toThrow(/alertas de seguran/i);
      expect((await getOwnerNoticeSettings(admin)).email, String(alertas)).toBe(OWNER);                // nada mudou
      expect(await auditar(), String(alertas)).toBe(antes);                                           // e nada foi auditado
    }
    // trocar por OUTRO e-mail válido é permitido (o destino de reserva continua existindo)
    await updateOwnerNoticeSettings(admin, { email: "outro.dono@exemplo.com", quoteRequests: true });
    expect((await getOwnerNoticeSettings(admin)).email).toBe("outro.dono@exemplo.com");
    // e a prontidão de produção segue com destino: o campo de avisos preenchido sustenta os alertas
    await setOwner(OWNER);
    await db.setting.deleteMany({ where: { key: ALERTS_KEY } });
  });

  it("sequência das duas travas (M-1 do #64 × A-2 do #70), nas DUAS ordens: o estado 'nenhum destino válido' não é alcançável pela tela; a recusa não grava nem audita (baixa da conferência do #64)", async () => {
    const auditar = () => db.auditLog.count({ where: { action: "setting.updated", entityId: { in: [OWNER_SETTINGS.email, ALERTS_KEY] } } });
    const campos = async () => ({ avisos: (await getOwnerNoticeSettings(admin)).email, alertas: (await getAlertSettings(admin)).email });
    const preencher = async () => { await setOwner(OWNER); await updateAlertSettings(admin, { email: "alertas@exemplo.com" }); };
    // ordem 1: esvazia os AVISOS (o M-1 vê alertas válidos: passa) e, em seguida, tenta esvaziar os ALERTAS (a A-2 vê o único destino: recusa)
    await preencher();
    await updateOwnerNoticeSettings(admin, { email: "", quoteRequests: true });
    expect(await campos()).toEqual({ avisos: "", alertas: "alertas@exemplo.com" });
    let antes = await auditar();
    await expect(updateAlertSettings(admin, { email: "" })).rejects.toThrow(/único e-mail/i);
    expect(await campos()).toEqual({ avisos: "", alertas: "alertas@exemplo.com" });
    expect(await auditar()).toBe(antes);
    expect(await alertsDestination()).toBe("alertas@exemplo.com");
    // ordem 2: esvazia os ALERTAS (a A-2 vê o e-mail de avisos válido: passa) e, em seguida, tenta esvaziar os AVISOS (o M-1 vê o campo de alertas vazio: recusa)
    await preencher();
    await updateAlertSettings(admin, { email: "" });
    expect(await campos()).toEqual({ avisos: OWNER, alertas: "" });
    antes = await auditar();
    await expect(updateOwnerNoticeSettings(admin, { email: "", quoteRequests: true })).rejects.toThrow(/alertas de seguran/i);
    expect(await campos()).toEqual({ avisos: OWNER, alertas: "" });
    expect(await auditar()).toBe(antes);
    expect(await alertsDestination()).toBe(OWNER);
    // com os dois preenchidos nada impede esvaziar UM deles; só nunca os dois pela tela
    await preencher();
    await db.setting.deleteMany({ where: { key: ALERTS_KEY } });
  });

  it("prontidão: sem e-mail → aviso (WARNING); com e-mail → pronto", async () => {
    await setOwner("");
    expect((await runReadiness({ DATABASE_URL: "postgresql://x" } as never)).checks.find((c) => c.id === "OWNER_SALE_NOTICE")).toMatchObject({ status: "WARNING" });
    await setOwner(OWNER);
    expect((await runReadiness({ DATABASE_URL: "postgresql://x" } as never)).checks.find((c) => c.id === "OWNER_SALE_NOTICE")).toMatchObject({ status: "READY" });
  });
});

/**
 * Lembrete de pagamento (decisão do dono, 12/10/2026) — partes PURAS: a decisão (cada situação da §2 de
 * docs/04-pagamentos/LEMBRETE_PAGAMENTO.md), a janela, o horário de Brasília, o texto (sem valores) e a chave.
 */
import { describe, expect, it } from "vitest";
import { parseEnv } from "@config/env";
import { checkoutConfig } from "@config/checkout";
import { reminderDecision, reminderTimeLabel, type ReminderFacts } from "../payment-reminder";
import { paymentReminderEmail } from "@/modules/notifications/notifications.service";
import { buildBrand } from "@/modules/notifications/email-layout";

const NOW = new Date("2026-10-12T17:20:00Z");                                 // 14:20 em Brasília
const min = (m: number) => new Date(NOW.getTime() + m * 60_000);
const ok: ReminderFacts = { enabled: true, orderStatus: "awaiting_payment", placedAt: min(-21), reservationEndsAt: min(9), chargeInProgress: null,
  session: null, paymentOffered: true, alreadyClaimed: false, hasEmail: true, customerDeleted: false };
const decide = (f: Partial<ReminderFacts>) => reminderDecision({ ...ok, ...f }, NOW);

describe("configuração", () => {
  it("janela de 10 a 5 minutos antes do fim da reserva, com a reserva bem maior que a janela", () => {
    expect(checkoutConfig.paymentReminder).toMatchObject({ leadMinutes: 10, minMinutesLeft: 5, minOrderAgeMinutes: 10 });
    expect(checkoutConfig.reservationTtlMinutes).toBeGreaterThanOrEqual(checkoutConfig.paymentReminder.leadMinutes + checkoutConfig.paymentReminder.minOrderAgeMinutes);
  });
  it("chave PAYMENT_REMINDER_EMAIL: ligada por padrão e com valor desconhecido; off/false/0 (qualquer caixa) desligam", () => {
    const e = (v?: string) => parseEnv({ NODE_ENV: "development", ...(v === undefined ? {} : { PAYMENT_REMINDER_EMAIL: v }) } as unknown as NodeJS.ProcessEnv).PAYMENT_REMINDER_EMAIL;
    expect(e()).toBe("on");
    for (const v of ["on", "", "sim", "true"]) expect(e(v), v).toBe("on");
    for (const v of ["off", "OFF", " Off ", "false", "0"]) expect(e(v), v).toBe("off");
  });
});

describe("decisão (§2) — qualquer dúvida = não envia", () => {
  it("pedido aguardando, reserva vencendo em 9 min, sem cobrança, sem sessão, com meio de pagamento → envia", () => {
    expect(decide({})).toEqual({ send: true });
  });
  it("limites da janela: 10 min e 5 min enviam; 10 min e 1 s, 4 min e 59 s, vencida e sem reserva ativa não", () => {
    expect(decide({ reservationEndsAt: min(10) })).toEqual({ send: true });
    expect(decide({ reservationEndsAt: min(5) })).toEqual({ send: true });
    expect(decide({ reservationEndsAt: new Date(min(10).getTime() + 1000) })).toEqual({ send: false, reason: "outside_window" });
    expect(decide({ reservationEndsAt: new Date(min(5).getTime() - 1000) })).toEqual({ send: false, reason: "outside_window" });
    expect(decide({ reservationEndsAt: min(-1) })).toEqual({ send: false, reason: "outside_window" });
    expect(decide({ reservationEndsAt: null })).toEqual({ send: false, reason: "no_active_reservation" });
  });
  it("pedido pago, cancelado, estornado, em preparo… → não envia", () => {
    for (const s of ["paid", "preparing", "shipped", "delivered", "cancelled", "refunded"]) expect(decide({ orderStatus: s }), s).toEqual({ send: false, reason: "not_awaiting_payment" });
  });
  it("pedido com menos de 10 min (reserva encurtada na configuração) → não envia", () => {
    expect(decide({ placedAt: min(-9) })).toEqual({ send: false, reason: "order_too_recent" });
  });
  it("cobrança em andamento (viva ou RETIDA — R-89) → não envia", () => {
    expect(decide({ chargeInProgress: "live" })).toEqual({ send: false, reason: "charge_in_progress" });
    expect(decide({ chargeInProgress: "held" })).toEqual({ send: false, reason: "charge_in_progress" });
  });
  it("Checkout Pro: resultado desconhecido, criando, ambiente divergente, prazo vencido ou aberta SEM link → não envia; aberta com link ou encerrada com prova → envia", () => {
    for (const state of ["creating", "unknown", "env_mismatch", "term_elapsed"] as const) expect(decide({ session: { state, deliverable: false } }), state).toEqual({ send: false, reason: "checkout_pro_no_link" });
    expect(decide({ session: { state: "open", deliverable: false } })).toEqual({ send: false, reason: "checkout_pro_no_link" });
    expect(decide({ session: { state: "open", deliverable: true } })).toEqual({ send: true });
    expect(decide({ session: { state: "open", deliverable: true }, paymentOffered: false })).toEqual({ send: true });     // o link aberto ainda paga
    expect(decide({ session: { state: "closed_proven", deliverable: false } })).toEqual({ send: true });
  });
  it("sem meio de pagamento ligado (e sem sessão aberta com link) → não envia", () => {
    expect(decide({ paymentOffered: false })).toEqual({ send: false, reason: "no_payment_method" });
    expect(decide({ paymentOffered: false, session: { state: "closed_proven", deliverable: false } })).toEqual({ send: false, reason: "no_payment_method" });
  });
  it("já houve lembrete, sem e-mail, conta excluída, chave desligada → não envia", () => {
    expect(decide({ alreadyClaimed: true })).toEqual({ send: false, reason: "already_sent" });
    expect(decide({ hasEmail: false })).toEqual({ send: false, reason: "no_email" });
    expect(decide({ customerDeleted: true })).toEqual({ send: false, reason: "no_email" });
    expect(decide({ enabled: false })).toEqual({ send: false, reason: "disabled" });
  });
});

describe("horário de Brasília", () => {
  it("UTC → −03:00, com dois dígitos, e na virada do dia", () => {
    expect(reminderTimeLabel(new Date("2026-10-12T17:35:00Z"))).toBe("14:35");
    expect(reminderTimeLabel(new Date("2026-10-13T02:05:00Z"))).toBe("23:05");
    expect(reminderTimeLabel(new Date("2026-10-13T03:04:00Z"))).toBe("00:04");
    expect(reminderTimeLabel(new Date("2026-01-15T12:00:00Z"))).toBe("09:00");                 // sem horário de verão
  });
});

describe("texto do e-mail", () => {
  const base = { number: "1234", name: "Maria Souza", endsAt: new Date("2026-10-12T17:35:00Z"), site: "https://loja.exemplo.com" };
  it("com conta: link da página do pedido na conta; horário; 'se você já pagou, não pague de novo'; sem valores", () => {
    const m = paymentReminderEmail({ ...base, inAccount: true });
    expect(m.subject).toBe("Pedido 1234: falta só o pagamento");
    expect(m.text).toContain("Olá, Maria!");
    expect(m.text).toContain("Seus itens estão separados até 14:35 (horário de Brasília). Falta só concluir o pagamento.");
    expect(m.text).toContain("https://loja.exemplo.com/minha-conta/pedidos/1234");
    expect(m.text).not.toContain("/meus-pedidos");
    expect(m.text).toContain("Se você já pagou, não pague de novo");
    expect(m.text).toContain("Este é o único lembrete deste pedido.");
    for (const s of [m.text, m.html, m.subject]) expect(s).not.toMatch(/R\$|total|valor/i);
    expect(m.html).toContain('href="https://loja.exemplo.com/minha-conta/pedidos/1234"');
  });
  it("sem conta: 'Meus pedidos' com o número preenchido e o código por e-mail; sem nome → 'Olá!'", () => {
    const m = paymentReminderEmail({ ...base, name: null, inAccount: false });
    expect(m.text).toContain("Olá!");
    expect(m.text).toContain("https://loja.exemplo.com/meus-pedidos?numero=1234");
    expect(m.text).toContain("código");
    expect(m.text).not.toContain("/minha-conta");
  });
  it("layout único da marca (identidade dos e-mails): botão para o pedido, frases e ordem de antes no texto, contatos de Empresa no rodapé, só links do site", () => {
    const brand = buildBrand({ name: "Infinity Technology", whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000", email: "contato@loja.exemplo.com" }, base.site);
    const conta = paymentReminderEmail({ ...base, inAccount: true, brand });
    for (const c of ["#ff4a5a", "#19c37d", "#3b7bff", "prefers-color-scheme: dark", "max-width:600px"]) expect(conta.html, c).toContain(c);
    expect(conta.html).toMatch(/<a href="https:\/\/loja\.exemplo\.com\/minha-conta\/pedidos\/1234"[^>]*>Pagar pedido<\/a>/);
    expect(conta.text).toContain(["Para pagar, abra o pedido na sua conta:", "https://loja.exemplo.com/minha-conta/pedidos/1234"].join("\n"));
    expect(conta.text.indexOf("Olá, Maria!")).toBeLessThan(conta.text.indexOf("Seus itens estão separados"));
    expect(conta.text.indexOf("https://loja.exemplo.com/minha-conta/pedidos/1234")).toBeLessThan(conta.text.indexOf("Se você já pagou"));
    expect(conta.text.indexOf("Se você já pagou")).toBeLessThan(conta.text.indexOf("Este é o único lembrete deste pedido."));
    expect(conta.text).toContain("WhatsApp: https://wa.me/5511999990000");
    expect(conta.text).toContain("E-mail: contato@loja.exemplo.com");
    const visitante = paymentReminderEmail({ ...base, name: null, inAccount: false, brand });
    expect(visitante.html).toMatch(/<a href="https:\/\/loja\.exemplo\.com\/meus-pedidos\?numero=1234"[^>]*>Pagar pedido<\/a>/);
    expect(visitante.text).toContain(["Para pagar, abra o link abaixo e informe o e-mail da compra; enviaremos um código para ele.", "https://loja.exemplo.com/meus-pedidos?numero=1234"].join("\n"));
    for (const m of [conta, visitante]) {
      for (const l of [...m.html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((x) => x[1]!)) expect(l === base.site || l.startsWith(`${base.site}/`) || l.startsWith("https://wa.me/") || l.startsWith("mailto:"), l).toBe(true);
      expect(m.html + m.text).not.toMatch(/R\$|undefined|\bNaN\b/);
      expect(m.text).not.toMatch(/<\/?(p|div|table|td|a|span|br)\b|&amp;|&lt;/i);
    }
  });
  it("nome com HTML não vira marcação no corpo HTML", () => {
    const m = paymentReminderEmail({ ...base, name: "<b>Ana</b> Lima", inAccount: true });
    expect(m.html).not.toContain("<b>Ana</b>");
    expect(m.html).toContain("&lt;b&gt;Ana&lt;/b&gt;");
  });
});

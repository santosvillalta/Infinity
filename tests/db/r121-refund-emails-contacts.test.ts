/**
 * R-121 (revisão do PR #68; decisão do dono, 16/10/2026) — os três e-mails do ESTORNO ("Pedido N estornado", "reembolso iniciado"
 * e "reembolso concluído") e o aviso "Pedido N cancelado" (que promete o estorno; N-8 da revisão) saem SEM o WhatsApp e o e-mail de Empresa no rodapé, enquanto não houver alerta + reautenticação ao
 * mudar esses contatos (alertas de segurança, R-23): quem trocasse o número em Empresa faria o cliente falar com outra pessoa
 * justamente no e-mail do dinheiro. Banco `_test`, serviços reais, gateway de TESTE, remetente em memória.
 * Controle: o aviso de pagamento aprovado do MESMO pedido continua levando os contatos.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { cancelOrder, refundOrder } from "@/modules/orders/orders.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import type { PaymentGateway, ProviderRefund, RefundResult } from "@/modules/payments/ports/payment-gateway";

/** Gateway de teste: o estorno é executado e aprovado na hora (resposta completa, com o id do estorno). */
class InstantRefunds implements PaymentGateway {
  id = "teste"; seq = 920_000; done = new Map<string, ProviderRefund[]>();
  isConfigured() { return true; }
  async createPayment(): Promise<never> { throw new Error("não usado"); }
  async getPayment(externalId: string) { return { externalId, status: "approved" as const }; }
  async findPaymentsByReference() { return []; }
  async cancel() { /* nada */ }
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null }; }
  async refund(externalId: string, amountCents?: number): Promise<RefundResult> {
    const r: ProviderRefund = { providerRefundId: String(++this.seq), amountCents: amountCents!, status: "approved", createdAt: new Date() };
    this.done.set(externalId, [...(this.done.get(externalId) ?? []), r]);
    return { externalId, refundedCents: r.amountCents, status: "partially_refunded", providerRefundId: r.providerRefundId, providerStatus: "approved" };
  }
  async listRefunds(externalId: string) { return (this.done.get(externalId) ?? []).map((x) => ({ ...x })); }
}

const EMAIL = "lia.r121@exemplo.com";
/** R-241 B-2: a fila de avisos NÃO finge envio com o remetente de console (fica `not_configured`); o teste usa um provedor de teste que só registra, como r230b. */
class RecordingMailer extends ConsoleEmailSender { id = "teste"; }
const mailer = new RecordingMailer();
const CONTACTS = /wa\.me|mailto:|WhatsApp:|E-mail:|atendimento@r121\.exemplo|91234-5678/;
/** M-3 (revisão do #68, 17/10): a página de Atendimento mostra o WhatsApp/e-mail de Empresa — os e-mails do R-121 não levam até ela. */
const SEM_PAGINA_DE_CONTATO = /institucional\/contato|página de Atendimento/;
/** M-1: no Checkout Pro o estorno feito no painel do Mercado Pago não manda e-mail — nenhum texto promete "outros e-mails". */
const SEM_PROMESSA_DE_OUTRO_EMAIL = /outros e-mails|outro aviso|novos e-mails/i;
let cid = "";
const mine = () => mailer.sent.filter((m) => m.to === EMAIL);

beforeAll(async () => {
  await truncateAll(); await setupStore(); setGatewayForTests(new InstantRefunds()); setEmailSenderForTests(mailer);
  cid = await customer(EMAIL);
  await updateSetting(admin, "store.whatsapp_number", "+55 11 91234-5678");
  await updateSetting(admin, "store.email", "atendimento@r121.exemplo.com");
}, 120_000);
afterAll(async () => { setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-121 — e-mails do estorno sem os contatos de Empresa", () => {
  it("controle: com WhatsApp e e-mail em Empresa, o aviso de pagamento aprovado leva os dois no rodapé", async () => {
    await orderFor(cid, EMAIL, "paid");
    const pago = mine().find((m) => /aprovado/i.test(m.subject));
    expect(pago, "aviso de pagamento aprovado").toBeTruthy();
    expect(pago!.text).toContain("WhatsApp: https://wa.me/5511912345678");
    expect(pago!.text).toContain("E-mail: atendimento@r121.exemplo.com");
  });

  it("estorno TOTAL pelo pedido: 'estornado', 'reembolso iniciado' e 'reembolso concluído' saem no layout da marca, sem WhatsApp nem e-mail de Empresa", async () => {
    const o = await orderFor(cid, EMAIL, "paid");
    const antes = mine().length;
    expect((await refundOrder(admin, o.orderId, undefined, `r121-t-${randomUUID()}`)).status).toBe("succeeded");
    const novos = mine().slice(antes);
    for (const re of [/estornado/i, /reembolso iniciado/i, /reembolso concluído/i]) {
      const m = novos.find((x) => re.test(x.subject));
      expect(m, `e-mail ${re}`).toBeTruthy();
      expect(m!.html, `${re} layout`).toContain("#ff3355");                       // o layout é o mesmo: só os contatos somem
      expect(m!.html + m!.text, `${re} contatos`).not.toMatch(CONTACTS);
      expect(m!.html + m!.text, `${re} página de contato`).not.toMatch(SEM_PAGINA_DE_CONTATO);
      expect(m!.text, `${re} ajuda pelo pedido`).toContain("Peça ajuda pela página do pedido");
      expect(m!.text, `${re} nome da loja`).toContain("Infinity");
    }
  });

  it("N-8: 'Pedido N cancelado' (cancelamento de pedido não pago) sai no layout da marca, sem os contatos de Empresa", async () => {
    const o = await orderFor(cid, EMAIL, "awaiting_payment");
    const antes = mine().length;
    await cancelOrder(admin, o.orderId, "cliente desistiu");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("cancelled");
    const m = mine().slice(antes).find((x) => /cancelado/i.test(x.subject));
    expect(m, "e-mail de pedido cancelado").toBeTruthy();
    expect(m!.html).toContain("#ff3355");
    expect(m!.html + m!.text).not.toMatch(CONTACTS);
    expect(m!.html + m!.text).not.toMatch(SEM_PAGINA_DE_CONTATO);
    expect(m!.text).not.toMatch(SEM_PROMESSA_DE_OUTRO_EMAIL);
    expect(m!.text).toContain("Peça ajuda pela página do pedido");
  });

  it("estorno PARCIAL pelo pedido: os avisos também saem sem os contatos", async () => {
    const o = await orderFor(cid, EMAIL, "paid");
    const antes = mine().length;
    await refundOrder(admin, o.orderId, 500, `r121-p-${randomUUID()}`);
    const novos = mine().slice(antes).filter((x) => /estornado|reembolso/i.test(x.subject));
    expect(novos.length).toBeGreaterThanOrEqual(2);
    for (const m of novos) expect(m.html + m.text, m.subject).not.toMatch(CONTACTS);
  });
});

/**
 * Nota fiscal sob pedido (pedido do dono, 10/10/2026 — MEI vendendo a pessoa física). Uma linha que não promete nota
 * automática; com WhatsApp configurado, dois caminhos; sem ele, só a página de Atendimento — nunca um link vazio.
 * Ver docs/03-funcionalidades/NOTA_FISCAL_SOB_PEDIDO.md.
 */
import { describe, expect, it } from "vitest";
import { fiscalNotice } from "../fiscal-notice";
import { orderEmailBody } from "@/modules/notifications/notifications.service";

const WA = "https://wa.me/5511999990000";
const SUPPORT = "https://loja.exemplo.com.br/institucional/contato";
const order = { number: "1042", totalCents: 4975, items: [{ nameSnapshot: "Placa P39", offerLabelSnapshot: null, quantity: 1 }] };

describe("aviso de nota fiscal sob pedido", () => {
  it("com WhatsApp: os dois caminhos, o número do pedido e nenhuma promessa de nota automática", () => {
    const t = fiscalNotice.text({ whatsappUrl: WA, supportUrl: SUPPORT });
    expect(t).toBe(`Nota fiscal: emitimos quando você solicitar. Precisa? Peça pelo WhatsApp (${WA}) ou na página de Atendimento (${SUPPORT}), informando o número do pedido.`);
    expect(t).not.toMatch(/automátic|enviaremos a nota|nota será emitida/i);
  });

  it("sem WhatsApp: só a página de Atendimento, sem link vazio", () => {
    for (const whatsappUrl of [null, ""]) {
      const t = fiscalNotice.text({ whatsappUrl, supportUrl: SUPPORT });
      expect(t).toBe(`Nota fiscal: emitimos quando você solicitar. Precisa? Peça na página de Atendimento (${SUPPORT}), informando o número do pedido.`);
      expect(t).not.toMatch(/WhatsApp|\(\)|undefined|null/);
      const h = fiscalNotice.html({ whatsappUrl, supportUrl: SUPPORT });
      expect(h).not.toMatch(/WhatsApp|href=""|undefined|null/);
      expect(h).toContain(`href="${SUPPORT}"`);
    }
  });

  it("e-mail \"Pedido recebido\" traz a linha (texto e HTML); os outros avisos do pedido não", () => {
    const placed = orderEmailBody("order_placed", order, { whatsappUrl: WA, supportUrl: SUPPORT });
    expect(placed.text).toContain("Nota fiscal: emitimos quando você solicitar.");
    expect(placed.text).toContain(WA);
    expect(placed.html).toContain(`<a href="${WA}">`);
    expect(placed.html).toContain(`<a href="${SUPPORT}">`);
    for (const kind of ["payment_approved", "order_shipped", "order_delivered", "order_cancelled", "order_refunded"] as const) {
      const b = orderEmailBody(kind, order, { whatsappUrl: WA, supportUrl: SUPPORT });
      expect(b.text, kind).not.toContain("Nota fiscal");
      expect(b.html, kind).not.toContain("Nota fiscal");
    }
  });

  it("HTML do e-mail: os endereços entram escapados (nada fecha o atributo nem abre tag)", () => {
    const h = fiscalNotice.html({ whatsappUrl: 'https://wa.me/1?a=1&b="x"', supportUrl: "https://loja.exemplo.com.br/x?<script>" });
    expect(h).toContain('href="https://wa.me/1?a=1&amp;b=&quot;x&quot;"');
    expect(h).toContain('href="https://loja.exemplo.com.br/x?&lt;script&gt;"');
    expect(h).not.toMatch(/<script|"x"/);
  });
});

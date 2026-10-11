/**
 * R-73(e) — decisão do dono (10/10/2026): o orçamento só é ENVIADO ao cliente com o frete definido (o valor, ou 0 se for
 * retirada ou por conta do cliente); depois do envio, o frete não volta a "a combinar". Antes, o cliente aprovava sem saber
 * o frete e só a conversão exigia o valor (R-73). Ver docs/03-funcionalidades/R-73E_FRETE_ANTES_DO_ENVIO.md.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Q from "@/modules/quotes/quotes.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000a", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const futuro = () => new Date(Date.now() + 5 * 86_400_000);
let off100 = "";

/** Orçamento em análise, com itens com preço e validade futura — só o frete decide se pode ser enviado. */
async function emAnalise(email: string) {
  const r = await Q.requestQuote({ name: "Cliente R73e", email, phone: "11999994444", items: [{ offerId: off100, quantity: 2 }] });
  await Q.changeQuoteStatus(atend, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(atend, r.quoteId, { validUntil: futuro() });
  return r.quoteId;
}
const quote = (id: string) => db.quote.findUniqueOrThrow({ where: { id }, select: { status: true, sentAt: true, shippingCents: true } });
const sentAudits = (id: string) => db.auditLog.count({ where: { entityType: "quote", entityId: id, action: "quote.status.sent" } });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  const pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1_000_000 });
  await setProductStatus(admin, pix, "active");
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-73(e) — frete definido antes de enviar o orçamento", () => {
  it("frete vazio: o envio é recusado (campo `shipping`) e nada muda — estado, data de envio e auditoria", async () => {
    const id = await emAnalise("r73e-vazio@exemplo.com");
    await expect(Q.changeQuoteStatus(atend, id, "sent")).rejects.toMatchObject({ field: "shipping", message: expect.stringMatching(/Defina o frete antes de enviar/) });
    expect(await quote(id)).toMatchObject({ status: "in_progress", sentAt: null, shippingCents: null });
    expect(await sentAudits(id)).toBe(0);
  });

  it("frete 0 (retirada ou por conta do cliente) ou com valor: envia", async () => {
    for (const [email, shippingCents] of [["r73e-zero@exemplo.com", 0], ["r73e-valor@exemplo.com", 2500]] as const) {
      const id = await emAnalise(email);
      await Q.updateQuoteTerms(atend, id, { shippingCents });
      expect(await Q.changeQuoteStatus(atend, id, "sent")).toMatchObject({ changed: true, status: "sent" });
      expect(await quote(id)).toMatchObject({ status: "sent", shippingCents });
    }
  });

  it("depois do envio (enviado ou aceito), o frete não volta a \"a combinar\"; trocar o valor continua possível", async () => {
    const id = await emAnalise("r73e-depois@exemplo.com");
    await Q.updateQuoteTerms(atend, id, { shippingCents: 1500 });
    await Q.changeQuoteStatus(atend, id, "sent");
    await expect(Q.updateQuoteTerms(atend, id, { shippingCents: null })).rejects.toMatchObject({ field: "shipping" });
    expect((await quote(id)).shippingCents).toBe(1500);
    await Q.updateQuoteTerms(atend, id, { shippingCents: 1800 });
    expect((await quote(id)).shippingCents).toBe(1800);
    await Q.respondToQuote({ quoteId: id, accept: true }, { customerEmail: "r73e-depois@exemplo.com" }, { ip: "r73e" });
    expect((await quote(id)).status).toBe("accepted");
    await expect(Q.updateQuoteTerms(atend, id, { shippingCents: null }, { expectedFrom: "accepted" })).rejects.toMatchObject({ field: "shipping" });
    expect((await quote(id)).shippingCents).toBe(1800);
  });

  it("antes do envio, apagar o frete continua possível (o orçamento ainda está em análise)", async () => {
    const id = await emAnalise("r73e-antes@exemplo.com");
    await Q.updateQuoteTerms(atend, id, { shippingCents: 900 });
    await Q.updateQuoteTerms(atend, id, { shippingCents: null });
    expect((await quote(id)).shippingCents).toBeNull();
  });
});

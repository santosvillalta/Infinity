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

/** R-102 (revisão do PR #43): o "Aprovar" leva a impressão digital dos valores que a página mostra — aqui, os valores atuais. */
const seen = async (id: string) => (await Q.quoteValuesFingerprintOf(id)) ?? undefined;

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000a", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
/** 4ª revisão do #69 (B4-1): a tela já reautenticou — sem isto, orçamento ENVIADO não muda pelo serviço (falha fechada). */
const REAUT = { beforeEdit: async () => {} };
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
const blockedBy = async (pid: number) => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`)[0]!.n;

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
    await expect(Q.updateQuoteTerms(atend, id, { shippingCents: null }, REAUT)).rejects.toMatchObject({ field: "shipping" });
    expect((await quote(id)).shippingCents).toBe(1500);
    await Q.updateQuoteTerms(atend, id, { shippingCents: 1800 }, REAUT);
    expect((await quote(id)).shippingCents).toBe(1800);
    await Q.respondToQuote({ quoteId: id, accept: true, seenValues: await seen(id) }, { customerEmail: "r73e-depois@exemplo.com" }, { ip: "r73e" });
    expect((await quote(id)).status).toBe("accepted");
    await expect(Q.updateQuoteTerms(atend, id, { shippingCents: null }, { expectedFrom: "accepted" })).rejects.toMatchObject({ field: "shipping" });
    expect((await quote(id)).shippingCents).toBe(1800);
  });

  it("revisão do PR #37 (A1): duas abas — a outra apaga o frete ENQUANTO o envio espera a trava → o envio é recusado; nunca \"enviado\" sem frete", async () => {
    const id = await emAnalise("r73e-corrida@exemplo.com");
    await Q.updateQuoteTerms(atend, id, { shippingCents: 1200 });
    // a "outra aba" segura a linha do orçamento (como o updateQuoteTerms faz) e só grava depois que o envio já leu e está esperando
    let locked!: () => void; const isLocked = new Promise<void>((r) => (locked = r));
    let release!: () => void; const mayRelease = new Promise<void>((r) => (release = r));
    let holderPid = 0;
    const holder = db.$transaction(async (tx) => {
      holderPid = (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid;
      await tx.$queryRaw`SELECT id FROM quotes WHERE id = ${id}::uuid FOR UPDATE`; locked(); await mayRelease;
      await tx.quote.update({ where: { id }, data: { shippingCents: null } });             // a outra aba apaga o frete
    }, { timeout: 20_000 });
    await isLocked;
    const send = Q.changeQuoteStatus(atend, id, "sent").then((v) => ({ ok: true as const, v }), (e: Error & { field?: string }) => ({ ok: false as const, e }));
    for (let k = 0; k < 250 && (await blockedBy(holderPid)) === 0; k++) await new Promise((r) => setTimeout(r, 20));
    expect(await blockedBy(holderPid), "o envio precisa estar esperando a trava do orçamento").toBeGreaterThan(0);
    release(); await holder;
    const r = await send;
    expect(r.ok, "o envio não pode passar com o frete apagado").toBe(false);
    if (!r.ok) expect(r.e).toMatchObject({ field: "shipping" });
    expect(await quote(id)).toMatchObject({ status: "in_progress", sentAt: null, shippingCents: null });
    expect(await sentAudits(id)).toBe(0);
  });

  it("revisão do PR #37 (A5): apagar o frete fica na auditoria como apagado (não como o valor anterior)", async () => {
    const id = await emAnalise("r73e-auditoria@exemplo.com");
    await Q.updateQuoteTerms(atend, id, { shippingCents: 700 });
    await Q.updateQuoteTerms(atend, id, { shippingCents: null });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityType: "quote", entityId: id, action: "quote.terms.updated" }, orderBy: { createdAt: "desc" } });
    expect(log.after).toMatchObject({ shippingCents: null });
  });

  it("antes do envio, apagar o frete continua possível (o orçamento ainda está em análise)", async () => {
    const id = await emAnalise("r73e-antes@exemplo.com");
    await Q.updateQuoteTerms(atend, id, { shippingCents: 900 });
    await Q.updateQuoteTerms(atend, id, { shippingCents: null });
    expect((await quote(id)).shippingCents).toBeNull();
  });
});

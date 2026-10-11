/**
 * B-10 — aviso de "orçamento pronto/atualizado" por e-mail (decisão do dono, 11/10). Banco real; e-mail capturado. O aviso
 * sai DEPOIS de gravado o envio, uma vez por envio (`sentAt`), sem valores; falha do provedor não desfaz o envio.
 * Ver docs/03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import * as Q from "@/modules/quotes/quotes.service";
import { sendQuoteNoticeEmail, setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";

const sent: EmailMessage[] = [];
let failing = false;
const futuro = () => new Date(Date.now() + 5 * 86_400_000);

async function pronto(email: string) {
  const r = await Q.requestQuote({ name: "Cliente Aviso", email, phone: "11955556666", items: [{ offerId: ctx.off100, quantity: 1 }] });
  await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 2500, validUntil: futuro() });
  return r;
}
const avisos = (email: string) => sent.filter((m) => m.to === email);
const auditoria = (quoteId: string, action: string) => db.auditLog.findMany({ where: { entityType: "quote", entityId: quoteId, action }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { if (failing) throw new Error("provedor fora (teste)"); sent.push(m); return { id: null }; } });
});
beforeEach(() => { sent.length = 0; failing = false; });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("B-10 — aviso por e-mail no envio do orçamento", () => {
  it("o envio manda UM e-mail \"pronto\" ao e-mail do orçamento, com o link da consulta e sem valores; a auditoria registra", async () => {
    const email = "b10-pronto@exemplo.com";
    const r = await pronto(email);
    const out = await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    expect(out).toMatchObject({ changed: true, status: "sent", notice: { sent: true } });
    const m = avisos(email);
    expect(m).toHaveLength(1);
    expect(m[0]!.subject).toBe(`Seu orçamento ${r.quoteNumber} está pronto`);
    expect(m[0]!.text).toContain(`/orcamento?numero=${r.quoteNumber}`);
    expect(m[0]!.text).not.toMatch(/R\$/);
    const a = await auditoria(r.quoteId, "email.sent.quote_notice");
    expect(a).toHaveLength(1);
    expect(a[0]!.after).toMatchObject({ kind: "ready" });
    expect(JSON.stringify(a[0]!.after)).not.toContain(email);           // a auditoria não guarda o endereço
  });

  it("reabrir e reenviar manda \"atualizado\" (um aviso por envio)", async () => {
    const email = "b10-atualizado@exemplo.com";
    const r = await pronto(email);
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    await Q.changeQuoteStatus(admin, r.quoteId, "expired");                 // enviado não volta direto para análise:
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");             // a equipe reabre (expirado/recusado/aceito → análise)
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    expect(avisos(email).map((m) => m.subject)).toEqual([`Seu orçamento ${r.quoteNumber} está pronto`, `Seu orçamento ${r.quoteNumber} foi atualizado`]);
    expect((await auditoria(r.quoteId, "email.sent.quote_notice")).map((x) => (x.after as { kind: string }).kind)).toEqual(["ready", "updated"]);
  });

  it("clique duplo / duas abas: um envio, UM aviso", async () => {
    const email = "b10-duplo@exemplo.com";
    const r = await pronto(email);
    const res = await Promise.allSettled([1, 2].map(() => Q.changeQuoteStatus(admin, r.quoteId, "sent", undefined, { expectedFrom: "in_progress" })));
    expect(res.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(avisos(email)).toHaveLength(1);
    // resposta perdida: tentar de novo com o orçamento já enviado não muda nada nem manda outro aviso
    expect(await Q.changeQuoteStatus(admin, r.quoteId, "sent")).toMatchObject({ changed: false });
    expect(avisos(email)).toHaveLength(1);
  });

  it("a mesma chamada de aviso repetida (mesmo envio) não manda de novo", async () => {
    const email = "b10-repetido@exemplo.com";
    const r = await pronto(email);
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    const { sentAt } = await db.quote.findUniqueOrThrow({ where: { id: r.quoteId }, select: { sentAt: true } });
    expect(await sendQuoteNoticeEmail(r.quoteId, { sentAt: sentAt!, updated: false })).toMatchObject({ sent: false, reason: "já enviado" });
    expect(avisos(email)).toHaveLength(1);
  });

  it("provedor fora: o orçamento CONTINUA enviado, a falha fica registrada e nada sobe como erro para a equipe", async () => {
    const email = "b10-falha@exemplo.com";
    const r = await pronto(email);
    failing = true;
    const out = await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    expect(out).toMatchObject({ changed: true, status: "sent", notice: { sent: false } });
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId }, select: { status: true } })).status).toBe("sent");
    expect(await auditoria(r.quoteId, "email.failed")).toHaveLength(1);
    expect(await auditoria(r.quoteId, "email.sent.quote_notice")).toHaveLength(0);
    // a equipe vê a situação do aviso no painel
    expect((await Q.getQuote(admin, r.quoteId)).notice).toMatchObject({ state: "failed" });
  });

  it("painel: situação do aviso — enviado (com data) depois do envio; nenhum antes", async () => {
    const r = await pronto("b10-painel@exemplo.com");
    expect((await Q.getQuote(admin, r.quoteId)).notice).toMatchObject({ state: "none" });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    const n = (await Q.getQuote(admin, r.quoteId)).notice;
    expect(n.state).toBe("sent");
    expect(n.state === "sent" ? n.at : null).toBeInstanceOf(Date);
  });
});

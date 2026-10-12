/**
 * B-10 — aviso de "orçamento pronto/atualizado" por e-mail (decisão do dono, 11/10). Banco real; e-mail capturado. O aviso
 * sai DEPOIS de gravado o envio, uma vez por envio (`sentAt`), sem valores; falha do provedor não desfaz o envio.
 * Ver docs/03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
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

/** envio → expirado → em análise (a equipe reabre) → `extra()` → enviado de novo */
async function reenviar(quoteId: string, extra: () => Promise<unknown> = async () => undefined) {
  await Q.changeQuoteStatus(admin, quoteId, "expired");
  await Q.changeQuoteStatus(admin, quoteId, "in_progress");
  await extra();
  return Q.changeQuoteStatus(admin, quoteId, "sent");
}
const emailRows = (quoteId: string) => db.auditLog.count({ where: { entityType: "quote", entityId: quoteId, action: { startsWith: "email." } } });

describe("revisão do PR #55 (SHA cd698b6) — correções", () => {
  afterEach(() => { env.QUOTE_PUBLIC_ACCESS = "open"; });

  it("MÉDIA-1: \"atualizado\" tem uma fonte só — reenvio com mais de 30 linhas de histórico entre os envios: o painel diz atualizado, como o e-mail", async () => {
    const email = "b10-historico@exemplo.com";
    const r = await pronto(email);
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    expect((await Q.getQuote(admin, r.quoteId)).notice).toMatchObject({ state: "sent", updated: false });   // 1º envio: "pronto"
    // muitas edições entre os envios (orçamento grande revisado item a item): o 1º envio sai das 30 linhas da tela
    await reenviar(r.quoteId, () => db.auditLog.createMany({ data: Array.from({ length: 35 }, () => ({ actorType: "user" as const, action: "quote.item.updated", entityType: "quote", entityId: r.quoteId })) }));
    expect(avisos(email).map((m) => m.subject)).toEqual([`Seu orçamento ${r.quoteNumber} está pronto`, `Seu orçamento ${r.quoteNumber} foi atualizado`]);
    const q = await Q.getQuote(admin, r.quoteId);
    expect(q.history.filter((h) => h.action === "quote.status.sent")).toHaveLength(1);   // a regra antiga do painel erraria
    expect(q.notice).toMatchObject({ state: "sent", updated: true });
    // sem a linha do aviso deste envio (falha antes de gravar, ou envio anterior ao B-10): contagem sem limite
    await db.auditLog.deleteMany({ where: { entityType: "quote", entityId: r.quoteId, action: "email.sent.quote_notice" } });
    expect((await Q.getQuote(admin, r.quoteId)).notice).toMatchObject({ state: "none", updated: true });
  });

  it("BAIXA-1: e-mail aceito pelo provedor e falha só na auditoria → NÃO vira \"falhou\" (nenhum email.failed)", async () => {
    const email = "b10-auditoria@exemplo.com";
    const r = await pronto(email);
    // falha simulada do banco só na gravação da auditoria do sucesso (gatilho de teste, removido no fim)
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION b10_test_fail_notice_audit() RETURNS trigger AS $$ BEGIN IF NEW.action = 'email.sent.quote_notice' THEN RAISE EXCEPTION 'falha simulada da auditoria'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(`CREATE TRIGGER b10_test_fail_notice_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION b10_test_fail_notice_audit()`);
    try {
      const out = await Q.changeQuoteStatus(admin, r.quoteId, "sent");
      expect(out).toMatchObject({ changed: true, status: "sent", notice: { sent: true } });
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS b10_test_fail_notice_audit ON audit_logs`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS b10_test_fail_notice_audit()`);
    }
    expect(avisos(email)).toHaveLength(1);                                         // o e-mail saiu
    expect(await auditoria(r.quoteId, "email.failed")).toHaveLength(0);           // e não foi registrado como falha
    expect((await Q.getQuote(admin, r.quoteId)).notice).toMatchObject({ state: "none" });   // painel: "não registrado"
  });

  it("BAIXA-2: com a consulta pública FECHADA, nenhum e-mail sai (o link não abriria); o motivo fica registrado e aparece no painel", async () => {
    const email = "b10-fechada@exemplo.com";
    const r = await pronto(email);
    env.QUOTE_PUBLIC_ACCESS = "closed";
    const out = await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    expect(out).toMatchObject({ changed: true, status: "sent", notice: { sent: false, reason: "consulta fechada" } });
    expect(avisos(email)).toHaveLength(0);
    const a = await auditoria(r.quoteId, "email.skipped.quote_notice");
    expect(a).toHaveLength(1);
    expect(a[0]!.after).toMatchObject({ kind: "ready", reason: "consulta_fechada" });
    expect(JSON.stringify(a[0]!.after)).not.toContain(email);
    expect((await Q.getQuote(admin, r.quoteId)).notice).toMatchObject({ state: "skipped" });
  });

  it("BAIXA-4: chamada atrasada de um envio já substituído (reaberto e reenviado no meio) → nenhum e-mail e nenhuma auditoria", async () => {
    const email = "b10-substituido@exemplo.com";
    const r = await pronto(email);
    failing = true;                                                                // o aviso do 1º envio não sai (fica para depois)
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    const { sentAt: primeiro } = await db.quote.findUniqueOrThrow({ where: { id: r.quoteId }, select: { sentAt: true } });
    failing = false;
    await reenviar(r.quoteId);
    const emails = avisos(email).length; const linhas = await emailRows(r.quoteId);
    expect(await sendQuoteNoticeEmail(r.quoteId, { sentAt: primeiro!, updated: false })).toMatchObject({ sent: false, reason: "envio substituído" });
    expect(avisos(email)).toHaveLength(emails);
    expect(await emailRows(r.quoteId)).toBe(linhas);
  });

  it("BAIXA-4: o envio do orçamento NÃO emite código de acesso (o código só sai quando o cliente pede na página)", async () => {
    const email = "b10-sem-codigo@exemplo.com";
    const r = await pronto(email);
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    await reenviar(r.quoteId);
    expect(avisos(email)).toHaveLength(2);
    expect(await db.customerAccessCode.count({ where: { quoteId: r.quoteId } })).toBe(0);
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(0);
  });
});

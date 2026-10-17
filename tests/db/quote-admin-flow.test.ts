/**
 * Orçamento ponta a ponta: cliente solicita (vários itens, produto do catálogo e relato de conserto) → admin lê, precifica,
 * define validade e envia → cliente consulta pela sessão de e-mail e responde → admin vê a decisão → conversão em pedido.
 * E a proteção contra TELA ANTIGA do admin: editar itens/condições vale só para o estado que o atendente viu — uma
 * decisão do cliente registrada depois não é alterada em silêncio. Banco `_test`; e-mails capturados por sender de teste.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as Q from "@/modules/quotes/quotes.service";
import { buildQuotePayload, composeMessage, newItem, REPAIR_HEADER } from "@/components/store/quote/quote-request-model";

/** R-102 (revisão do PR #43): o "Aprovar" leva a impressão digital dos valores que a página mostra — aqui, os valores atuais. */
const seen = async (id: string) => (await Q.quoteValuesFingerprintOf(id)) ?? undefined;

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000005f1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
/** 4ª revisão do #69 (B4-1): a tela já reautenticou — sem isto, orçamento ENVIADO não muda pelo serviço (falha fechada). */
const REAUT = { beforeEdit: async () => {} };
const sent: EmailMessage[] = [];
let off100 = ""; let seq = 0;
const ip = () => `198.51.100.${(seq++ % 250) + 1}`;
const futuro = () => new Date(Date.now() + 5 * 86_400_000);
const contato = (email: string) => ({ name: "Cliente Fluxo", email, phone: "(11) 98888-7777", company: "", zip: "01310-100" });

/** Cliente: pedido pelo MESMO caminho do fluxo guiado (payload do modelo → schema do service). */
async function pedir(email: string) {
  const items = [{ ...newItem("a"), offerId: off100, offerLabel: "Pixel", quantity: "2" },
    { ...newItem("b"), description: "Módulo P3.9 outdoor", quantity: "12", problem: "metade apagou depois da chuva", conditions: ["ic_damaged", "oxidation"] },
    { ...newItem("c"), description: "Fonte 5 V 40 A", quantity: "4" }];
  const draft = { items, message: "Entrega em Campinas", contact: contato(email) };
  const r = await Q.requestQuote({ ...buildQuotePayload(draft), idempotencyKey: crypto.randomUUID() });
  return { ...r, message: composeMessage(draft) };
}
/** Admin: precifica os itens livres, define validade e envia (como na tela, com o estado visto). */
async function precificarEEnviar(id: string) {
  const q = await Q.getQuote(admin, id);
  await Q.changeQuoteStatus(admin, id, "in_progress", undefined, { expectedFrom: q.status });
  for (const i of q.items.filter((x) => x.unitPriceCents == null)) await Q.updateQuoteItem(admin, i.id, { unitPriceCents: 10_000 }, { expectedFrom: "in_progress" });
  await Q.updateQuoteTerms(admin, id, { discountCents: 500, shippingCents: 0, validUntil: futuro() }, { expectedFrom: "in_progress" });   // R-73(e): frete antes do envio
  await Q.changeQuoteStatus(admin, id, "sent", undefined, { expectedFrom: "in_progress" });
}
/** Cliente: código no e-mail → sessão de consulta (SEC-01B). */
async function sessao(email: string) {
  Auth.resetCustomerAuthLimitsForTests("_", email);
  await Auth.requestQuoteListCode({ email }, { ip: ip() }); await Auth.settleQuoteCodeIssuesForTests();
  // B-10: o envio do orçamento também manda o aviso "pronto" (sem código) — aqui só os e-mails de código
  const code = sent.filter((m) => m.to === email && !/^Seu orçamento/.test(m.subject)).map((m) =>/\b(\d{6})\b/.exec(m.text)![1]!).at(-1)!;
  const v = await Auth.verifyQuoteListCode({ email, code }, { ip: ip() });
  if (!v.ok) throw new Error("código não validou");
  return { viewerEmail: (await Auth.resolveQuoteViewerSession(v.token))! };
}

/** Segura a linha do orçamento, dispara `waiter`, confirma que ele ESPERA a trava (pg_stat_activity), aplica `mutate` e libera. */
async function interleave<T>(quoteId: string, waiter: () => Promise<T>, mutate: string) {
  let locked!: () => void; const isLocked = new Promise<void>((r) => (locked = r));
  let go!: () => void; const mayMutate = new Promise<void>((r) => (go = r));
  const holder = db.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT id FROM quotes WHERE id = '${quoteId}' FOR UPDATE`); locked();
    await mayMutate;
    await tx.$executeRawUnsafe(mutate);
  }, { timeout: 20_000 });
  await isLocked;
  const before = await waitingOnLocks();
  const w = waiter().then((v) => ({ ok: true as const, v }), (e: Error) => ({ ok: false as const, e }));
  for (let k = 0; k < 250 && (await waitingOnLocks()) <= before; k++) await new Promise((r) => setTimeout(r, 20));
  expect(await waitingOnLocks(), "a edição precisa estar ESPERANDO a trava").toBeGreaterThan(before);
  go(); await holder;
  return w;
}
const waitingOnLocks = async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()`)[0]!.n;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix.id, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix.id, { url: "/uploads/x.jpg", alt: "x" });
  await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 5000 });
  await setProductStatus(admin, pix.id, "active");
});
beforeEach(() => { sent.length = 0; });
afterAll(async () => { setEmailSenderForTests(null); await db.$disconnect(); });

describe("tela antiga do admin não altera em silêncio a decisão do cliente", () => {
  it("cliente aprova; condições, preço, inclusão e remoção vindas da tela 'enviado' viram conflito e nada muda", async () => {
    const email = "antiga@exemplo.com";
    const q = await pedir(email); await precificarEEnviar(q.quoteId);
    const antes = await Q.getQuote(admin, q.quoteId);
    expect(await Q.respondToQuote({ quoteId: q.quoteId, accept: true, seenValues: await seen(q.quoteId) }, await sessao(email), { ip: ip() })).toEqual({ status: "accepted", changed: true });
    const stale = { expectedFrom: "sent" as const };
    await expect(Q.updateQuoteTerms(admin, q.quoteId, { discountCents: 0, shippingCents: 99_900 }, stale)).rejects.toThrow(/mudou desde que você abriu/);
    await expect(Q.updateQuoteItem(admin, antes.items[0]!.id, { unitPriceCents: 1 }, stale)).rejects.toThrow(/mudou desde que você abriu/);
    await expect(Q.addQuoteItem(admin, q.quoteId, { description: "Item extra", quantity: 1, unitPriceCents: 100 }, stale)).rejects.toThrow(/mudou desde que você abriu/);
    await expect(Q.removeQuoteItem(admin, antes.items[1]!.id, stale)).rejects.toThrow(/mudou desde que você abriu/);
    const depois = await Q.getQuote(admin, q.quoteId);
    expect(depois.status).toBe("accepted");
    expect({ d: depois.discountCents, s: depois.shippingCents, t: depois.totalCents, n: depois.items.length }).toEqual({ d: antes.discountCents, s: antes.shippingCents, t: antes.totalCents, n: antes.items.length });
    expect(depois.items.map((i) => i.unitPriceCents).sort()).toEqual(antes.items.map((i) => i.unitPriceCents).sort());
    // com o estado ATUAL (tela recarregada): R-102 — depois do "Aprovar", valores travados (reabrir e reenviar para mudar);
    // validade e nota interna continuam editáveis
    await expect(Q.updateQuoteTerms(admin, q.quoteId, { shippingCents: 2_000 }, { expectedFrom: "accepted" })).rejects.toThrow(/já aprovou este orçamento/);
    await expect(Q.updateQuoteTerms(admin, q.quoteId, { adminNotes: "cliente aprovou por telefone também" }, { expectedFrom: "accepted" })).resolves.toBeTruthy();
  });

  it("concorrência: edição da tela 'enviado' disputando com a aprovação — nunca grava por cima de um aceito", async () => {
    const email = "corrida@exemplo.com";
    const q = await pedir(email); await precificarEEnviar(q.quoteId);
    const acc = await sessao(email);
    const [resp, edit] = await Promise.allSettled([
      Q.respondToQuote({ quoteId: q.quoteId, accept: true, seenValues: await seen(q.quoteId) }, acc, { ip: ip() }),
      Q.updateQuoteTerms(admin, q.quoteId, { shippingCents: 77_700 }, { expectedFrom: "sent", ...REAUT }),
    ]);
    const final = await db.quote.findUniqueOrThrow({ where: { id: q.quoteId }, select: { status: true, shippingCents: true } });
    // R-102: o cliente aprova o que VIU (frete 0). Ou a aprovação entra primeiro (aceito com o frete visto; a edição vira
    // conflito), ou a edição entra primeiro (a aprovação com os valores antigos é recusada; continua enviado) — nunca
    // "aceito" com o frete novo, que o cliente não viu
    if (resp.status === "fulfilled") {
      expect(final).toEqual({ status: "accepted", shippingCents: 0 });
      expect(edit.status).toBe("rejected");
      expect(String((edit as PromiseRejectedResult).reason)).toMatch(/mudou desde que você abriu|já aprovou/);
    } else {
      expect(String(resp.reason)).toMatch(/mudaram desde que você abriu a página/);
      expect(edit.status).toBe("fulfilled");
      expect(final).toEqual({ status: "sent", shippingCents: 77_700 });
    }
  });
});

describe("tela antiga do admin — ordem forçada pelo banco", () => {
  for (const [nome, editar] of [
    ["condições", (id: string) => Q.updateQuoteTerms(admin, id, { shippingCents: 55_500 }, { expectedFrom: "sent", ...REAUT })],
    ["preço do item", (_id: string, item: string) => Q.updateQuoteItem(admin, item, { unitPriceCents: 1 }, { expectedFrom: "sent", ...REAUT })],
    ["remover item", (_id: string, item: string) => Q.removeQuoteItem(admin, item, { expectedFrom: "sent", ...REAUT })],
  ] as [string, (id: string, item: string) => Promise<unknown>][]) {
    it(`${nome}: a edição espera a trava; a aprovação grava antes; ao seguir, a edição vira conflito e nada muda`, async () => {
      const email = `trava.${nome.replace(/\W/g, "")}@exemplo.com`;
      const q = await pedir(email); await precificarEEnviar(q.quoteId);
      const antes = await Q.getQuote(admin, q.quoteId);
      const r = await interleave(q.quoteId, () => editar(q.quoteId, antes.items[1]!.id), `UPDATE quotes SET status = 'accepted' WHERE id = '${q.quoteId}'`);
      expect(r.ok).toBe(false);
      expect(String((r as { e: Error }).e?.message)).toMatch(/mudou desde que você abriu/);
      const depois = await Q.getQuote(admin, q.quoteId);
      expect({ s: depois.shippingCents, t: depois.totalCents, n: depois.items.length, p: depois.items.map((i) => i.unitPriceCents).sort() })
        .toEqual({ s: antes.shippingCents, t: antes.totalCents, n: antes.items.length, p: antes.items.map((i) => i.unitPriceCents).sort() });
    });
  }
});

describe("ciclo completo admin → cliente → admin", () => {
  it("relatos, itens e valores coincidem nos dois lados; decisão do cliente aparece no admin; conversão vira pedido visível ao cliente", async () => {
    const email = "ciclo@exemplo.com";
    const q = await pedir(email);
    // admin encontra e lê: itens e quantidades, contato e o relato ORIGINAL (texto do cliente + relatos por item, intactos)
    const lista = await Q.listQuotes(admin, { q: q.quoteNumber });
    expect(lista.items.map((x) => x.number)).toContain(q.quoteNumber);
    const a = await Q.getQuote(admin, q.quoteId);
    expect(a.items.map((i) => [i.description, i.quantity]).sort()).toEqual([["Fonte 5 V 40 A", 4], ["Módulo P3.9 outdoor", 12], [expect.stringContaining("Pixel"), 2]].sort());
    expect(a.message).toBe(q.message);
    expect(a.message).toContain(`${REPAIR_HEADER}\n• Item 2 — 12× Módulo P3.9 outdoor\nO que está acontecendo: metade apagou depois da chuva\nCondições informadas: CI danificado, Oxidação ou sinal de água`);
    expect(a.message!.startsWith("Entrega em Campinas\n\n")).toBe(true);
    expect({ name: a.name, phone: a.phone, zip: a.zip }).toEqual({ name: "Cliente Fluxo", phone: "(11) 98888-7777", zip: "01310100" });
    // enviar sem preço/validade é recusado
    await Q.changeQuoteStatus(admin, q.quoteId, "in_progress", undefined, { expectedFrom: "new_" });
    await expect(Q.changeQuoteStatus(admin, q.quoteId, "sent", undefined, { expectedFrom: "in_progress" })).rejects.toThrow(/sem preço/);
    await precificarEEnviar(q.quoteId);

    // cliente: mesma verdade financeira (persistida), sem e-mail/nota interna; frete definido no envio (R-73(e))
    const acc = await sessao(email);
    const [c] = await Q.listCustomerQuotes(acc);
    const adm = await Q.getQuote(admin, q.quoteId);
    expect(c!.number).toBe(q.quoteNumber);
    expect({ total: c!.totalCents, disc: c!.discountCents, ship: c!.shippingCents, valid: c!.validUntil?.getTime(), status: c!.status })
      .toEqual({ total: adm.totalCents, disc: 500, ship: 0, valid: adm.validUntil?.getTime(), status: "sent" });
    expect(c!.items.map((i) => [i.description, i.quantity, i.totalCents]).sort()).toEqual(adm.items.map((i) => [i.description, i.quantity, i.totalCents]).sort());
    expect(c!.message).toBe(q.message);
    expect(JSON.stringify(c)).not.toMatch(/adminNotes|ciclo@exemplo\.com/);

    // cliente aprova → admin vê a decisão atual e o histórico com a origem
    await Q.respondToQuote({ quoteId: q.quoteId, accept: true, seenValues: await seen(q.quoteId) }, acc, { ip: ip() });
    const depois = await Q.getQuote(admin, q.quoteId);
    expect(depois.status).toBe("accepted");
    expect(depois.history.find((h) => h.action === "quote.status.accepted")?.after).toMatchObject({ by: "customer", via: "email" });
    // tela do admin ainda em 'enviado' tentando recusar: conflito, decisão do cliente preservada
    await expect(Q.changeQuoteStatus(admin, q.quoteId, "rejected", undefined, { expectedFrom: "sent" })).rejects.toThrow(/mudou desde que você abriu/);

    // conversão: o fluxo existente só converte itens do catálogo — pedido com item livre/conserto é barrado com mensagem clara
    const endereco = { name: "Cliente Fluxo", email, phone: "11988887777", address: { zip: "01310-100", street: "Rua Exemplo", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };
    await expect(Q.convertQuoteToOrder(admin, q.quoteId, endereco)).rejects.toThrow(/precisam ser cadastrados antes da conversão/);
    expect((await Q.getQuote(admin, q.quoteId)).status).toBe("accepted");
  });

  it("orçamento só de catálogo (link contextual de produto): aprovado → convertido; cliente vê o pedido; orçamento trava", async () => {
    const email = "convertido@exemplo.com";
    const r = await Q.requestQuote({ ...buildQuotePayload({ items: [{ ...newItem("a"), offerId: off100, offerLabel: "Pixel", quantity: "3" }], message: "", contact: contato(email) }), idempotencyKey: crypto.randomUUID() });
    const a = await Q.getQuote(admin, r.quoteId);
    expect(a.items[0]).toMatchObject({ offerId: off100, quantity: 3, unitPriceCents: 4975 });   // preço sugerido pelo servidor, nunca do navegador
    await precificarEEnviar(r.quoteId);
    const acc = await sessao(email);
    await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: await seen(r.quoteId) }, acc, { ip: ip() });
    // R-73(e) + R-102: o frete foi definido antes do envio e, depois do aceite, os valores ficam travados (mudar = reabrir e reenviar)
    const out = await Q.convertQuoteToOrder(admin, r.quoteId, { name: "Cliente Fluxo", email, phone: "11988887777",
      address: { zip: "01310-100", street: "Rua Exemplo", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
    const [conv] = await Q.listCustomerQuotes(acc);
    expect(conv!.status).toBe("converted");
    expect(conv!.convertedOrder?.id).toBe(out.orderId);
    await expect(Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 1 }, { expectedFrom: "converted" })).rejects.toThrow(/convertido/);
    await expect(Q.respondToQuote({ quoteId: r.quoteId, accept: false }, acc, { ip: ip() })).rejects.toThrow(/não está aguardando/);
  });

  it("recusa do cliente e expiração: admin vê o estado atual; resposta depois do prazo é recusada", async () => {
    const r1 = await pedir("recusa@exemplo.com"); await precificarEEnviar(r1.quoteId);
    await Q.respondToQuote({ quoteId: r1.quoteId, accept: false }, await sessao("recusa@exemplo.com"), { ip: ip() });
    expect((await Q.getQuote(admin, r1.quoteId)).status).toBe("rejected");
    await expect(Q.updateQuoteTerms(admin, r1.quoteId, { shippingCents: 1 }, { expectedFrom: "rejected" })).rejects.toThrow(/recusado/);

    const r2 = await pedir("prazo@exemplo.com"); await precificarEEnviar(r2.quoteId);
    await db.quote.update({ where: { id: r2.quoteId }, data: { validUntil: new Date(Date.now() - 60_000) } });
    const acc = await sessao("prazo@exemplo.com");
    await expect(Q.respondToQuote({ quoteId: r2.quoteId, accept: true, seenValues: await seen(r2.quoteId) }, acc, { ip: ip() })).rejects.toThrow(/expirou/);
    expect(await Q.expireQuotes()).toBeGreaterThanOrEqual(1);
    expect((await Q.getQuote(admin, r2.quoteId)).status).toBe("expired");
    expect((await Q.listCustomerQuotes(acc))[0]!.status).toBe("expired");
  });
});

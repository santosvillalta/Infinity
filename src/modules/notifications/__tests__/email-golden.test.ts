/**
 * Foto dourada de 82 modelos de e-mail (marca, PR 2): assunto, texto simples e HTML de cada um, mais a chave de idempotência
 * do envio (`deliveryIdempotencyKey`, que depende do conteúdo). A mudança do nome escrito "Infinity" para `brand` não pode mudar
 * NENHUM byte: o aviso que já estava na fila antes da instalação precisa gerar a MESMA chave, senão o provedor o enviaria de novo.
 *
 * `email-golden.json` guarda o assunto e o hash (sha256) do texto, do HTML e da chave. Para conferir byte a byte, use
 * `EMAIL_GOLDEN_DUMP=<arquivo.json>`: grava o conteúdo inteiro de cada e-mail (compare antes e depois com um diff).
 * `EMAIL_GOLDEN_UPDATE=1` regrava a foto (só quando um texto muda DE PROPÓSITO, num PR que diga isso).
 * Puro: sem banco (o único acesso, as perguntas do cliente, usa um banco falso).
 * O endereço do site é FIXO aqui (os links dos e-mails levam o endereço): a foto confere em qualquer máquina e na CI, seja qual for `NEXT_PUBLIC_SITE_URL`.
 * FORA da foto (não são os 82): convite e aviso de texto ocultado das avaliações (`review-notices.ts`, planejam o envio lendo o banco), nota fiscal
 * (`modules/fiscal/fiscal-notice-email.ts`) e alertas de segurança (`modules/security-alerts`). Nenhum foi tocado pelo passo 2; quem os trocar por `brand` precisa incluí-los antes.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { env } from "@config/env";
import { buildBrand, withoutContacts, type RenderedEmail } from "../email-layout";
import { accessCodeEmail, accountSecurityMail, afterSalesEmail, followUp, orderEmail, orderNoticeEmail, paymentReminderEmail, refundNotice, RETURN_TEXT,
  type AccountSecurityEmail, type OrderEmailKind } from "../notifications.service";
import { staffConversationEmail, supportTemplates } from "../templates";
import { deliveryIdempotencyKey } from "../deliveries.service";
import { mlSaleCancelledNoticeEmail, mlSaleNoticeEmail, partnerSaleNoticeEmail, privacyOwnerNoticeEmail, productDoubtNoticeEmail, productQuestionNoticeEmail,
  quoteRequestNoticeEmail, saleNoticeEmail } from "../owner-notices";
import { quoteNoticeEmail, quoteNoticeLink } from "@/modules/quotes/quote-notice";
import { renderQuestionNotice } from "@/modules/product-feedback/question-notices";

// endereço fixo, definido antes de qualquer módulo carregar (`@config/env` lê no carregamento)
vi.hoisted(() => { process.env.NEXT_PUBLIC_SITE_URL = "https://loja.exemplo.test"; });

vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => ({ name: "Infinity Technology", whatsappDigits: "11999990000", whatsappUrl: "https://wa.me/5511999990000", email: "contato@loja.exemplo.com" }) }));
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: { productQuestion: { findUnique: async ({ where }: { where: { id: string } }) => ({
  status: where.id === "rejeitada" ? "rejected" : "published", rejectReason: null,
  customer: { email: "ana@exemplo.com", deletedAt: null }, product: { name: "Placa P39", slug: "placa-p39", status: "active", deletedAt: null } }) } } }));

const SITE = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
const brand = buildBrand({ name: "Infinity Technology", whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000", email: "contato@loja.exemplo.com" }, SITE);
const internal = withoutContacts(brand);
const channels = { whatsappUrl: "https://wa.me/5511999990000", supportUrl: `${SITE}/institucional/contato` };
const items = [{ nameSnapshot: "Placa <P39>", offerLabelSnapshot: "Kit & cabo", quantity: 2 }, { nameSnapshot: "Fonte 5V", offerLabelSnapshot: null, quantity: 1 }];
const order = { number: "1042", totalCents: 4975, items };
const guest = followUp(SITE, "1042", { placedWithoutAccount: true, customer: { emailVerifiedAt: null } });
const inAccount = followUp(SITE, "1042", { placedWithoutAccount: false, customer: { emailVerifiedAt: new Date("2026-01-01T00:00:00Z") } });
const ctx = { number: "42", category: "delivery", orderNumber: "108", link: `${SITE}/minha-conta/suporte/42`, brand };
const adminUrl = `${SITE}/admin/pedidos/1042`;

const SECURITY: AccountSecurityEmail[] = [
  { kind: "verify_email", code: "111222", minutes: 30 }, { kind: "password_reset", code: "333444", minutes: 30 }, { kind: "signup_existing" }, { kind: "password_changed" },
  { kind: "google_linked" }, { kind: "account_delete", code: "555666", minutes: 15 }, { kind: "email_change_current", code: "777888", minutes: 15, target: "a***@exemplo.com" },
  { kind: "email_change_new", code: "999000", minutes: 15, target: "a***@exemplo.com" }, { kind: "email_change_taken" },
  { kind: "email_changed_old", target: "a***@exemplo.com", url: `${SITE}/conta/nao-fui-eu?t=x`, until: "10/11/2026" }, { kind: "email_changed_new" }, { kind: "email_change_reverted" },
  { kind: "deletion_requested", date: "10/11/2026", url: `${SITE}/minha-conta/privacidade` }, { kind: "deletion_done" }, { kind: "deletion_blocked" }, { kind: "data_exported" },
  { kind: "data_export", code: "121212", minutes: 15 }, { kind: "deletion_cancelled" }, { kind: "email_change_reverted_new" },
];

type Golden = Record<string, { subject: string; text: string; html: string; key: string }>;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function renderAll(): Promise<Record<string, RenderedEmail>> {
  const m: Record<string, RenderedEmail> = {};
  const add = (k: string, e: RenderedEmail) => { m[k] = e; };
  const kinds: OrderEmailKind[] = ["order_placed", "payment_approved", "order_shipped", "order_delivered", "order_cancelled", "order_refunded"];
  for (const k of kinds) {
    add(`pedido/${k}`, orderEmail(k, order, channels, brand));
    add(`pedido/${k}/completo`, orderEmail(k, { ...order, dispatchDays: 15, etaDays: 3, tracking: { code: "BR123", provider: "Correios", service: "PAC" }, follow: inAccount,
      discount: { label: "Desconto (cupom X)", cents: 500, subtotalCents: 5475, shippingCents: 0 } }, channels, brand));
    add(`pedido/${k}/retirada-expressa`, orderEmail(k, { ...order, pickup: true, pickupExpress: true, pickupCollectedLabel: "10/11 às 14:30", follow: guest }, channels, brand));
  }
  add("pedido/order_placed/sem-marca", orderEmail("order_placed", order, channels));
  for (const p of ["login", "google_login", "order_lookup", "quote_access", "quote_list"] as const) add(`codigo/${p}`, accessCodeEmail("482913", p, 15, "77", brand));
  for (const s of SECURITY) add(`conta/${s.kind}`, accountSecurityMail(s, SITE, brand));
  add("posvenda/devolucao", afterSalesEmail({ number: "1042", tipo: "Devolução", label: "Recebemos sua solicitação", hint: "A equipe vai analisar.", steps: ["Próximo passo: aguarde."], follow: inAccount, brand }));
  for (const ev of ["authorized", "label_ready", "received", "resolved"] as const) add(`devolucao/${ev}`, orderNoticeEmail({ number: "1042", subject: RETURN_TEXT[ev].subject, body: RETURN_TEXT[ev].body, follow: guest, brand: internal }));
  for (const ev of ["requested", "completed"] as const) { const r = refundNotice(ev, 4975); add(`reembolso/${ev}`, orderNoticeEmail({ number: "1042", subject: r.subject, body: r.body, follow: guest, brand: internal })); }
  add("lembrete-pagamento", paymentReminderEmail({ number: "1042", name: "Ana Souza", endsAt: new Date("2026-11-10T15:00:00Z"), inAccount: false, site: SITE, brand }));
  add("orcamento/pronto", quoteNoticeEmail({ number: "1234", validUntil: new Date("2026-10-20T02:59:00.000Z"), updated: false, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology", brand }));
  add("orcamento/atualizado", quoteNoticeEmail({ number: "1234", validUntil: new Date("2026-10-20T02:59:00.000Z"), updated: true, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology", brand }));
  add("atendimento/criado", supportTemplates.support_case_created(ctx));
  add("atendimento/resposta", supportTemplates.support_reply({ ...ctx, resolved: false }));
  add("atendimento/resposta-resolvida", supportTemplates.support_reply({ ...ctx, resolved: true }));
  add("atendimento/resolvido", supportTemplates.support_case_resolved(ctx));
  for (const via of [false, true]) {
    for (const kind of ["quote", "order"] as const) add(`equipe/${kind}/${via ? "codigo" : "conta"}`, staffConversationEmail({ kind, number: "108", link: `${SITE}/x`, viaCode: via, brand }));
    for (const t of ["cancel", "return"] as const) add(`equipe/pos-venda-${t}/${via ? "codigo" : "conta"}`, staffConversationEmail({ kind: "after_sales", number: "108", link: `${SITE}/x`, viaCode: via, afterSalesType: t, brand }));
  }
  const sale = { number: "1042", deadline: new Date("2026-11-12T15:00:00Z"), totalCents: 4975, shipping: "PAC", city: "São Paulo", uf: "SP", adminUrl,
    items: [{ name: "Placa P39", option: "Kit", quantity: 2, unitPriceCents: 1500, totalCents: 3000, photoUrl: null }, { name: "Fonte 5V", option: null, quantity: 1, unitPriceCents: 1975, totalCents: 1975, photoUrl: null }] };
  add("dono/venda", saleNoticeEmail(sale, internal));
  add("dono/venda-retirada-expressa", saleNoticeEmail({ ...sale, pickupWhen: "a partir de 14h40" }, internal));
  add("dono/venda-parceiro", partnerSaleNoticeEmail({ partnerName: "Loja Parceira", number: "1042", subtotalCents: 5475, discountCents: 500, partnerDiscount: true, shippingCents: 0, totalCents: 4975, itemCount: 3, adminUrl }, internal));
  add("dono/orcamento-produtos", quoteRequestNoticeEmail({ kind: "products", number: "77", adminUrl, items: [{ name: "Placa P39", quantity: 2 }, { name: null, quantity: 1 }], issueGroups: [], photos: 0 }, internal));
  add("dono/orcamento-manutencao", quoteRequestNoticeEmail({ kind: "maintenance", number: "78", adminUrl, items: [{ name: null, quantity: 1 }], issueGroups: ["Não liga"], photos: 2 }, internal));
  add("dono/duvida-produto", productDoubtNoticeEmail({ caseNumber: "9", productName: "Placa P39", sku: "P39", adminUrl }, internal));
  add("dono/pergunta-produto", productQuestionNoticeEmail({ productName: "Placa P39", sku: "P39", adminUrl }, internal));
  const ml = { orderNumbers: ["2000001"], packId: null, soldAt: new Date("2026-11-10T15:00:00Z"), buyerNickname: "COMPRADOR1", shipping: "Full", panelUrl: `${SITE}/admin/mercado-livre`,
    items: [{ title: "Placa P39", quantity: 1, unitPriceCents: 1500, totalCents: 1500, storeSku: "P39" }], totalCents: 1500 };
  add("dono/ml-venda", mlSaleNoticeEmail(ml, internal));
  add("dono/ml-venda-incompleta", mlSaleNoticeEmail({ ...ml, incomplete: true, totalCents: null, packId: "P1", orderNumbers: ["2000001", "2000002"] }, internal));
  add("dono/ml-cancelada", mlSaleCancelledNoticeEmail({ orderNumbers: ["2000001"], packId: null, panelUrl: `${SITE}/admin/mercado-livre` }, internal));
  add("dono/ml-cancelada-carrinho", mlSaleCancelledNoticeEmail({ orderNumbers: ["2000001"], packId: "P1", panelUrl: `${SITE}/admin/mercado-livre`, remaining: ["2000002"] }, internal));
  for (const k of ["deletion_blocked", "deletion_held", "email_change_contested", "email_change_reverted"] as const) add(`dono/privacidade/${k}`, privacyOwnerNoticeEmail(k, internal));
  for (const [t, id] of [["product_question_answered", "publicada"], ["product_question_rejected", "rejeitada"]] as const) {
    const r = await renderQuestionNotice(t, id);
    if ("error" in r) throw new Error(`aviso de pergunta ${t}: ${r.error}`);
    add(`pergunta/${t}`, r.mail);
  }
  return m;
}

describe("foto dourada dos e-mails (a marca escrita por `brand` não muda nenhum byte)", () => {
  it("assunto, texto, HTML e chave de idempotência iguais à foto guardada", async () => {
    const all = await renderAll();
    const names = Object.keys(all).sort();
    if (process.env.EMAIL_GOLDEN_DUMP) writeFileSync(process.env.EMAIL_GOLDEN_DUMP, JSON.stringify(Object.fromEntries(names.map((k) => [k, all[k]])), null, 1));
    const now: Golden = {};
    for (const k of names) { const e = all[k]!; now[k] = { subject: e.subject, text: sha(e.text), html: sha(e.html), key: deliveryIdempotencyKey("order:abc:payment_approved", { to: "ana@exemplo.com", subject: e.subject, text: e.text, html: e.html, headers: e.headers }) }; }
    const file = path.join(__dirname, "email-golden.json");
    if (process.env.EMAIL_GOLDEN_UPDATE) { writeFileSync(file, JSON.stringify(now, null, 1) + "\n"); return; }
    const before = JSON.parse(readFileSync(file, "utf8")) as Golden;
    expect(Object.keys(now), "modelos de e-mail a mais ou a menos que na foto").toEqual(Object.keys(before));
    for (const k of names) {
      expect(now[k]!.subject, `${k}: assunto`).toBe(before[k]!.subject);
      expect(now[k]!.text, `${k}: texto simples`).toBe(before[k]!.text);
      expect(now[k]!.html, `${k}: HTML`).toBe(before[k]!.html);
      expect(now[k]!.key, `${k}: chave de idempotência`).toBe(before[k]!.key);
    }
  });
  it("a chave segue o conteúdo: mesmo e-mail, mesma chave; um byte a mais, chave nova", () => {
    const m = { to: "ana@exemplo.com", subject: "Pedido 1042 recebido", text: "Olá", html: "<p>Olá</p>" };
    expect(deliveryIdempotencyKey("order:abc:order_placed", m)).toBe(deliveryIdempotencyKey("order:abc:order_placed", { ...m }));
    expect(deliveryIdempotencyKey("order:abc:order_placed", { ...m, text: "Olá." })).not.toBe(deliveryIdempotencyKey("order:abc:order_placed", m));
  });
});

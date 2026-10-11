// Fixture SÓ para capturas do B-10 (banco de TESTE, e-mail na caixa de saída local). Usa os SERVIÇOS reais (o e-mail
// capturado é o que o sistema manda). Uso: tsx <arquivo> ready <email> <nome> <telefone> | resend <quoteId> | fail <quoteId>
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import * as Q from "@/modules/quotes/quotes.service";

async function adminUser() {
  const u = await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" }, select: { id: true, email: true, name: true } });
  return { id: u.id, email: u.email, name: u.name, roles: ["admin"], permissions: [...roles.admin] } as Parameters<typeof Q.changeQuoteStatus>[0];
}

async function main() {
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  if (process.env.EMAIL_TRANSPORT !== "outbox") throw new Error("só com a caixa de saída local");
  const [mode, ...a] = process.argv.slice(2);
  const admin = await adminUser();
  if (mode === "ready") {
    const offer = await db.productOffer.findFirstOrThrow({ where: { isActive: true, product: { status: "active", sku: "PIX-P39-OUT" } }, select: { id: true } });
    const r = await Q.requestQuote({ name: a[1]!, email: a[0]!, phone: a[2]!, items: [{ offerId: offer.id, quantity: 2 }] });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
    await Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 2500, validUntil: new Date(Date.now() + 7 * 86_400_000) });
    const out = await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    console.log(JSON.stringify({ id: r.quoteId, number: r.quoteNumber, notice: "notice" in out ? out.notice : null }));
  } else if (mode === "resend") {
    await Q.changeQuoteStatus(admin, a[0]!, "expired");
    await Q.changeQuoteStatus(admin, a[0]!, "in_progress");
    const out = await Q.changeQuoteStatus(admin, a[0]!, "sent");
    console.log(JSON.stringify({ ok: true, notice: "notice" in out ? out.notice : null }));
  } else if (mode === "fail") {
    // mostra no painel o estado de FALHA do aviso (o provedor real fora não é simulável no servidor de teste)
    const { sentAt } = await db.quote.findUniqueOrThrow({ where: { id: a[0]! }, select: { sentAt: true } });
    const iso = sentAt!.toISOString();
    // a auditoria é só de inclusão: a linha de falha mais NOVA é a que o painel lê para este envio
    await db.auditLog.create({ data: { actorType: "system", action: "email.failed", entityType: "quote", entityId: a[0]!, after: { kind: "quote_notice.ready", sentAt: iso, error: "provedor fora (captura)" } } });
    console.log(JSON.stringify({ ok: true }));
  } else throw new Error("modo: ready | resend | fail");
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

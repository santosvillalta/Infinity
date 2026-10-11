/**
 * SEC-01 — apoio do E2E de acesso a orçamento. SÓ banco `_test`, nunca produção.
 * `send <número>`: põe preço nos itens e frete 0 e marca o orçamento como ENVIADO (validade futura) — o que o atendimento faria no
 * painel — para o cliente poder aceitar/recusar. `state <número>`: imprime o estado e quantas respostas foram auditadas.
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";

async function main() {
  assertNotProduction("scripts/e2e/quote-access-fixture.ts");
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  const [mode, numero] = process.argv.slice(2);
  if (!numero || !/^\d+$/.test(numero)) throw new Error("uso: send|state <número>");
  const q = await db.quote.findUniqueOrThrow({ where: { number: BigInt(numero) }, include: { items: true } });
  if (mode === "send") {
    for (const i of q.items) await db.quoteItem.update({ where: { id: i.id }, data: { unitPriceCents: 1000, totalCents: 1000 * i.quantity } });
    const total = q.items.reduce((s, i) => s + 1000 * i.quantity, 0);
    await db.quote.update({ where: { id: q.id }, data: { status: "sent", sentAt: new Date(), totalCents: total, shippingCents: 0, validUntil: new Date(Date.now() + 5 * 86_400_000) } });   // R-73(e): enviado sempre com frete
  } else if (mode !== "state") throw new Error("modo inválido");
  const [cur, accepted, rejected] = await Promise.all([
    db.quote.findUniqueOrThrow({ where: { id: q.id }, select: { status: true } }),
    db.auditLog.count({ where: { entityType: "quote", entityId: q.id, action: "quote.status.accepted" } }),
    db.auditLog.count({ where: { entityType: "quote", entityId: q.id, action: "quote.status.rejected" } }),
  ]);
  console.log(JSON.stringify({ status: cur.status, accepted, rejected }));
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e instanceof Error ? e.message : e); await db.$disconnect(); process.exit(1); });

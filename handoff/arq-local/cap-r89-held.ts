// Fixture SÓ para capturas do R-89 (banco de TESTE): grava uma cobrança RETIDA pela conferência (saldo em conta, K8) na sessão
// mais recente do pedido — o que a descoberta faria com uma cobrança `account_money` aprovada. Uso: tsx <arquivo> <orderId>
import { db } from "@/lib/db";

async function main() {
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  const orderId = process.argv[2]!;
  const s = await db.checkoutSession.findFirstOrThrow({ where: { orderId }, orderBy: { createdAt: "desc" }, select: { id: true, externalReference: true, amountCents: true } });
  await db.checkoutChargeObservation.create({ data: {
    externalId: `89${Date.now()}`, sessionId: s.id, orderId, paymentId: null, verdict: "held_method", verdictDetail: "account_money",
    providerStatus: "approved", statusDetail: "accredited", externalReference: s.externalReference, currencyId: "BRL", amountCents: s.amountCents,
    paymentTypeId: "account_money", paymentMethodId: "account_money", firstSource: "capture", lastSource: "capture",
  } });
  console.log(JSON.stringify({ ok: true }));
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

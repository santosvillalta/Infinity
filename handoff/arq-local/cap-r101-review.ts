// Fixture SÓ para capturas da revisão do PR #53 (banco de TESTE). Uso: tsx <arquivo> <modo> <orderId>
//   dispute      → a cobrança LIGADA do pedido passa a ter disputa aberta (o que a observação faria com uma contestação)
//   held-amount  → grava na sessão mais recente uma cobrança RETIDA por valor (parcelado com juros, K7)
import { db } from "@/lib/db";

async function main() {
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  const [mode, orderId] = process.argv.slice(2) as [string, string];
  if (mode === "dispute") {
    const n = await db.checkoutChargeObservation.updateMany({ where: { orderId, verdict: "linked" }, data: { disputeOpen: true, disputeKind: "in_mediation", disputeOpenedAt: new Date() } });
    if (n.count !== 1) throw new Error(`esperava 1 cobrança ligada, achei ${n.count}`);
  } else if (mode === "held-amount") {
    const s = await db.checkoutSession.findFirstOrThrow({ where: { orderId }, orderBy: { createdAt: "desc" }, select: { id: true, externalReference: true, amountCents: true } });
    const amount = Math.round(s.amountCents * 1.075);
    await db.checkoutChargeObservation.create({ data: {
      externalId: `101${Date.now()}`, sessionId: s.id, orderId, paymentId: null, verdict: "held_amount", verdictDetail: `${amount} ≠ ${s.amountCents}`,
      providerStatus: "approved", statusDetail: "accredited", externalReference: s.externalReference, currencyId: "BRL", amountCents: amount,
      paymentTypeId: "credit_card", paymentMethodId: "visa", installments: 3, firstSource: "capture", lastSource: "capture",
    } });
  } else throw new Error("modo: dispute | held-amount");
  console.log(JSON.stringify({ ok: true }));
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

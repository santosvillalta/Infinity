// Fixture SÓ para capturas do R-101 (banco de TESTE): consulta as cobranças da sessão mais recente do pedido (como o job/botão).
import { db } from "@/lib/db";
import { discoverSessionCharges } from "@/modules/payments/checkout-charges.service";

async function main() {
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  const s = await db.checkoutSession.findFirstOrThrow({ where: { orderId: process.argv[2]! }, orderBy: { createdAt: "desc" }, select: { id: true } });
  const r = await discoverSessionCharges(s.id, { trigger: "manual", now: new Date(Date.now() + 10 * 60_000) });
  console.log(JSON.stringify({ ok: true, code: r.code }));
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

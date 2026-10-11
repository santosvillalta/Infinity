// Fixture SÓ para capturas do R-101 (banco de TESTE): a sessão aberta mais recente do pedido passa a "prazo vencido".
// Uso: tsx <arquivo> <orderId>
import { db } from "@/lib/db";

async function main() {
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  const orderId = process.argv[2]!;
  const s = await db.checkoutSession.findFirstOrThrow({ where: { orderId, state: "open" }, orderBy: { createdAt: "desc" }, select: { id: true } });
  await db.checkoutSession.update({ where: { id: s.id }, data: { state: "term_elapsed" } });
  console.log(JSON.stringify({ ok: true }));
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

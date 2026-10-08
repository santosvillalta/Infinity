/**
 * Apoio do E2E do pedido de orçamento guiado. SÓ banco `_test`, nunca produção. Somente leitura.
 * `count <e-mail>`: quantos orçamentos existem para o e-mail e os itens, CEP e observações do mais recente.
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";

async function main() {
  assertNotProduction("scripts/e2e/quote-request-fixture.ts");
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  const [mode, email] = process.argv.slice(2);
  if (mode !== "count" || !email) throw new Error("uso: count <e-mail>");
  const quotes = await db.quote.findMany({ where: { email }, orderBy: { createdAt: "desc" }, include: { items: true } });
  const last = quotes[0];
  console.log(JSON.stringify({ count: quotes.length, items: last?.items.map((i) => ({ description: i.description, quantity: i.quantity, offerId: i.offerId })) ?? [], zip: last?.zip ?? null, message: last?.message ?? null }));
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

/** Dev: cria um orçamento de demonstração para conferir as telas. */
import { db } from "@/lib/db";
import { requestQuote } from "@/modules/quotes/quotes.service";
import { assertNotProduction } from "@/lib/runtime-guard";
async function main() {
  assertNotProduction("scripts/dev/quote-demo.ts");
  const off = await db.productOffer.findFirstOrThrow({ where: { product: { sku: "PIX-P39-OUT" }, packQty: 100 } });
  const r = await requestQuote({ name: "Cliente Demo", email: "demo@exemplo.com", phone: "11999990000", company: "Painéis SP",
    items: [{ offerId: off.id, quantity: 4 }, { description: "Manutenção de 2 módulos", quantity: 2 }], message: "Preciso para a próxima semana." });
  const q = await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } });
  console.log(`${r.quoteId}|${q.number}`);
  await db.$disconnect();
}
main();

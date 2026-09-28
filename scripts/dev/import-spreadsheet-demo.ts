/** Dev: importa as 11 vendas da planilha (fixture) como pedidos do Mercado Livre, para conferir o financeiro. */
import { db } from "@/lib/db";
import { costAt } from "@/modules/costs/costs.service";
import { fromDecimal } from "@/lib/money";
import fixture from "../../tests/fixtures/vendas-2026-09.json";
import { assertNotProduction } from "@/lib/runtime-guard";
async function main() {
  assertNotProduction("scripts/dev/import-spreadsheet-demo.ts");
  const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const byOrder = new Map<string, typeof fixture.rows>();
  for (const r of fixture.rows) { const base = r.line.replace(/-[A-Z]$/, ""); byOrder.set(base, [...(byOrder.get(base) ?? []), r]); }
  for (const [externalOrderId, rows] of byOrder) {
    if (await db.channelOrder.findFirst({ where: { channelId: ml.id, externalOrderId } })) continue;
    const orderedAt = new Date(`${rows[0].date}T12:00:00-03:00`);
    const items = [];
    for (const r of rows) {
      const alias = await db.productAlias.findUniqueOrThrow({ where: { alias: r.sku }, include: { offer: true } });
      const packQty = alias.offer?.packQty ?? 1;
      items.push({ productId: alias.productId!, offerId: alias.offerId, externalSku: r.sku, quantity: r.qty, baseUnits: r.qty * packQty,
        unitPriceCents: fromDecimal(r.unitPrice), marketplaceFeeCents: fromDecimal(r.fee), shippingCostCents: fromDecimal(r.shipping), taxCents: 0,
        unitCostSnapshotCents: await costAt(alias.productId!, orderedAt) });
    }
    await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId, orderedAt, grossCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0), importedFrom: "spreadsheet", items: { create: items } } });
  }
  console.log("importado");
  await db.$disconnect();
}
main();

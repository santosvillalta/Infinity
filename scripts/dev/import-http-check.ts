/** Verificação HTTP-equivalente do fluxo prévia → confirmação usando os serviços reais. */
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { previewMercadoLivreSales, applyMercadoLivreSales, parseSalesCsv } from "@/modules/imports/imports.service";
import { readFileSync } from "node:fs";
import { assertNotProduction } from "@/lib/runtime-guard";
async function main() {
  assertNotProduction("scripts/dev/import-http-check.ts");
  const u = { id: (await db.user.findFirstOrThrow()).id, email: "a", name: "a", roles: ["admin"], permissions: [...roles.admin] } as never;
  const rows = parseSalesCsv(readFileSync("/tmp/vendas.csv", "utf8"));
  const p = await previewMercadoLivreSales(u, "vendas.csv", rows);
  console.log("PREVIA", JSON.stringify(p.counts), "pedidos_antes=", await db.channelOrder.count());
  const r = await applyMercadoLivreSales(u, p.importId);
  console.log("APLICADA criados=", r.created.channelOrders.length, "itens=", r.created.items);
  const p2 = await previewMercadoLivreSales(u, "vendas.csv", rows);
  const r2 = await applyMercadoLivreSales(u, p2.importId);
  console.log("REIMPORT criados=", r2.created.channelOrders.length, "duplicados=", r2.skipped.duplicated.length, "total_pedidos=", await db.channelOrder.count());
  const k = await db.$queryRaw`SELECT revenue_cents, cost_cents, channel_fee_cents, shipping_cost_cents, profit_cents, orders_count, items_count FROM v_weekly_kpis WHERE week_start='2026-09-07' AND channel_code='mercado_livre'`;
  console.log("KPI", JSON.stringify(k, (_, v) => (typeof v === "bigint" ? Number(v) : v)));
  console.log("ID_PREVIA", p2.importId);
  await db.$disconnect();
}
main();

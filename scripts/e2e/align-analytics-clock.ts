/**
 * Fixture de ANALYTICS do E2E (só banco `_test`, nunca produção): alinha as vendas FICTÍCIAS do Mercado Livre criadas
 * pelo teste do importador (`fluxos-criticos` › "importação", linhas 9100000000001/2) para `yearSafeTimestamp(now)` —
 * dentro de "Este ano" e nunca no futuro, em qualquer dia/horário. Só mexe no instante da venda (`ordered_at`) dessas duas
 * vendas de teste; valores, custos e itens gravados pelo importador ficam como estão. Imprime JSON.
 * Uso: `tsx scripts/e2e/align-analytics-clock.ts` (chamado no `beforeAll` dos blocos 23C.1/23C.2).
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";
import { msUntilNextYearSP, YEAR_TURN_GUARD_MS, yearSafeTimestamp } from "./analytics-clock";

export const ANALYTICS_ML_ORDERS = ["9100000000001", "9100000000002"] as const;

async function main() {
  assertNotProduction("scripts/e2e/align-analytics-clock.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  // a menos de 2 min da virada do ano em SP: espera o ano novo (senão o alinhamento e a leitura cairiam em anos diferentes)
  const wait = msUntilNextYearSP(new Date());
  if (wait < YEAR_TURN_GUARD_MS) await new Promise((r) => setTimeout(r, wait + 1_000));
  const orderedAt = yearSafeTimestamp(new Date());
  const r = await db.channelOrder.updateMany({
    where: { externalOrderId: { in: [...ANALYTICS_ML_ORDERS] }, importedFrom: "spreadsheet", channel: { code: "mercado_livre" } },
    data: { orderedAt },
  });
  if (r.count !== ANALYTICS_ML_ORDERS.length) throw new Error(`Esperava ${ANALYTICS_ML_ORDERS.length} vendas fictícias do ML (rode antes o teste do importador); achei ${r.count}.`);
  console.log(JSON.stringify({ orderedAt: orderedAt.toISOString(), count: r.count }));
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

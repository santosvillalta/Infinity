/** `pnpm ops:readiness` — imprime o relatório de prontidão (sem valores de segredo). Sai com 1 se BLOCKED. */
import { db } from "@/lib/db";
import { runReadiness, formatReadiness } from "@/modules/ops/readiness";

async function main() {
  const r = await runReadiness();
  console.log(formatReadiness(r));
  if (process.argv.includes("--json")) console.log(JSON.stringify({ status: r.status, checks: r.checks.map(({ id, status, ref }) => ({ id, status, ref })) }));
  await db.$disconnect();
  process.exit(r.status === "BLOCKED" ? 1 : 0);
}
main().catch(async (e) => { console.error("readiness falhou:", (e as Error).message); await db.$disconnect(); process.exit(2); });

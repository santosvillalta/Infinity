/**
 * B1 (R-02) — fixture do E2E: "envelhece" a reautenticação das sessões abertas de uma conta (10 min atrás), para o spec provar
 * que a ação crítica volta a pedir o código sem esperar 5 minutos de verdade. Só bancos `_test` (guarda de produção).
 * Uso: tsx scripts/e2e/age-step-up.ts <e-mail>
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";

async function main() {
  assertNotProduction("scripts/e2e/age-step-up.ts");
  const email = process.argv[2];
  const u = await db.user.findUniqueOrThrow({ where: { email } });
  const r = await db.adminSession.updateMany({ where: { userId: u.id, revokedAt: null }, data: { stepUpAt: new Date(Date.now() - 10 * 60_000) } });
  console.log(JSON.stringify({ sessions: r.count }));
  await db.$disconnect();
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });

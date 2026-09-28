/**
 * Prévia da busca (24B.2.5): volta a demonstração ao estado inicial — desativa (não apaga) o termo "cartão rx"
 * adicionado pelo E2E/checkpoint, pelo próprio serviço (auditado). Só banco `_test`.
 */
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { assertNotProduction } from "@/lib/runtime-guard";
import { deactivateSearchAlias } from "@/modules/search/search-aliases.service";

async function main() {
  assertNotProduction("scripts/e2e/reset-search-demo.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  const admin = { id: (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id, email: "", name: "", roles: ["admin"], permissions: [...roles.admin] } as never;
  for (const a of await db.searchAlias.findMany({ where: { termNormalized: "cartao rx", isActive: true } })) {
    await deactivateSearchAlias(admin, { id: a.id, reason: "reset da demonstração da prévia" });
    console.log(`desativado: ${a.term}`);
  }
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

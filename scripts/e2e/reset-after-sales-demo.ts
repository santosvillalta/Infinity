/**
 * Prévia do pós-compra (24B.3): devolve os CENÁRIOS FIXOS da Elisa ao estado de demonstração (F recebida, G em análise,
 * D devolução recebida) se um teste/demonstração os mudou. Só banco `_test`; é ajuste de FIXTURE (auditado como tal) —
 * a máquina de estados real não permite voltar de "aprovada", por isso isto não usa o serviço.
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";

async function main() {
  assertNotProduction("scripts/e2e/reset-after-sales-demo.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  const fixos = [{ type: "cancel", reason: "changed_mind", status: "open", details: "Pedido feito em duplicidade (teste)." }, { type: "cancel", reason: "delay", status: "under_review", details: null },
    { type: "return", reason: "incompatible", status: "open", details: "Não serviu no meu módulo (teste)." }];
  for (const f of fixos) {
    const r = await db.afterSalesRequest.findFirst({ where: { customer: { email: "elisa.teste@exemplo.com" }, type: f.type, reason: f.reason, details: f.details }, orderBy: { createdAt: "asc" } });
    if (!r || r.status === f.status) continue;
    await db.afterSalesRequest.update({ where: { id: r.id }, data: { status: f.status, resolvedAt: null, version: { increment: 1 } } });
    await db.auditLog.create({ data: { actorType: "system", action: "fixture.after_sales.reset", entityType: "after_sales_request", entityId: r.id, before: { status: r.status }, after: { status: f.status } } });
    console.log(`cenário restaurado: ${f.type}/${f.reason} ${r.status} → ${f.status}`);
  }
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

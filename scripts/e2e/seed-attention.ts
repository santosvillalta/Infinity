/**
 * Dados de TESTE para o E2E do Centro de Atenção (23D.3): 25 sessões que adicionam o pixel ao carrinho e não compram,
 * e o pixel "publicado" há 70 dias sem vendas. Rodar DEPOIS de scripts/e2e/prepare-db.ts. Bloqueado em produção.
 */
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";

async function main() {
  assertNotProduction("scripts/e2e/seed-attention.ts");
  const p = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  const at = new Date(Date.now() - 2 * 3_600_000);
  const sessions = Array.from({ length: 25 }, () => randomUUID());
  await db.analyticsEvent.createMany({ data: sessions.flatMap((s) => [
    { eventId: randomUUID(), type: "product_view", origin: "browser", sessionId: s, productId: p.id, occurredAt: at },
    { eventId: randomUUID(), type: "add_to_cart", origin: "server", sessionId: s, productId: p.id, occurredAt: at, quantity: 1 },
  ]) });
  const antigo = new Date(Date.now() - 70 * 86_400_000);
  await db.product.update({ where: { id: p.id }, data: { createdAt: antigo } });
  await db.auditLog.updateMany({ where: { entityId: p.id, action: "product.status.changed" }, data: { createdAt: antigo } });
  console.log("dados do centro de atenção prontos");
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

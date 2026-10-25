/**
 * PACOTES DA MANUTENÇÃO — leitura PÚBLICA (página /manutencao e JSON-LD). Só os pacotes ATIVOS, na ordem do painel; sem nada salvo, ou
 * salvo estragado, os padrões (`config/maintenance-plans.ts`). Sem preço (sob consulta).
 */
import { db } from "@/lib/db";
import { MAINTENANCE_PLANS_SETTING } from "@config/maintenance-plans";
import { resolveMaintenancePlans } from "./maintenance-plans.model";

export async function getPublicMaintenancePlans() {
  const row = await db.setting.findUnique({ where: { key: MAINTENANCE_PLANS_SETTING }, select: { value: true } });
  const { doc } = resolveMaintenancePlans(row?.value);
  return { ...doc, plans: doc.plans.filter((p) => p.active) };
}

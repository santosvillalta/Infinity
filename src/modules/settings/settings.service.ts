import { db } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { NotFoundError } from "@/lib/errors";

/** Leitura tipada de configuração comercial (tabela settings). Segredos nunca ficam aqui. */
export async function getSetting<T = unknown>(key: string, fallback: T): Promise<T> {
  const s = await db.setting.findUnique({ where: { key } });
  return s ? (s.value as T) : fallback;
}
export async function getNumberSetting(key: string, fallback: number) {
  const v = await getSetting<unknown>(key, fallback);
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}
/** Alíquota de imposto sobre faturamento (%). Configurável — MEI/0% é só o valor atual da planilha. */
export const getTaxRatePercent = () => getNumberSetting("finance.tax_rate", 0);
export const getMinMarginPercent = () => getNumberSetting("pricing.min_margin_percent", 10);

export async function updateSetting(user: SessionUser, key: string, value: unknown) {
  requirePermission(user, "settings.write");
  const before = await db.setting.findUnique({ where: { key } });
  if (!before) throw new NotFoundError(`Configuração ${key}`);
  return db.$transaction(async (tx) => {
    const s = await tx.setting.update({ where: { key }, data: { value: value as never, updatedById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "setting.updated", entityType: "setting", entityId: key, before: { value: before.value }, after: { value } }, tx);
    return s;
  });
}

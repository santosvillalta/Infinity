import { db, type Db, type Prisma } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { NotFoundError } from "@/lib/errors";

/** Leitura tipada de configuração comercial (tabela settings). Segredos nunca ficam aqui. `client`: quem está numa transação passa a dela (R-230). */
export async function getSetting<T = unknown>(key: string, fallback: T, client: Db | Prisma.TransactionClient = db): Promise<T> {
  const s = await client.setting.findUnique({ where: { key } });
  return s ? (s.value as T) : fallback;
}
export async function getNumberSetting(key: string, fallback: number, client: Db | Prisma.TransactionClient = db) {
  const v = await getSetting<unknown>(key, fallback, client);
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}
/** Alíquota de imposto sobre faturamento (%). Configurável — MEI/0% é só o valor atual da planilha. */
export const getTaxRatePercent = () => getNumberSetting("finance.tax_rate", 0);
export const getMinMarginPercent = () => getNumberSetting("pricing.min_margin_percent", 10);

/** `tx`: grava dentro da transação de quem chama (várias gravações que valem juntas ou nenhuma — B-1 da revisão do #208). */
export async function updateSetting(user: SessionUser, key: string, value: unknown, tx?: Prisma.TransactionClient) {
  requirePermission(user, "settings.write");
  const run = async (t: Prisma.TransactionClient) => {
    const before = await t.setting.findUnique({ where: { key } });
    if (!before) throw new NotFoundError(`Configuração ${key}`);
    const s = await t.setting.update({ where: { key }, data: { value: value as never, updatedById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "setting.updated", entityType: "setting", entityId: key, before: { value: before.value }, after: { value } }, t);
    return s;
  };
  return tx ? run(tx) : db.$transaction(run);
}

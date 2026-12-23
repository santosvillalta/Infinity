/**
 * PACOTES DA MANUTENÇÃO — painel (Páginas do site › Pacotes de manutenção). Pedido do dono (24/10): "deixa essa parte dos pacotes de
 * manutenção de uma forma que dê para mim mudar os itens e o que vai ter". Desenho: docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §11.
 *  - um documento só na configuração `maintenance.plans` (sem migration, sem seed): enquanto o dono não salva, valem os padrões;
 *  - `settings.write` (só o Administrador) checada AQUI; a ação pede o código do aplicativo (texto que vira compromisso na loja, como a
 *    política — `store.maintenance_plans`); auditoria com o antes e o depois;
 *  - duas abas: quem salva manda a data da versão que abriu; se mudou no meio, recusa (nada é sobrescrito).
 */
import { db } from "@/lib/db";
import { ConflictError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { MAINTENANCE_PLANS_SETTING as KEY } from "@config/maintenance-plans";
import { parseMaintenancePlans, resolveMaintenancePlans } from "./maintenance-plans.model";

export async function getMaintenancePlansForAdmin(user: SessionUser) {
  requirePermission(user, "settings.write");
  const row = await db.setting.findUnique({ where: { key: KEY }, select: { value: true, updatedAt: true } });
  return { ...resolveMaintenancePlans(row?.value), version: row?.updatedAt.toISOString() ?? "" };
}

/** `version` = a data da versão que a tela abriu ("" = ainda nos padrões). */
export async function saveMaintenancePlans(user: SessionUser, input: unknown, version: string) {
  requirePermission(user, "settings.write");
  const doc = parseMaintenancePlans(input);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KEY}))`;          // a linha pode ainda não existir
    const row = await tx.setting.findUnique({ where: { key: KEY }, select: { value: true, updatedAt: true } });
    if ((row?.updatedAt.toISOString() ?? "") !== version)
      throw new ConflictError("Os pacotes foram alterados em outra aba ou por outra pessoa. Recarregue a página para ver a versão atual.");
    const saved = await tx.setting.upsert({ where: { key: KEY }, update: { value: doc, updatedById: user.id },
      create: { key: KEY, value: doc, type: "json", group: "maintenance", label: "Pacotes de manutenção", updatedById: user.id,
        description: "Pacotes da manutenção preventiva mostrados em /manutencao (editados no painel)." }, select: { updatedAt: true } });
    await audit({ actorType: "user", actorId: user.id, action: "maintenance.plans.update", entityType: "setting", entityId: KEY,
      before: { value: row?.value ?? "padrão" }, after: { value: doc } }, tx);
    return { version: saved.updatedAt.toISOString() };
  });
}

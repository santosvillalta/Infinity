/** Pacotes da manutenção (TRABALHOS_E_MANUTENCAO.md §11): só o Administrador salva; padrões sem seed; duas abas; auditoria; a loja só vê ativos. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import { DEFAULT_MAINTENANCE_PLANS, MAINTENANCE_PLANS_SETTING } from "@config/maintenance-plans";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { ConflictError } from "@/lib/errors";
import { getMaintenancePlansForAdmin, saveMaintenancePlans } from "@/modules/maintenance-plans/maintenance-plans.service";
import { getPublicMaintenancePlans } from "@/modules/maintenance-plans/maintenance-plans.public-repo";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000c1", email: "adm@x", name: "Adm", roles: ["admin"], permissions: [...roles.admin] };
const others = (["estoque", "atendimento", "financeiro"] as const).map((r, i) => ({ ...admin, id: `00000000-0000-4000-8000-0000000000c${i + 2}`, roles: [r], permissions: [...roles[r]] }));
const edited = () => { const d = structuredClone(DEFAULT_MAINTENANCE_PLANS); d.plans[0].name = "Básico"; d.plans[2].active = false; return d; };

beforeAll(async () => { await truncateAll(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("pacotes da manutenção", () => {
  it("sem nada salvo: padrões (a prévia aprovada), sem linha no banco", async () => {
    expect(await getMaintenancePlansForAdmin(admin)).toEqual({ doc: DEFAULT_MAINTENANCE_PLANS, isDefault: true, version: "" });
    expect((await getPublicMaintenancePlans()).plans.map((p) => p.name)).toEqual(["Essencial", "Profissional", "Total"]);
    expect(await db.setting.count({ where: { key: MAINTENANCE_PLANS_SETTING } })).toBe(0);
  });

  it("só o Administrador lê e salva no painel", async () => {
    for (const u of others) {
      await expect(getMaintenancePlansForAdmin(u)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(saveMaintenancePlans(u, edited(), "")).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("salva, audita, e a loja passa a mostrar só os ativos", async () => {
    const r = await saveMaintenancePlans(admin, edited(), "");
    expect(r.version).not.toBe("");
    expect((await getPublicMaintenancePlans()).plans.map((p) => p.name)).toEqual(["Básico", "Profissional"]);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "maintenance.plans.update", actorId: admin.id } });
    expect(a.before).toEqual({ value: "padrão" });
  });

  it("duas abas: salvar com a versão antiga não sobrescreve", async () => {
    const { version } = await getMaintenancePlansForAdmin(admin);
    await saveMaintenancePlans(admin, DEFAULT_MAINTENANCE_PLANS, version);
    await expect(saveMaintenancePlans(admin, edited(), version)).rejects.toBeInstanceOf(ConflictError);
    expect((await getMaintenancePlansForAdmin(admin)).doc.plans[0].name).toBe("Essencial");
  });

  it("texto com HTML é recusado sem gravar nada", async () => {
    const { version } = await getMaintenancePlansForAdmin(admin);
    const d = edited(); d.excludes = "<img src=x onerror=alert(1)>";
    await expect(saveMaintenancePlans(admin, d, version)).rejects.toThrow(/Não inclui/);
    expect((await getMaintenancePlansForAdmin(admin)).version).toBe(version);
  });
});

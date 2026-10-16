/**
 * Campo "E-mail para alertas de segurança" da tela Empresa (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §2): serviço próprio do
 * módulo de alertas — `settings.write`, e-mail simples, vazio permitido (cai no e-mail de avisos de venda), auditoria pelo
 * `updateSetting` (por isso a troca do destino também gera o alerta de "dados da Empresa mudaram"), cria a chave se faltar.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { getAlertSettings, updateAlertSettings } from "@/modules/security-alerts/alerts-settings.service";
import { alertKindOf } from "@/modules/security-alerts/alert-rules";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000a1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const KEY = "notifications.alerts_email";

beforeAll(async () => { await truncateAll(); await db.user.create({ data: { id: admin.id, email: "admin@exemplo.com", passwordHash: "x", name: "Admin" } }); }, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });
beforeEach(async () => { await db.setting.deleteMany({ where: { key: KEY } }); await db.auditLog.deleteMany({}); });

describe("tela Empresa — e-mail para alertas de segurança", () => {
  it("só quem tem settings.write lê e grava (atendimento recusado)", async () => {
    await expect(getAlertSettings(atend)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateAlertSettings(atend, { email: "a@exemplo.com" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.setting.findUnique({ where: { key: KEY } })).toBeNull();
  });
  it("banco sem a chave: ler devolve vazio; gravar CRIA a chave, normaliza para minúsculas e audita a mudança (sem o e-mail em claro em log)", async () => {
    expect(await getAlertSettings(admin)).toEqual({ email: "" });
    expect(await updateAlertSettings(admin, { email: "  Dono@Exemplo.COM " })).toEqual({ changed: ["e-mail para alertas de segurança"] });
    expect(await getAlertSettings(admin)).toEqual({ email: "dono@exemplo.com" });
    const a = await db.auditLog.findMany({ where: { action: "setting.updated", entityId: KEY } });
    expect(a).toHaveLength(1);
    expect(a[0]!.actorId).toBe(admin.id);
    expect(alertKindOf("setting.updated", KEY)).toBe("company_change");     // a troca do destino dispara o alerta para o novo e o anterior
  });
  it("repetir o mesmo valor: nada muda, nenhuma auditoria nova; esvaziar volta a 'usar o e-mail de avisos de venda'", async () => {
    await updateAlertSettings(admin, { email: "dono@exemplo.com" });
    expect(await updateAlertSettings(admin, { email: "DONO@exemplo.com" })).toEqual({ changed: [] });
    expect(await db.auditLog.count({ where: { entityId: KEY } })).toBe(1);
    expect(await updateAlertSettings(admin, { email: "" })).toEqual({ changed: ["e-mail para alertas de segurança"] });
    expect(await getAlertSettings(admin)).toEqual({ email: "" });
  });
  it("e-mail inválido é recusado sem gravar: sem @, com espaço, com ?bcc=, com vírgula, grande demais", async () => {
    for (const email of ["sem-arroba", "a b@exemplo.com", "a@exemplo.com?bcc=x@evil.example", "a@exemplo.com,b@evil.example", `${"a".repeat(130)}@exemplo.com`]) {
      await expect(updateAlertSettings(admin, { email }), email).rejects.toThrow();
    }
    expect(await db.setting.findUnique({ where: { key: KEY } })).toBeNull();
    expect(await db.auditLog.count({ where: { entityId: KEY } })).toBe(0);
  });
  it("o marcador '[CONFIGURAR…]' conta como vazio na leitura", async () => {
    await db.setting.create({ data: { key: KEY, value: "[CONFIGURAR_ALERTS_EMAIL]" as never, type: "string", group: "notifications", label: "E-mail para alertas de segurança" } });
    expect(await getAlertSettings(admin)).toEqual({ email: "" });
  });
});

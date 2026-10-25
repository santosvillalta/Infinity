/**
 * Termos de uso (pedido do dono para abrir a loja): `/institucional/termos` lia nenhum campo e ficava "em elaboração". Agora é a 5ª
 * política (`policies.terms_html`), com o MESMO tratamento das outras: texto simples, recusa de `[PREENCHER…]`, limite, auditoria e
 * a prontidão "Políticas publicadas" contando os Termos. Banco de produção NÃO tem a linha (o seed não roda lá): publicar cria.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { getPolicies, updatePolicy } from "@/modules/store-settings/store-settings.service";
import { runReadiness } from "@/modules/ops/readiness";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000007e1", email: "adm@x", name: "Adm", roles: ["admin"], permissions: [...roles.admin] };
const KEY = "policies.terms_html";
const legal = async () => (await runReadiness({ DATABASE_URL: "x", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" })).checks.find((c) => c.id === "LEGAL_POLICIES")!;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.create({ data: { email: "termos-adm@exemplo.com", name: "Adm", passwordHash: "x" } })).id;   // autor das alterações (FK)
  await db.setting.deleteMany({ where: { key: KEY } });                       // como no banco de produção: a linha não existe
  for (const k of ["policies.privacy_html", "policies.returns_html", "policies.shipping_html"]) await updatePolicy(admin, k, `Texto de exemplo de ${k}.`);
}, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); }, 60_000);

describe("Termos de uso — 5ª política", () => {
  it("aparece na tela Políticas, sem texto (pendente), ligada a /institucional/termos", async () => {
    expect((await getPolicies(admin)).find((p) => p.key === KEY)).toMatchObject({ slug: "termos", pending: true, value: "" });
  });
  it("sem Termos publicados, a prontidão 'Políticas publicadas' fica bloqueada e diz o que falta", async () => {
    expect(await legal()).toMatchObject({ status: "BLOCKED", detail: expect.stringContaining("termos de uso") });
  });
  it("recusa [PREENCHER…] sem gravar nada", async () => {
    await expect(updatePolicy(admin, KEY, "Texto com [PREENCHER: nome] no meio.")).rejects.toThrow(/PREENCHER/);
    expect(await db.setting.findUnique({ where: { key: KEY } })).toBeNull();
  });
  it("publicar cria o campo (banco sem a linha), grava texto simples e audita; a prontidão passa", async () => {
    await updatePolicy(admin, KEY, "Termo 1.\n\nTermo 2.");
    expect((await getPolicies(admin)).find((p) => p.key === KEY)).toMatchObject({ pending: false, value: "Termo 1.\n\nTermo 2." });
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: KEY } })).toBe(1);
    expect(await legal()).toMatchObject({ status: "READY" });
  });
  it("apagar o texto volta a pendente (e a prontidão volta a bloquear)", async () => {
    await updatePolicy(admin, KEY, "   ");
    expect((await getPolicies(admin)).find((p) => p.key === KEY)!.pending).toBe(true);
    expect((await legal()).status).toBe("BLOCKED");
  });
});

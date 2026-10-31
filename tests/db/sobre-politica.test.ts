/**
 * "Sobre a empresa" (pedido do dono, 30/10): `/institucional/sobre` mostrava só um aviso fixo. Agora é editável em Painel → Políticas
 * (`policies.about_html`), com o MESMO tratamento dos Termos: texto simples, recusa de `[PREENCHER…]`, limite, auditoria, publicação
 * com confirmação. O banco de produção NÃO tem a linha (o seed não roda lá): a 1ª publicação cria. NÃO entra na prontidão "Políticas
 * publicadas" (não é política legal; a loja já está no ar).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { getPolicies, updatePolicy } from "@/modules/store-settings/store-settings.service";
import { institutionalIndexable } from "@/modules/seo/seo.service";
import { runReadiness } from "@/modules/ops/readiness";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000007e2", email: "adm@x", name: "Adm", roles: ["admin"], permissions: [...roles.admin] };
const KEY = "policies.about_html";
const legal = async () => (await runReadiness({ DATABASE_URL: "x", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" })).checks.find((c) => c.id === "LEGAL_POLICIES")!;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.create({ data: { email: "sobre-adm@exemplo.com", name: "Adm", passwordHash: "x" } })).id;   // autor das alterações (FK)
  await db.setting.deleteMany({ where: { key: KEY } });                       // como no banco de produção: a linha não existe
}, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); }, 60_000);

describe("Sobre a empresa — campo editável em Políticas", () => {
  it("aparece na tela Políticas, sem texto (pendente), ligada a /institucional/sobre; a página não é indexável ainda", async () => {
    expect((await getPolicies(admin)).find((p) => p.key === KEY)).toMatchObject({ slug: "sobre", label: "Sobre a empresa", pending: true, value: "" });
    expect(await institutionalIndexable("sobre")).toBe(false);
  });
  it("recusa [PREENCHER…] sem gravar nada (o rascunho do dono tem um campo a preencher)", async () => {
    await expect(updatePolicy(admin, KEY, "Texto.\n\n[PREENCHER: uma frase sobre o que diferencia a loja]")).rejects.toThrow(/PREENCHER/);
    expect(await db.setting.findUnique({ where: { key: KEY } })).toBeNull();
  });
  it("publicar cria o campo (banco sem a linha), grava texto simples e audita; a página passa a ser indexável", async () => {
    await updatePolicy(admin, KEY, "Sobre 1.\n\nSobre 2.");
    expect((await getPolicies(admin)).find((p) => p.key === KEY)).toMatchObject({ pending: false, value: "Sobre 1.\n\nSobre 2." });
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: KEY } })).toBe(1);
    expect(await institutionalIndexable("sobre")).toBe(true);
  });
  it("apagar o texto volta a pendente e a página volta a noindex", async () => {
    await updatePolicy(admin, KEY, "   ");
    expect((await getPolicies(admin)).find((p) => p.key === KEY)!.pending).toBe(true);
    expect(await institutionalIndexable("sobre")).toBe(false);
  });
  it("fica FORA da prontidão legal: com as 4 políticas legais publicadas e o Sobre pendente, 'Políticas publicadas' está pronta; publicar o Sobre não muda isso", async () => {
    expect((await getPolicies(admin)).map((p) => p.key)).toEqual(expect.arrayContaining(["policies.privacy_html", "policies.returns_html", "policies.shipping_html", "policies.warranty_html", "policies.terms_html", KEY]));
    // sem as 4 legais, bloqueada — e o detalhe nunca cita o Sobre
    expect(await legal()).toMatchObject({ status: "BLOCKED" });
    expect((await legal()).detail).not.toMatch(/sobre/i);
    for (const k of ["policies.privacy_html", "policies.returns_html", "policies.shipping_html", "policies.terms_html"]) await updatePolicy(admin, k, `Texto de exemplo de ${k}.`);
    expect((await getPolicies(admin)).find((p) => p.key === KEY)!.pending).toBe(true);        // Sobre segue pendente
    expect(await legal()).toMatchObject({ status: "READY" });                                   // e a loja não fica bloqueada por ele
    await updatePolicy(admin, KEY, "Sobre publicado.");
    expect(await legal()).toMatchObject({ status: "READY" });
    await updatePolicy(admin, KEY, "   ");
    expect(await legal()).toMatchObject({ status: "READY" });
  });
});

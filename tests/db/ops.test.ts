import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { hash } from "@node-rs/argon2";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { runReadiness, formatReadiness, KNOWN_WEAK_PASSWORDS } from "@/modules/ops/readiness";
import { generateBackupKeyPair } from "@/modules/backup/crypto";
import { assertNotProduction, assertStrongAdminPassword, isProductionRuntime } from "@/lib/runtime-guard";
import { buildSecurityHeaders } from "@config/security-headers";
import { JOBS, runWithLock } from "@/jobs/runner";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setCheckoutProForTests } from "@/modules/payments/checkout-sessions.service";
import { EXTERNAL_CONTRACTS } from "@config/checkout-pro";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000002a2", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
/** Valores sentinela: se aparecerem em qualquer saída, houve vazamento. */
const SEGREDOS = { AUTH_SECRET: "SENTINELA-AUTH-SECRET-0123456789-abcdef", MP_ACCESS_TOKEN: "APP_USR-SENTINELA-TOKEN-999", MP_WEBHOOK_SECRET: "SENTINELA-WEBHOOK-777",
  RESEND_API_KEY: "re_SENTINELA_RESEND_555", APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"), MP_PUBLIC_KEY: "APP_USR-PUB-SENTINELA" };
const ENV_PRODUCAO = { DATABASE_URL: "postgresql://x", NEXT_PUBLIC_SITE_URL: "https://loja.dominio-real.com.br", AUTH_URL: "https://loja.dominio-real.com.br",
  EMAIL_FROM: "Loja <pedidos@dominio-real.com.br>", UPLOAD_DIR: "/data/uploads", CLIENT_IP_SOURCE: "x-real-ip", MP_HOMOLOGATED_AT: "2026-10-15", ...SEGREDOS };

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 22 — readiness", () => {
  it("ambiente atual (dev, sem credenciais nem dados comerciais) é BLOCKED com os bloqueantes certos", async () => {
    const r = await runReadiness({ DATABASE_URL: "postgresql://x", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" });
    expect(r.status).toBe("BLOCKED");
    const bloqueados = r.checks.filter((c) => c.status === "BLOCKED").map((c) => c.id);
    for (const id of ["AUTH_SECRET", "AUTH_URL", "APP_ENCRYPTION_KEY", "SITE_URL", "MP_CREDENTIALS", "MP_WEBHOOK_SECRET", "MP_WEBHOOK_URL", "EMAIL", "CATALOG_READY", "SHIPPING", "LEGAL_COMPANY", "LEGAL_POLICIES", "ADMIN", "PAYMENT_HOMOLOGATION"]) {
      expect(bloqueados, id).toContain(id);
    }
    expect(r.checks.find((c) => c.id === "MIGRATIONS")!.status).toBe("READY");
    expect(r.checks.find((c) => c.id === "ADMIN")!.detail).toMatch(/senha conhecida/);        // admin do seed usa senha de dev
    expect(r.checks.find((c) => c.id === "UNQUOTED")!.status).toBe("READY");                  // allow_unquoted_shipping = false
    expect(formatReadiness(r)).toContain("BLOCKED FOR PRODUCTION");
  });

  it("nunca imprime valor de segredo (relatório, JSON e texto)", async () => {
    const r = await runReadiness(ENV_PRODUCAO);
    const saida = JSON.stringify(r) + formatReadiness(r);
    for (const v of Object.values(SEGREDOS)) expect(saida).not.toContain(v);
    expect(r.checks.find((c) => c.id === "AUTH_SECRET")!.status).toBe("READY");
    expect(r.checks.find((c) => c.id === "MP_WEBHOOK_URL")!.detail).toBe("https://loja.dominio-real.com.br/api/webhooks/mercadopago");
  });

  it("26C.1 (R-01): origem do IP do cliente — sem política ou inválida BLOQUEIA; configurada é só aviso (origin direto não é verificável)", async () => {
    const c = async (e: Record<string, string>) => (await runReadiness({ ...ENV_PRODUCAO, ...e })).checks.find((x) => x.id === "CLIENT_IP_SOURCE")!;
    expect(await c({ CLIENT_IP_SOURCE: "" })).toMatchObject({ status: "BLOCKED", detail: expect.stringMatching(/não configurada/) });
    expect(await c({ CLIENT_IP_SOURCE: "none" })).toMatchObject({ status: "BLOCKED" });
    expect(await c({ CLIENT_IP_SOURCE: "cf-connecting-ip" })).toMatchObject({ status: "BLOCKED", detail: expect.stringMatching(/inválido/) });
    expect(await c({ CLIENT_IP_SOURCE: "x-forwarded-for", TRUSTED_PROXY_HOPS: "9" })).toMatchObject({ status: "BLOCKED" });
    expect(await c({ CLIENT_IP_SOURCE: "x-forwarded-for", TRUSTED_PROXY_HOPS: "2" })).toMatchObject({ status: "WARNING", detail: expect.stringMatching(/2 salto/) });
    expect(await c({ CLIENT_IP_SOURCE: "x-real-ip" })).toMatchObject({ status: "WARNING", detail: expect.stringMatching(/origin sem acesso direto/) });
  });

  it("credencial de TESTE do Mercado Pago, segredo curto e domínio sem HTTPS são bloqueados", async () => {
    const r = await runReadiness({ ...ENV_PRODUCAO, MP_ACCESS_TOKEN: "TEST-123", AUTH_SECRET: "curto", NEXT_PUBLIC_SITE_URL: "http://loja.dominio-real.com.br", APP_ENCRYPTION_KEY: "abc" });
    const s = (id: string) => r.checks.find((c) => c.id === id)!;
    expect(s("MP_CREDENTIALS")).toMatchObject({ status: "BLOCKED", detail: expect.stringMatching(/TESTE/) });
    expect(s("AUTH_SECRET").status).toBe("BLOCKED");
    expect(s("APP_ENCRYPTION_KEY").status).toBe("BLOCKED");
    expect(s("SITE_URL")).toMatchObject({ status: "BLOCKED", detail: "não usa HTTPS" });
  });

  it("com credenciais, domínio, dados legais, catálogo completo, frete, admin forte, backup e alertas declarados, só sobra o FISCAL; com a nota à mão declarada, nenhum bloqueio (R-83)", async () => {
    // dados de TESTE, criados só nesta suíte para provar que o verificador libera quando tudo existe
    const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
    const off = await db.productOffer.findFirstOrThrow({ where: { productId: pix.id, packQty: 100 } });
    await db.product.update({ where: { id: pix.id }, data: { needsReview: false, shortDescription: "descrição de teste" } });
    await setChannelPrice(admin, { channelCode: "site", offerId: off.id, regularPriceCents: 4975 });
    await addImage(admin, pix.id, { url: "/uploads/t.jpg" });
    await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 100 });
    await setProductStatus(admin, pix.id, "active");
    for (const [k, v] of [["store.legal_name", "Razão Social de Teste LTDA"], ["store.cnpj", "00.000.000/0001-00"], ["store.address", "Endereço de teste"], ["store.origin_zip", "01001-000"], ["store.email", "contato@dominio-real.com.br"],
      ["policies.privacy_html", "<p>teste</p>"], ["policies.returns_html", "<p>teste</p>"], ["policies.shipping_html", "<p>teste</p>"], ["policies.terms_html", "<p>teste</p>"],
      ["notifications.alerts_email", "alertas@dominio-real.com.br"]] as const) await updateSetting(admin, k, v);     // A-2 da revisão do #70: sem destino dos alertas a prontidão de produção BLOQUEIA
    await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 30000, priceCents: 2500 }] } } });
    await db.user.updateMany({ data: { passwordHash: await hash("Uma-Senha-Forte-De-Teste-2026!"), email: "dono@dominio-real.com.br" } });
    // B1 (R-02): administrador ativo sem a verificação em duas etapas → ADMIN_MFA BLOQUEADO; com o 2FA ativo (marcado aqui; o fluxo
    // real de ativação está em tests/db/admin-2fa.test.ts) a trava libera
    const semMfa = await runReadiness({ ...ENV_PRODUCAO, NODE_ENV: "production" });
    expect(semMfa.checks.find((c) => c.id === "ADMIN_MFA")).toMatchObject({ status: "BLOCKED", ref: "R-02" });
    await db.user.updateMany({ data: { totpEnabledAt: new Date(), totpSecret: Buffer.from("segredo-cifrado-de-teste") } });
    // produção decidida pelo dono: pagamento SÓ pelo Checkout Pro, ligado em `production` — com a homologação concluída
    // (contratos K1–K8 comprovados e valores observados de K6 registrados por mudança de código revisada), aqui simulada
    setCheckoutProForTests({ contracts: Object.fromEntries(Object.keys(EXTERNAL_CONTRACTS).map((k) => [k, { proven: true }])) as never,
      observed: { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } } });
    // R-04 (backup fora do PC): destino fora do servidor + chave pública + prova recente, e a auditoria do backup do dia (com os
    // arquivos) e da restauração verificada — só a data declarada não basta mais (tests/db/backup-readiness.test.ts)
    const BACKUP_PUB = generateBackupKeyPair().publicKey;
    const BACKUP_KEYID = createHash("sha256").update(Buffer.from(BACKUP_PUB.slice("infbk1pub:".length), "base64url")).digest("hex").slice(0, 16);
    const BACKUP_OK = { BACKUP_TARGET: "s3", BACKUP_PUBLIC_KEY: BACKUP_PUB, BACKUP_PROTECTION_DECLARED_AT: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10), BACKUP_PROTECTION_DECLARED_BY: "Eduardo (dono)",
      // LGPD D-11 (PR-L4): no modo provider, o ciclo de vida do bucket (≤ 12 meses) também declarado
      BACKUP_LIFECYCLE_DECLARED_AT: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10), BACKUP_LIFECYCLE_DECLARED_BY: "Eduardo (dono)", BACKUP_S3_ENDPOINT: "https://s3.exemplo-provedor.com", BACKUP_S3_BUCKET: "infinity-backup",
      BACKUP_S3_ACCESS_KEY: "chave-de-teste", BACKUP_S3_SECRET_KEY: "segredo-de-teste", BACKUP_RESTORE_PROVEN_AT: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10) };
    await db.auditLog.createMany({ data: [{ actorType: "system", action: "backup.offsite.succeeded", entityType: "backup", after: { includesFiles: true, files: 1, keyId: BACKUP_KEYID, sha256: "a".repeat(64) } },
      { actorType: "system", action: "backup.restore.verified", entityType: "backup", after: { files: 1, rows: 100, tables: 80, keyId: BACKUP_KEYID, ibkSha256: "a".repeat(64), backupCreatedAt: new Date().toISOString() } }] });
    // R-83/R-84: runtime de produção declarado e as provas de backup e alertas registradas por data
    const r = await runReadiness({ ...ENV_PRODUCAO, NODE_ENV: "production", ...BACKUP_OK, ALERTS_CONFIGURED_AT: "2026-10-09",
      CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", MP_EXPECTED_ACCOUNT_ID: "123456" })
      .finally(() => setCheckoutProForTests({ contracts: null, observed: null }));
    // sem a declaração da nota emitida à mão (decisão do dono, 15/10 — NF_EMITIDA_A_MAO.md), o FISCAL segura o go-live (R-83)
    expect(r.checks.filter((c) => c.status === "BLOCKED").map((c) => c.id)).toEqual(["FISCAL"]);
    // com a declaração (data + responsável) registrada pelo comando (NF_EMITIDA_A_MAO.md §7), nada mais bloqueia
    const { declareManualInvoice } = await import("@/modules/fiscal/manual-invoice-declaration");
    await declareManualInvoice({ by: "Eduardo (dono)", via: "terminal", now: new Date("2026-10-15T15:00:00Z") });
    setCheckoutProForTests({ contracts: Object.fromEntries(Object.keys(EXTERNAL_CONTRACTS).map((k) => [k, { proven: true }])) as never,
      observed: { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } } });
    const r2 = await runReadiness({ ...ENV_PRODUCAO, NODE_ENV: "production", ...BACKUP_OK, ALERTS_CONFIGURED_AT: "2026-10-09",
      FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-15", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)",
      CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", MP_EXPECTED_ACCOUNT_ID: "123456" })
      .finally(() => setCheckoutProForTests({ contracts: null, observed: null }));
    expect(r2.checks.filter((c) => c.status === "BLOCKED").map((c) => c.id)).toEqual([]);
    expect(r.checks.find((c) => c.id === "RUNTIME")).toMatchObject({ status: "READY" });
    expect(r.checks.find((c) => c.id === "PAYMENT_PATH")).toMatchObject({ status: "READY" });
    expect(r.checks.find((c) => c.id === "CATALOG_READY")).toMatchObject({ status: "READY", detail: expect.stringMatching(/^1 produto/) });
    expect(r.status).toBe("BLOCKED");
    expect(formatReadiness(r)).toContain("BLOCKED FOR PRODUCTION");
  });

  it("allow_unquoted_shipping ligado vira aviso, e admin com senha conhecida volta a bloquear", async () => {
    await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
    expect((await runReadiness(ENV_PRODUCAO)).checks.find((c) => c.id === "UNQUOTED")!.status).toBe("WARNING");
    await updateSetting(admin, "checkout.allow_unquoted_shipping", false);
    await db.user.updateMany({ data: { passwordHash: await hash("admin123") } });
    expect((await runReadiness(ENV_PRODUCAO)).checks.find((c) => c.id === "ADMIN")!.status).toBe("BLOCKED");
    expect(KNOWN_WEAK_PASSWORDS).toContain("dev-only-change-me");
  });

  it("migration não aplicada é detectada", async () => {
    // o banco de teste pode ter sido migrado pelo script psql de sandbox (`_local_migrations`) OU por `prisma migrate deploy`
    // (`_prisma_migrations`, ex.: Windows) — `readiness` lê os dois; o teste tira a migration de TODOS os registros existentes
    const NAME = "20260917180003_checkout_idempotency";
    const [t] = await db.$queryRaw<{ prisma: string | null; local: string | null }[]>`SELECT to_regclass('public._prisma_migrations')::text AS prisma, to_regclass('public._local_migrations')::text AS local`;
    expect(t.prisma || t.local).toBeTruthy();
    if (t.local) await db.$executeRawUnsafe(`DELETE FROM "_local_migrations" WHERE name = '${NAME}'`);
    if (t.prisma) await db.$executeRawUnsafe(`UPDATE "_prisma_migrations" SET rolled_back_at = now() WHERE migration_name = '${NAME}'`);
    try {
      const r = await runReadiness(ENV_PRODUCAO);
      expect(r.checks.find((c) => c.id === "MIGRATIONS")).toMatchObject({ status: "BLOCKED", detail: expect.stringContaining(NAME) });
    } finally {
      if (t.local) await db.$executeRawUnsafe(`INSERT INTO "_local_migrations"(name) VALUES ('${NAME}') ON CONFLICT DO NOTHING`);
      if (t.prisma) await db.$executeRawUnsafe(`UPDATE "_prisma_migrations" SET rolled_back_at = NULL WHERE migration_name = '${NAME}'`);
    }
  });
});

describe("Etapa 22 — guardas de produção", () => {
  it("scripts de demonstração/fixture são bloqueados em produção e liberados em teste/E2E", () => {
    expect(isProductionRuntime({ NODE_ENV: "production" })).toBe(true);
    expect(isProductionRuntime({ NODE_ENV: "production", APP_ENV: "e2e" })).toBe(false);
    expect(isProductionRuntime({ NODE_ENV: "development" })).toBe(false);
    expect(() => assertNotProduction("publish-demo", { NODE_ENV: "production" })).toThrow(/bloqueado em produção/);
    expect(() => assertNotProduction("publish-demo", { NODE_ENV: "production", APP_ENV: "e2e", DATABASE_URL: "postgresql://u:p@localhost:5432/infinity_store_test" })).not.toThrow();
  });

  it("senha fraca/de desenvolvimento do administrador é recusada em produção", () => {
    const prod = { NODE_ENV: "production" };
    for (const p of ["dev-only-change-me", "admin123", "curta", "somenteletrasminusculas"]) expect(() => assertStrongAdminPassword(p, prod)).toThrow(/fraca/);
    expect(() => assertStrongAdminPassword("Uma-Senha-Forte-2026", prod)).not.toThrow();
    expect(() => assertStrongAdminPassword("dev-only-change-me", { NODE_ENV: "development" })).not.toThrow();
  });

  it("o seed recusa criar administrador com a senha de desenvolvimento quando roda em produção", async () => {
    await db.userRole.deleteMany(); await db.user.deleteMany();
    const antes = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV };
    (process.env as Record<string, string>).NODE_ENV = "production"; delete process.env.APP_ENV;
    try { await expect(runSeed()).rejects.toThrow(/fraca para produção|provisório/); }
    finally { (process.env as Record<string, string | undefined>).NODE_ENV = antes.NODE_ENV; if (antes.APP_ENV) process.env.APP_ENV = antes.APP_ENV; }
    expect(await db.user.count()).toBe(0); // nenhum admin fraco criado
  });

  it("todos os scripts de demonstração chamam a guarda antes de tocar no banco", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const arquivos = [...readdirSync("scripts/dev").filter((f) => f.endsWith(".ts")).map((f) => `scripts/dev/${f}`), "scripts/e2e/prepare-db.ts", "scripts/e2e/seed-attention.ts"];
    for (const f of arquivos) expect(readFileSync(f, "utf8"), f).toMatch(/async function main\(\) \{\n\s+assertNotProduction\(/);
  });
});

describe("Etapa 22 — headers de segurança", () => {
  it("HTTPS: CSP, anti-framing, nosniff, referrer e HSTS; HTTP: sem HSTS", () => {
    const https = Object.fromEntries(buildSecurityHeaders({ siteUrl: "https://loja.dominio-real.com.br", s3PublicUrl: "https://cdn.dominio-real.com.br/x" }).map((h) => [h.key, h.value]));
    expect(https["Strict-Transport-Security"]).toMatch(/max-age=31536000/);
    expect(https["X-Frame-Options"]).toBe("DENY");
    expect(https["X-Content-Type-Options"]).toBe("nosniff");
    expect(https["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    const csp = https["Content-Security-Policy"];
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toMatch(/img-src [^;]*data:/);                      // QR Code do PIX em base64
    expect(csp).toMatch(/img-src [^;]*https:\/\/cdn\.dominio-real\.com\.br/);
    expect(csp).toMatch(/script-src [^;]*https:\/\/sdk\.mercadopago\.com/);
    expect(csp).toMatch(/frame-src [^;]*mercadopago/);
    expect(csp).not.toContain("unsafe-eval");                       // só em desenvolvimento
    expect(csp).toMatch(/(^|; )media-src 'self'(;|$)/);              // vídeos dos Trabalhos: só da própria rota (nunca de fora, nem do S3)
    // painel: + `blob:` do vídeo escolhido no aparelho (capa — TRABALHOS §12, r220 B-2); o resto da CSP é IGUAL ao da loja
    const painel = Object.fromEntries(buildSecurityHeaders({ siteUrl: "https://loja.dominio-real.com.br", s3PublicUrl: "https://cdn.dominio-real.com.br/x", mediaBlob: true }).map((h) => [h.key, h.value]));
    expect(painel["Content-Security-Policy"]).toMatch(/(^|; )media-src 'self' blob:(;|$)/);
    expect(painel["Content-Security-Policy"].replace("media-src 'self' blob:", "media-src 'self'")).toBe(csp);
    const http = Object.fromEntries(buildSecurityHeaders({ siteUrl: "http://localhost:3000" }).map((h) => [h.key, h.value]));
    expect(http["Strict-Transport-Security"]).toBeUndefined();
    expect(http["Content-Security-Policy"]).not.toContain("upgrade-insecure-requests");
  });
});

describe("Etapa 22 — imagens persistentes", () => {
  it("rota /uploads serve imagem do diretório configurado e bloqueia traversal e tipos não permitidos", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "uploads-"));
    process.env.UPLOAD_DIR = dir;
    mkdirSync(path.join(dir, "products", "p1"), { recursive: true });
    writeFileSync(path.join(dir, "products", "p1", "a.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
    writeFileSync(path.join(dir, "segredo.txt"), "nao");
    const envMod = await import("@config/env");
    (envMod.env as { UPLOAD_DIR?: string }).UPLOAD_DIR = dir;
    const { GET } = await import("@/app/uploads/[...path]/route");
    const call = (p: string[]) => GET(new Request("http://x"), { params: Promise.resolve({ path: p }) });
    const ok = await call(["products", "p1", "a.jpg"]);
    expect(ok.status).toBe(200); expect(ok.headers.get("content-type")).toBe("image/jpeg");
    expect((await call(["..", "..", "etc", "passwd"])).status).toBe(404);
    expect((await call(["segredo.txt"])).status).toBe(404);
    expect((await call(["products", "p1", "nao-existe.jpg"])).status).toBe(404);
    expect((await call([".env"])).status).toBe(404);
    const { LocalFileStorage } = await import("@/integrations/storage/local/local-storage");
    const saved = await new LocalFileStorage().put("products/p2/b.png", Buffer.from([1, 2, 3]));
    expect(saved.url).toBe("/uploads/products/p2/b.png");
    expect((await call(["products", "p2", "b.png"])).status).toBe(200); // gravado fora de public/ e servido pela rota
  });
});

describe("Etapa 22 — jobs e health", () => {
  it("jobs cadastrados apontam para funções reais e são idempotentes numa segunda rodada", async () => {
    expect(JOBS.map((j) => j.name)).toEqual(["expire-reservations", "poll-payments", "expire-quotes", "purge-analytics", "observe-attention", "sync-tracking", "retry-notifications", "reconcile-refunds", "checkout-pro", "purge-access-code-failures", "payment-reminders", "security-alerts", "privacy-deletions", "privacy-retention", "review-invites", "shared-cart-cards"]);   // Etapa 25: rastreio · Etapa 26: reenvio de avisos · 26C.3: conciliação de estornos · Checkout Pro: sessões e cobranças · R-88: limpeza das tentativas erradas de código · lembrete de pagamento · R-23: alertas de segurança · R-08 PR-L3: exclusões de conta vencidas · LGPD PR-L4: limpeza por prazo
    for (const job of JOBS) {
      expect((await runWithLock(job)).status).toBe("ok");
      expect((await runWithLock(job)).status).toBe("ok");
    }
  });

  it("duas execuções simultâneas do mesmo job: uma roda, a outra pula (trava no Postgres)", async () => {
    let execucoes = 0;
    const lento = { name: "teste", lockKey: 99_999, everySeconds: 1, run: async () => { execucoes += 1; await new Promise((r) => setTimeout(r, 300)); return execucoes; } };
    const [a, b] = await Promise.all([runWithLock(lento), runWithLock(lento)]);
    expect([a.status, b.status].sort()).toEqual(["ok", "skipped"]);
    expect(execucoes).toBe(1);
  });

  it("health responde ok com banco e não expõe configuração", async () => {
    const { GET } = await import("@/app/api/health/route");
    const res = await GET(new Request("http://127.0.0.1:3000/api/health"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, db: "ok" });
    expect(JSON.stringify(body)).not.toMatch(/DATABASE_URL|postgres|secret|token/i);
  });
});

describe("Etapa 23A — regressão do pacote de exportação", () => {
  it("o ZIP contém todo o código (inclusive pastas chamadas storage/uploads) e nada sensível", async () => {
    const { execFileSync } = await import("node:child_process");
    const { mkdtempSync, existsSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const dir = mkdtempSync(path.join(tmpdir(), "export-"));
    const zip = path.join(dir, "pacote.zip");
    execFileSync("bash", ["scripts/ops/export.sh", zip], { stdio: "pipe", timeout: 180_000 });
    execFileSync("unzip", ["-q", zip, "-d", dir]);
    const raiz = path.join(dir, path.basename(process.cwd()));
    // pastas de código cujo NOME coincide com o de artefatos excluídos — foi assim que o pacote anterior quebrou
    for (const f of ["src/modules/storage/storage.service.ts", "src/modules/storage/ports/file-storage.ts", "src/integrations/storage/local/local-storage.ts",
      "src/integrations/storage/s3/s3-storage.ts", "src/app/uploads/[...path]/route.ts", "package.json", "pnpm-lock.yaml", ".env.example"]) {
      expect(existsSync(path.join(raiz, f)), f).toBe(true);
    }
    for (const f of [".env", "node_modules", ".next", "src/generated", "storage", "backups"]) expect(existsSync(path.join(raiz, f)), f).toBe(false);
  }, 240_000);
});

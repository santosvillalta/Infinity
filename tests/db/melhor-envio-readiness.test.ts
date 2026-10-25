/**
 * Melhor Envio em produção (docs/07-lancamento/GUIA_MELHOR_ENVIO.md): o token do painel de PRODUÇÃO só funciona com
 * `ME_SANDBOX='false'` (o padrão do app é `true`, o ambiente de testes). Antes, a prontidão dizia "Frete cotável: Melhor Envio"
 * READY só com o token, mesmo apontando para o sandbox — a cotação falharia calada e o checkout ficaria só com a retirada.
 * Agora, em runtime de produção: token + sandbox = MELHOR_ENVIO BLOCKED e o Melhor Envio NÃO conta como frete cotável.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { updateSetting } from "@/modules/settings/settings.service";
import { runReadiness } from "@/modules/ops/readiness";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000007", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const PROD = { NODE_ENV: "production", APP_ENV: "", DATABASE_URL: "postgresql://x/y", NEXT_PUBLIC_SITE_URL: "https://loja.dominio-real.com.br",
  AUTH_URL: "https://loja.dominio-real.com.br", AUTH_SECRET: "Segredo-Forte-De-Teste-0123456789-abcdef", APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"), CLIENT_IP_SOURCE: "x-real-ip" };
const DEV = { NODE_ENV: "development", DATABASE_URL: "postgresql://x/y", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" };
const checks = async (env: Record<string, string>) => {
  const r = await runReadiness(env as never);
  return { me: r.checks.find((c) => c.id === "MELHOR_ENVIO")!, ship: r.checks.find((c) => c.id === "SHIPPING")! };
};

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await updateSetting(admin, "store.origin_zip", "01001-000");               // CEP de origem: sem ele nada é cotável
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("prontidão — Melhor Envio em produção", () => {
  it("produção, token e ME_SANDBOX ausente (padrão = sandbox) ⇒ MELHOR_ENVIO BLOCKED e o ME NÃO conta como frete cotável", async () => {
    const { me, ship } = await checks({ ...PROD, ME_CLIENT_SECRET: "token-de-teste" });
    expect(me.status).toBe("BLOCKED");
    expect(me.detail).toContain("ME_SANDBOX");
    expect(ship.status).toBe("BLOCKED");                                     // sem tabela própria nem retirada no seed
    expect(ship.detail).toContain("sandbox");
  });

  it("produção, token e ME_SANDBOX='true' explícito ⇒ BLOCKED do mesmo jeito", async () => {
    const { me, ship } = await checks({ ...PROD, ME_CLIENT_SECRET: "token-de-teste", ME_SANDBOX: "true" });
    expect(me.status).toBe("BLOCKED");
    expect(ship.status).toBe("BLOCKED");
  });

  it("produção, token e ME_SANDBOX='false' ⇒ MELHOR_ENVIO READY e Frete cotável READY pelo Melhor Envio", async () => {
    const { me, ship } = await checks({ ...PROD, ME_CLIENT_SECRET: "token-de-teste", ME_SANDBOX: "false" });
    expect(me.status).toBe("READY");
    expect(ship.status).toBe("READY");
    expect(ship.detail).toContain("Melhor Envio");
  });

  it("ME_SANDBOX diferente do literal 'false' (ex.: 'False') ⇒ a prontidão o trata como sandbox: BLOCKED (na loja real o env.ts nem sobe com esse valor)", async () => {
    const { me } = await checks({ ...PROD, ME_CLIENT_SECRET: "token-de-teste", ME_SANDBOX: "False" });
    expect(me.status).toBe("BLOCKED");
  });

  it("fora de produção (máquina local), sandbox continua só AVISO; sem token, AVISO como antes", async () => {
    expect((await checks({ ...DEV, ME_CLIENT_SECRET: "token-de-teste" })).me.status).toBe("WARNING");
    expect((await checks({ ...PROD })).me.status).toBe("WARNING");
  });
});

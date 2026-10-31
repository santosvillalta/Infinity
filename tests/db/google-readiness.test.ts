/**
 * "Entrar com o Google" (docs/05-seguranca/LOGIN_GOOGLE.md): o adaptador de TESTE (`GOOGLE_OAUTH_MODE=fixture`, identidade
 * fictícia) é acusado pela prontidão como os outros adaptadores de teste — nunca pode estar ligado em produção.
 */
import { afterAll, describe, expect, it } from "vitest";
import { db } from "./setup";
import { runReadiness } from "@/modules/ops/readiness";

const gate = async (e: Record<string, string>) =>
  (await runReadiness({ DATABASE_URL: "postgresql://x", NEXT_PUBLIC_SITE_URL: "http://localhost:3000", ...e } as never)).checks.find((c) => c.id === "TEST_ADAPTERS")!;

afterAll(async () => { await db.$disconnect(); });

describe("prontidão × adaptador de teste do login com o Google", () => {
  it("GOOGLE_OAUTH_MODE=fixture → BLOCKED e citado; real (padrão) → não conta", async () => {
    const f = await gate({ GOOGLE_OAUTH_MODE: "fixture" });
    expect(f.status).toBe("BLOCKED");
    expect(f.detail).toContain("GOOGLE_OAUTH_MODE");
    expect((await gate({ GOOGLE_OAUTH_MODE: "real" })).status).toBe("READY");
  });
});

describe("prontidão × política antes de ligar o Google (B-4 da auditoria de 23/10/2026)", () => {
  const policy = async (value: string | null) => {
    if (value === null) { await db.setting.deleteMany({ where: { key: "policies.privacy_html" } }); return; }
    await db.setting.upsert({ where: { key: "policies.privacy_html" }, update: { value }, create: { key: "policies.privacy_html", value, type: "string", group: "policies", label: "Privacidade" } });
  };
  const google = async (e: Record<string, string>) =>
    (await runReadiness({ DATABASE_URL: "postgresql://x", NEXT_PUBLIC_SITE_URL: "https://loja.exemplo.com.br", ...e } as never)).checks.find((c) => c.id === "GOOGLE_SIGNIN_POLICY");
  afterAll(async () => { await policy(null); });

  it("chave DESLIGADA: o item não bloqueia", async () => {
    await policy(null);
    expect((await google({ CUSTOMER_GOOGLE_SIGNIN: "off" }))?.status ?? "READY").toBe("READY");
  });

  it("chave LIGADA sem a política citar o Google, ou sem https → BLOCKED; com a política e https → READY", async () => {
    await policy(null);
    expect((await google({ CUSTOMER_GOOGLE_SIGNIN: "on" }))?.status).toBe("BLOCKED");
    await policy("Coletamos seu nome e e-mail para entregar o pedido.");
    expect((await google({ CUSTOMER_GOOGLE_SIGNIN: "true" }))?.status).toBe("BLOCKED");
    await policy("Se você entrar com o Google, recebemos do Google o seu e-mail e o seu nome.");
    expect((await google({ CUSTOMER_GOOGLE_SIGNIN: "on" }))?.status).toBe("READY");
    expect((await google({ CUSTOMER_GOOGLE_SIGNIN: "on", NEXT_PUBLIC_SITE_URL: "http://loja.exemplo.com.br" }))?.status).toBe("BLOCKED");
  });

  // 31/10/2026: a política publicada passou a citar o Google DRIVE (cópias de segurança) — a palavra "Google" sozinha não prova
  // que o parágrafo do LOGIN com o Google foi publicado
  it("política que só cita o Google Drive (backup) → BLOCKED; a frase do login com o Google → READY", async () => {
    await policy("As cópias de segurança são criptografadas e guardadas no Google Drive (Google). O Google guarda o arquivo, mas não consegue abri-lo.");
    const d = await google({ CUSTOMER_GOOGLE_SIGNIN: "on" });
    expect(d?.status).toBe("BLOCKED");
    expect(d?.detail).toMatch(/login com o Google/);
    await policy("Login com o Google: se você entrar com o Google, ele confirma o seu e-mail e nos envia esse e-mail e o seu nome.");
    expect((await google({ CUSTOMER_GOOGLE_SIGNIN: "on" }))?.status).toBe("READY");
    await policy("Você pode fazer login com o Google na página Minha conta.");
    expect((await google({ CUSTOMER_GOOGLE_SIGNIN: "on" }))?.status).toBe("READY");
    await policy("<p>Se você entrar com o&nbsp;<strong>Google</strong>, ele confirma o seu e-mail.</p>");   // HTML partindo a frase
    expect((await google({ CUSTOMER_GOOGLE_SIGNIN: "on" }))?.status).toBe("READY");
  });
});

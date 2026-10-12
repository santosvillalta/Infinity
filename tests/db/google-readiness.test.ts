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

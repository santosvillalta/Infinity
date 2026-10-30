/**
 * Arquiteto 13-b — M-1 da revisão do #159 (coordenacao/r159-revisao.md), escrito ANTES da mudança. As duas rotas de envio do painel
 * (foto de produto e mídia de Trabalhos) repetiam, linha a linha, as defesas que vêm ANTES de ler o corpo. Agora há um guarda só
 * (`src/lib/panel-upload-guard.ts`): uma correção futura na origem ou no tamanho vale para as duas. Os testes de cada rota
 * (`arq13-product-photo-route`, `portfolio-upload-route`) continuam provando o comportamento de ponta a ponta.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SessionUser } from "@/modules/auth/rbac";
import { createRateLimiter } from "@/lib/rate-limit";

const { guardPanelUpload } = await import("@/lib/panel-upload-guard");
const HOST = "loja.test";
const user = (permissions: string[] = ["products.write"], id = "00000000-0000-4000-8000-0000000013d1") =>
  ({ id, email: "a@x", name: "a", roles: ["x"], permissions }) as unknown as SessionUser;
const req = (h: { origin?: string | null; length?: string | null; type?: string | null } = {}) => {
  const hd = new Headers({ host: HOST });
  if (h.origin !== null) hd.set("origin", h.origin ?? `http://${HOST}`);
  if (h.length !== null) hd.set("content-length", h.length ?? "1000");
  if (h.type !== null) hd.set("content-type", h.type ?? "multipart/form-data; boundary=x");
  return new Request(`http://${HOST}/api/painel/x`, { method: "POST", headers: hd });
};
const opts = (max = 2) => ({ permission: "products.write" as const, requestMaxBytes: 5000, tooBig: "grande demais", forbidden: "sem permissão",
  limiter: createRateLimiter({ max, windowMs: 60_000 }), rateKey: "teste" });
const status = (r: Response | null) => r?.status ?? 0;

describe("Arq13-b — guarda único das rotas de envio do painel", () => {
  it("origem diferente, ausente, \"null\" ou inválida → 403", () => {
    for (const origin of ["https://ataque.example", null, "null", "::::"]) expect(status(guardPanelUpload(req({ origin }), user(), opts())), String(origin)).toBe(403);
  });
  it("sem Content-Length ou acima do teto → 413 com a mensagem da rota", async () => {
    expect(status(guardPanelUpload(req({ length: null }), user(), opts()))).toBe(413);
    const r = guardPanelUpload(req({ length: "5001" }), user(), opts())!;
    expect(r.status).toBe(413); expect(await r.json()).toEqual({ error: "grande demais" });
  });
  it("sem a permissão → 403 com a mensagem da rota; não é multipart → 415", async () => {
    const r = guardPanelUpload(req(), user(["orders.read"]), opts())!;
    expect(r.status).toBe(403); expect(await r.json()).toEqual({ error: "sem permissão" });
    expect(status(guardPanelUpload(req({ type: "application/json" }), user(), opts()))).toBe(415);
  });
  it("tudo certo → null (a rota segue); acima do limite por pessoa → 429", () => {
    const o = opts(2);
    expect(guardPanelUpload(req(), user(), o)).toBeNull();
    expect(guardPanelUpload(req(), user(), o)).toBeNull();
    expect(status(guardPanelUpload(req(), user(), o))).toBe(429);
  });
  it("respostas nunca vão para cache compartilhado", () => {
    expect(guardPanelUpload(req({ origin: "https://ataque.example" }), user(), opts())!.headers.get("cache-control")).toBe("private, no-store");
  });
  it("as duas rotas usam o guarda e não repetem a checagem de origem nem a de tamanho", () => {
    for (const f of ["src/lib/product-image-upload-route.ts", "src/lib/portfolio-upload-route.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("guardPanelUpload(");
      expect(src, f).not.toMatch(/headers\.get\("origin"\)|headers\.get\("content-length"\)/);
    }
  });
});

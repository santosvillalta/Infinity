/**
 * Regras de cabeçalho do next.config (revisão r220 B-2 — TRABALHOS_E_MANUTENCAO.md §12): toda resposta recebe UMA CSP só; `blob:` em
 * `media-src` só nas páginas do PAINEL (o vídeo escolhido no aparelho, para tirar a capa). Casamento de caminho com o MESMO casador que o
 * Next usa nos `headers()` (`getPathMatch`, modo estrito). A prova no servidor real fica no after.log do Arq 30.
 */
import { describe, expect, it } from "vitest";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import nextConfig from "../../next.config";

type Rule = { source: string; headers: { key: string; value: string }[] };
const cspRulesFor = async (path: string) => ((await nextConfig.headers!()) as Rule[])
  .filter((r) => r.headers.some((h) => h.key === "Content-Security-Policy") && getPathMatch(r.source, { strict: true })(path) !== false)
  .map((r) => r.headers.find((h) => h.key === "Content-Security-Policy")!.value);

describe("next.config: uma CSP por resposta; blob: no media-src só no painel", () => {
  it("loja, API e arquivos: uma CSP, com media-src 'self' (sem blob:)", async () => {
    for (const p of ["/", "/trabalhos", "/manutencao", "/manutencao/trabalhos/painel-x", "/manutencao/trabalhos/midia/abc", "/p/produto", "/checkout",
      "/api/painel/trabalhos/abc/midia", "/adminx", "/administrativo"]) {
      const csp = await cspRulesFor(p);
      expect(csp, p).toHaveLength(1);
      expect(csp[0], p).toMatch(/(^|; )media-src 'self'(;|$)/);
    }
  });
  it("painel: uma CSP, com media-src 'self' blob: (o resto igual ao da loja)", async () => {
    // R-220: a loja ganha os endereços do Google Ads (medição de vendas); o painel NÃO — tirados esses, o resto é igual
    const loja = (await cspRulesFor("/"))[0].split("; ").map((d) => d.split(" ").filter((t) => !/google|doubleclick|googlesyndication/.test(t)).join(" ")).join("; ");
    for (const p of ["/admin", "/admin/trabalhos", "/admin/trabalhos/0b6f1c1e-0000-4000-8000-000000000001", "/admin/trabalhos/tipos"]) {
      const csp = await cspRulesFor(p);
      expect(csp, p).toHaveLength(1);
      expect(csp[0], p).toMatch(/(^|; )media-src 'self' blob:(;|$)/);
      expect(csp[0].replace("media-src 'self' blob:", "media-src 'self'"), p).toBe(loja);
    }
  });
});

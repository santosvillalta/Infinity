/**
 * RG-9 / R-184: as páginas de produto e de categoria seguem o endereço antigo (redirecionamento PERMANENTE) ANTES de dar 404, e só
 * quando a entidade não foi achada pelo endereço pedido. Lê o código (como os testes de tela): a regra em si está em tests/db/arq15-slug-redirect.test.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "");

describe.each([
  ["produto", "src/app/(storefront)/p/[slug]/page.tsx", "product", "/p/"],
  ["categoria", "src/app/(storefront)/c/[slug]/page.tsx", "category", "/c/"],
])("%s", (_nome, file, kind, base) => {
  const src = read(file);
  it("usa o redirecionamento permanente do Next e consulta o endereço antigo antes do 404", () => {
    expect(src).toMatch(/import \{[^}]*permanentRedirect[^}]*\} from "next\/navigation"/);
    expect(src).toContain(`resolveSlugRedirect("${kind}", slug)`);
    expect(src).toContain(`permanentRedirect(\`${base}\${to}`);
    expect(src.indexOf("resolveSlugRedirect(")).toBeLessThan(src.lastIndexOf("notFound();"));         // primeiro tenta o redirecionamento, depois 404
  });
  it("só consulta quando o endereço pedido não achou a entidade (o endereço atual nunca passa pela tabela)", () => {
    expect(src).toMatch(/if \(!(view \|\| !seo|category)\)\s*\{[\s\S]*?resolveSlugRedirect[\s\S]*?notFound\(\);/);
  });
});

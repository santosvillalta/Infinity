import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ISOLAMENTO (Arq 52): o vídeo de produto mora numa tabela à parte e só a galeria da página do produto e o painel o leem. Feed do Google,
 * JSON-LD, metadados/OG, sitemap, vitrines, busca, carrinho, pedidos, checkout e Mercado Livre NÃO podem importar o módulo nem ler a tabela:
 * se um dia alguém ligar isso, este teste quebra e a mudança passa por revisão (Merchant Center, preço e SEO).
 */
const root = path.resolve(__dirname, "../../..");
function walk(dir: string, out: string[] = []) {
  for (const n of readdirSync(dir)) {
    if (n === "generated" || n === "node_modules" || n === "__tests__") continue;
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}
const rel = (p: string) => path.relative(root, p).split(path.sep).join("/");
const ALLOWED = new Set([
  "modules/product-videos/product-video-validate.ts", "modules/product-videos/product-videos.service.ts", "modules/product-videos/product-videos.public-repo.ts",
  "lib/product-video-upload-route.ts", "app/api/painel/produtos/[id]/videos/route.ts", "app/(admin)/admin/produtos/actions.ts",
  "app/(admin)/admin/produtos/video/[videoId]/route.ts", "app/(storefront)/produto-video/[id]/route.ts", "app/(storefront)/p/[slug]/page.tsx",
  "app/(admin)/admin/produtos/[id]/page.tsx", "components/admin/product-videos.tsx", "components/admin/product-video-uploader.tsx",
  // R-227: só a cópia completa que vai à auditoria na exclusão (exige `products.delete`); nada dela sai para a loja
  "modules/products/delete-product.ts",
]);

describe("quem pode ler vídeos de produto", () => {
  const files = walk(root);
  it("só os arquivos da lista importam o módulo `product-videos` ou usam a tabela (`productVideo`/`product_videos`)", () => {
    const users = files.filter((f) => /product-videos|productVideo|product_videos|product-video-upload/.test(readFileSync(f, "utf8"))).map(rel).filter((f) => !ALLOWED.has(f));
    expect(users).toEqual([]);
  });
  it("preço, feed, JSON-LD, SEO, catálogo, busca, carrinho, pedidos e Mercado Livre não aparecem entre quem usa", () => {
    const sensitive = files.map(rel).filter((f) => /^(modules\/(seo|catalog|pricing|cart|orders|checkout|payments|search|inventory|shipping)|integrations\/)/.test(f));
    expect(sensitive.length).toBeGreaterThan(20);
    for (const f of sensitive) expect(readFileSync(path.join(root, f), "utf8"), f).not.toMatch(/product-videos|productVideo|product_videos/);
  });
  it("a página do produto lê os vídeos À PARTE do DTO público e com `.catch` (falha = galeria só com fotos)", () => {
    const page = readFileSync(path.join(root, "app/(storefront)/p/[slug]/page.tsx"), "utf8");
    expect(page).toMatch(/publicProductVideos\(slug\)\.catch\(\(\) => \[\]\)/);
    expect(page).not.toMatch(/productJsonLd\([^)]*videos/);                       // os vídeos não entram no JSON-LD
  });
  it("a rota de envio fica FORA de /admin (o middleware corta o corpo em 10 MB) e a pública não passa por nenhuma permissão do painel", () => {
    expect(ALLOWED.has("app/api/painel/produtos/[id]/videos/route.ts")).toBe(true);
    const pub = readFileSync(path.join(root, "app/(storefront)/produto-video/[id]/route.ts"), "utf8");
    expect(pub).not.toMatch(/currentUser|requirePermission/);
    expect(pub).toContain("readPublicProductVideo");
  });
});

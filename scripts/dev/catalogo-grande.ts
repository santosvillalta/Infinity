/**
 * Dev (R-186/R-187): catálogo grande para MEDIR a vitrine ordenada por preço e a tela Estoque. Só banco local/descartável.
 *   pnpm exec tsx --tsconfig tsconfig.json scripts/dev/catalogo-grande.ts criar 3000   → N produtos "[PERF]" publicados (1–3 ofertas, preço, estoque)
 *   pnpm exec tsx --tsconfig tsconfig.json scripts/dev/catalogo-grande.ts medir        → tempos de catalogListing e listStockOverview
 * Os produtos ficam marcados com SKU `PERF-` e nome "[PERF] …" (placeholder identificado, nunca dado comercial).
 */
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { assertNotProduction } from "@/lib/runtime-guard";
import { catalogListing } from "@/modules/catalog/catalog.service";
import { listStockOverview } from "@/modules/inventory/inventory.service";

async function criar(n: number) {
  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  const category = await db.category.findFirst({ where: { deletedAt: null, isActive: true }, select: { id: true } });
  const start = await db.product.count({ where: { sku: { startsWith: "PERF-" } } });
  for (let base = 0; base < n; base += 500) {
    const products: { id: string; sku: string; name: string; slug: string; status: "active"; needsReview: boolean; categoryId: string | null; stockMin: number }[] = [];
    const offers: { id: string; productId: string; label: string; packQty: number; minQty: number; qtyStep: number; isDefault: boolean; sortOrder: number }[] = [];
    const prices: { channelId: string; productId: string; offerId: string; regularPriceCents: number }[] = [];
    const moves: { productId: string; type: "in_"; quantity: number; note: string }[] = [];
    for (let i = base; i < Math.min(n, base + 500); i++) {
      const k = start + i; const id = randomUUID();
      products.push({ id, sku: `PERF-${k}`, name: `[PERF] Produto de medição ${k}`, slug: `perf-produto-${k}`, status: "active", needsReview: false, categoryId: category?.id ?? null, stockMin: 5 });
      const packs = [1, 10, 100].slice(0, 1 + (k % 3));
      packs.forEach((packQty, j) => {
        const offerId = randomUUID();
        offers.push({ id: offerId, productId: id, label: packQty === 1 ? "Unidade" : `${packQty} unidades`, packQty, minQty: 1, qtyStep: 1, isDefault: j === 0, sortOrder: j });
        prices.push({ channelId: site.id, productId: id, offerId, regularPriceCents: (500 + ((k * 7919) % 50_000)) * packQty });
      });
      if (k % 4 !== 0) moves.push({ productId: id, type: "in_", quantity: (k * 13) % 400, note: "[PERF] estoque de medição" });
    }
    await db.product.createMany({ data: products });
    await db.productOffer.createMany({ data: offers });
    await db.channelPrice.createMany({ data: prices });
    await db.inventoryMovement.createMany({ data: moves });
  }
  console.log("criados", n, "| total PERF:", await db.product.count({ where: { sku: { startsWith: "PERF-" } } }), "| publicados:", await db.product.count({ where: { status: "active", deletedAt: null } }));
}

async function time<T>(label: string, f: () => Promise<T>) {
  const t = performance.now(); const r = await f(); console.log(`${label}: ${Math.round(performance.now() - t)} ms`); return r;
}

async function medir() {
  const admin = { id: (await db.user.findFirstOrThrow()).id, email: "a", name: "a", roles: ["admin"], permissions: [...roles.admin] } as never;
  console.log("publicados:", await db.product.count({ where: { status: "active", deletedAt: null } }), "| total:", await db.product.count({ where: { deletedAt: null } }));
  await catalogListing({});                                                             // aquece
  await time("vitrine destaques p1", () => catalogListing({}));
  const cold = async () => { const m = await import("@/modules/catalog/sort-cache").catch(() => null); m?.clearCatalogSortCache(); };   // R-186: sem cache
  await cold(); await time("vitrine preço crescente p1 (frio)", () => catalogListing({ sort: "price_asc" }));
  await time("vitrine preço crescente p5", () => catalogListing({ sort: "price_asc", page: 5 }));
  await time("vitrine só disponíveis + preço decrescente", () => catalogListing({ onlyAvailable: true, sort: "price_desc" }));
  await time("vitrine faixa R$ 50–200", () => catalogListing({ minCents: 5_000, maxCents: 20_000 }));
  await time("vitrine preço crescente, 10 em paralelo", () => Promise.all(Array.from({ length: 10 }, () => catalogListing({ sort: "price_asc" }))));
  await cold(); await time("vitrine preço crescente, 10 em paralelo (frio)", () => Promise.all(Array.from({ length: 10 }, () => catalogListing({ sort: "price_asc" }))));
  const all = await time("Estoque p1", () => listStockOverview(admin, {}));
  console.log("  linhas:", "rows" in all ? `${all.rows.length} de ${all.total}` : (all as unknown[]).length);
  await time("Estoque só abaixo do mínimo", () => listStockOverview(admin, { lowOnly: true }));
}

async function main() {
  assertNotProduction("scripts/dev/catalogo-grande.ts");
  const [cmd, n] = process.argv.slice(2);
  if (cmd === "criar") await criar(Number(n ?? 3000));
  else await medir();
  await db.$disconnect();
}
main();

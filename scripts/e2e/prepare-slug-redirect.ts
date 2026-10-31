/**
 * Fixture do E2E de endereço antigo (RG-9 / R-184) — só banco `_test`. Troca o slug de produtos PELO serviço (como o painel) para o spec conferir o
 * HTTP real dos redirecionamentos. Imprime JSON na última linha.
 *   --rename    produto da loja (PIX-P39-OUT) ganha um slug novo; produto em RASCUNHO (PCB-P39) também → { oldSlug, newSlug, draftOldSlug }
 *   --restore   devolve o slug original do produto da loja (os outros specs usam o endereço original) → { slug }
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";
import { roles } from "@config/roles";
import { updateProduct } from "@/modules/products/products.service";
import { E2E_STAFF } from "./accounts";

const ORIGINAL = "pixel-led-p3-9-outdoor"; const SKU = "PIX-P39-OUT"; const DRAFT = "PCB-P39"; const NEW = "pixel-led-p3-9-novo-endereco"; const DRAFT_NEW = "pcb-modulo-novo-endereco";

async function main() {
  assertNotProduction("scripts/e2e/prepare-slug-redirect.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  const admin = { id: (await db.user.findFirstOrThrow({ where: { email: E2E_STAFF.admin.email } })).id, email: "", name: "", roles: ["admin"], permissions: [...roles.admin] } as never;
  const shop = await db.product.findUniqueOrThrow({ where: { sku: SKU } });
  if (process.argv.includes("--rename")) {
    const draft = await db.product.findUniqueOrThrow({ where: { sku: DRAFT } });
    if (shop.slug !== ORIGINAL) await updateProduct(admin, shop.id, { slug: ORIGINAL });        // sobra de uma rodada que não restaurou
    await updateProduct(admin, shop.id, { slug: NEW });
    await updateProduct(admin, draft.id, { slug: DRAFT_NEW });
    console.log(JSON.stringify({ oldSlug: ORIGINAL, newSlug: NEW, draftOldSlug: draft.slug }));
  } else if (process.argv.includes("--restore")) {
    if (shop.slug !== ORIGINAL) await updateProduct(admin, shop.id, { slug: ORIGINAL });
    console.log(JSON.stringify({ slug: ORIGINAL }));
  }
}
main().finally(() => db.$disconnect());

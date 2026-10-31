/**
 * Fixture do E2E de endereço antigo (RG-9 / R-184) — só banco `_test`. Troca o slug de produtos PELO serviço (como o painel) para o spec conferir o
 * HTTP real dos redirecionamentos. Imprime JSON na última linha.
 *   --rename    produto da loja (PIX-P39-OUT) ganha um slug novo; produto em RASCUNHO nunca publicado (PIX-P5) também → { oldSlug, newSlug, draftOldSlug }
 *   --restore   devolve o slug original dos DOIS (os outros specs usam o endereço original) → { slug, draftSlug }
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";
import { roles } from "@config/roles";
import { updateProduct } from "@/modules/products/products.service";
import { E2E_STAFF } from "./accounts";

// O rascunho NÃO pode ser um produto que outro spec publica (o PCB-P39 é publicado pela tela no fluxos-criticos, que roda antes na suíte main):
// PIX-P5 é título incompleto e o E2E nunca o publica. A fixture CONFERE o status — se alguém o publicar um dia, falha alto em vez de dar 308 enganoso.
const ORIGINAL = "pixel-led-p3-9-outdoor"; const SKU = "PIX-P39-OUT"; const NEW = "pixel-led-p3-9-novo-endereco";
const DRAFT = "PIX-P5"; const DRAFT_ORIGINAL = "pixel-led-p5"; const DRAFT_NEW = "pixel-led-p5-novo-endereco";

async function main() {
  assertNotProduction("scripts/e2e/prepare-slug-redirect.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  const admin = { id: (await db.user.findFirstOrThrow({ where: { email: E2E_STAFF.admin.email } })).id, email: "", name: "", roles: ["admin"], permissions: [...roles.admin] } as never;
  const shop = await db.product.findUniqueOrThrow({ where: { sku: SKU } });
  if (process.argv.includes("--rename")) {
    const draft = await db.product.findUniqueOrThrow({ where: { sku: DRAFT } });
    if (draft.status !== "draft" || draft.deletedAt) throw new Error(`${DRAFT} precisa estar em rascunho para este teste (status: ${draft.status}) — escolha outro produto nunca publicado.`);
    if (draft.slug !== DRAFT_ORIGINAL) await updateProduct(admin, draft.id, { slug: DRAFT_ORIGINAL });   // sobra de uma rodada que não restaurou
    if (shop.slug !== ORIGINAL) await updateProduct(admin, shop.id, { slug: ORIGINAL });        // sobra de uma rodada que não restaurou
    await updateProduct(admin, shop.id, { slug: NEW });
    await updateProduct(admin, draft.id, { slug: DRAFT_NEW });
    console.log(JSON.stringify({ oldSlug: ORIGINAL, newSlug: NEW, draftOldSlug: DRAFT_ORIGINAL }));
  } else if (process.argv.includes("--restore")) {
    if (shop.slug !== ORIGINAL) await updateProduct(admin, shop.id, { slug: ORIGINAL });
    const draft = await db.product.findUniqueOrThrow({ where: { sku: DRAFT } });
    if (draft.slug !== DRAFT_ORIGINAL) await updateProduct(admin, draft.id, { slug: DRAFT_ORIGINAL });   // devolve os DOIS slugs
    console.log(JSON.stringify({ slug: ORIGINAL, draftSlug: DRAFT_ORIGINAL }));
  }
}
main().finally(() => db.$disconnect());

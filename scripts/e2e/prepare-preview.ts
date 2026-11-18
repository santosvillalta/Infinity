/**
 * Prévia visual do carrinho/checkout (24B.1) — roda DEPOIS de `prepare-db.ts`, só num banco cujo nome termina em `_test`.
 * Acrescenta um 2º produto publicado (oferta unitária, estoque pequeno) para testar carrinho com vários itens e erro de estoque.
 * Dados de TESTE, marcados como tal; nunca no banco de desenvolvimento nem em produção. (PCB-P39 fica de fora: o E2E 23B o publica pela tela.)
 */
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { assertNotProduction } from "@/lib/runtime-guard";

async function main() {
  assertNotProduction("scripts/e2e/prepare-preview.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  const admin = { id: (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id, email: "", name: "", roles: ["admin"], permissions: [...roles.admin] } as never;
  const rcv = await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" }, include: { offers: true } });
  // sem a marca provisória "[CONFIRMAR_MARCA_DH]": a regra de publicação não deixa produto com texto provisório ir para a loja
  await db.product.update({ where: { id: rcv.id }, data: { needsReview: false, brandId: null, shortDescription: "Placa receptora para painéis de LED (dado de teste da prévia)." } });
  for (const o of rcv.offers) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 19750 });
  await updateProduct(admin, rcv.id, { weightGrams: 120, heightMm: 20, widthMm: 90, lengthMm: 140 });
  // idempotente: rodar de novo não soma estoque nem duplica foto
  if (!(await db.inventoryMovement.count({ where: { productId: rcv.id, note: "estoque de teste da prévia" } }))) await recordMovement(admin, { productId: rcv.id, type: "in_", quantity: 8, note: "estoque de teste da prévia" });
  if (!(await db.productImage.count({ where: { productId: rcv.id } }))) await addImage(admin, rcv.id, { url: "/uploads/demo.jpg", alt: "Receiving card (teste)" });
  // ampliar foto (Arq 41): a receptora ganha mais 2 fotos que existem no próprio build (/brand) — o spec não depende de /uploads
  for (const [i, url] of ["/brand/icon-512.png", "/brand/infinity-nome-claro.png"].entries())
    if (!(await db.productImage.count({ where: { productId: rcv.id, url } }))) await addImage(admin, rcv.id, { url, alt: `Receiving card — foto ${i + 2} (teste)` });
  await setProductStatus(admin, rcv.id, "active");
  console.log(`prévia pronta em ${dbName}`);
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

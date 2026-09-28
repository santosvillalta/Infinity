/** Dev: publica um produto de demonstração para conferir a loja localmente. Não roda em produção. */
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { assertNotProduction } from "@/lib/runtime-guard";

async function main() {
  assertNotProduction("scripts/dev/publish-demo.ts");
  const admin = { id: (await db.user.findFirstOrThrow()).id, email: "a", name: "a", roles: ["admin"], permissions: [...roles.admin] } as never;
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  const off = await db.productOffer.findMany({ where: { productId: pix.id } });
  await db.product.update({ where: { id: pix.id }, data: { needsReview: false, shortDescription: "Pixel para reposição em painéis P3.9 outdoor." } });
  for (const o of off) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: o.packQty === 100 ? 4975 : o.packQty === 500 ? 18573 : 34935 });
  await addImage(admin, pix.id, { url: "/uploads/demo.jpg", alt: "Pixel P3.9" });
  await updateProduct(admin, pix.id, { weightGrams: 200, heightMm: 150, widthMm: 100, lengthMm: 50 });
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 5000, note: "estoque de demonstração" });
  await setProductStatus(admin, pix.id, "active");
  console.log("publicado");
  await db.$disconnect();

}
main();

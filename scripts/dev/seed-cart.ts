import { db } from "@/lib/db";
import * as Cart from "@/modules/cart/cart.service";
import { assertNotProduction } from "@/lib/runtime-guard";
async function main() {
  assertNotProduction("scripts/dev/seed-cart.ts");
  const off = await db.productOffer.findFirstOrThrow({ where: { product: { sku: "PIX-P39-OUT" }, packQty: 100 } });
  const off1000 = await db.productOffer.findFirstOrThrow({ where: { product: { sku: "PIX-P39-OUT" }, packQty: 1000 } });
  const token = "demo-cart-token";
  await db.cart.deleteMany({ where: { sessionToken: token } });
  await Cart.addItem(token, null, off.id, 3);
  await Cart.addItem(token, null, off1000.id, 1);
  console.log(token);
  await db.$disconnect();
}
main();

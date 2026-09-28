import { db } from "@/lib/db";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { assertNotProduction } from "@/lib/runtime-guard";
async function main() {
  assertNotProduction("scripts/dev/place-demo-order.ts");
  const r = await placeOrder("demo-cart-token", null, { name: "Cliente Demo", email: "demo@exemplo.com", phone: "11999990000",
    address: { zip: "01001-000", street: "Praça da Sé", number: "1", district: "Sé", city: "São Paulo", state: "SP" } });
  console.log(r.orderId);
  await db.$disconnect();
}
main();

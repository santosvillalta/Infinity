/**
 * Dados da ficha do cliente (R-223, PR B) para o E2E: orçamento, carrinho, atendimento, pergunta, avaliação e troca de UM cliente de
 * exemplo de prepare-customers.ts. O próprio spec cria e APAGA (`remover`), para não mudar o que os outros specs veem. SÓ em banco `_test`.
 */
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";
import * as Cart from "@/modules/cart/cart.service";

const EMAIL = "paineis.modelo@exemplo.test";
const SUBJECT = "Assunto de exemplo (ficha)";
const DIA = 86_400_000;
// o telefone "(00) …" do exemplo não vira link de WhatsApp: a ficha usa um inventado com DDD e `remover` devolve o original
const PHONE = { ficha: "11900000000", original: "00900001222" };
const ago = (d: number) => new Date(Date.now() - d * DIA);

async function remover(customerId: string) {
  await db.customer.update({ where: { id: customerId }, data: { phone: PHONE.original } });
  await db.supportCase.deleteMany({ where: { customerId, subject: SUBJECT } });
  await db.afterSalesRequest.deleteMany({ where: { customerId } });
  await db.productReview.deleteMany({ where: { customerId } });
  await db.productQuestion.deleteMany({ where: { customerId } });
  await db.quote.deleteMany({ where: { customerId } });
  await db.cart.deleteMany({ where: { customerId, items: { some: {} } } });
}

async function criar(customerId: string) {
  const c = await db.customer.update({ where: { id: customerId }, data: { phone: PHONE.ficha } });
  const order = await db.order.findFirstOrThrow({ where: { customerId }, orderBy: { placedAt: "desc" }, include: { items: true } });
  const productId = order.items[0]!.productId;
  const offer = await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId, packQty: 100 } } });
  await db.quote.create({ data: { name: c.name, phone: c.phone ?? "", email: c.email, customerId, createdAt: ago(15), maintenance: { create: { brand: "Marca Exemplo", panelModel: "Modelo P3" } } } });
  await db.supportCase.create({ data: { customerId, category: "delivery", subject: SUBJECT, createdAt: ago(6), waitingSince: ago(6) } });
  await db.productQuestion.create({ data: { productId, customerId, body: "Pergunta de exemplo?", createKey: randomUUID(), createdAt: ago(16), updatedAt: ago(16) } });
  await db.productReview.create({ data: { productId, customerId, rating: 5, displayName: "Cliente", deliveredAt: ago(12), createKey: randomUUID(), createdAt: ago(5), updatedAt: ago(5) } });
  await db.afterSalesRequest.create({ data: { orderId: order.id, customerId, type: "return", reason: "other", createdAt: ago(4) } });
  const cart = await db.cart.create({ data: { customerId, sessionToken: Cart.newCartToken(), expiresAt: ago(-7) } });
  await db.cartItem.create({ data: { cartId: cart.id, productId, offerId: offer.id, quantity: 2 } });
}

async function main() {
  assertNotProduction("scripts/e2e/customer-profile-data.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  const { id } = await db.customer.findUniqueOrThrow({ where: { email: EMAIL }, select: { id: true } });
  await remover(id);
  if (process.argv[2] !== "remover") await criar(id);
  await db.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });

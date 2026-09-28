/**
 * Prévia do PÓS-COMPRA (24B.3) — roda DEPOIS de prepare-db/prepare-preview/prepare-accounts, SÓ em banco `_test`.
 * Cliente FICTÍCIA Elisa (elisa.teste@exemplo.com, senha em accounts.ts) com um pedido por cenário:
 *   A aguardando pagamento · B pago/em preparação · C enviado com rastreio de TESTE · D entregue SEM documento, com devolução
 *   solicitada (H/J) · E entregue COM documento de fixture · F em preparação com cancelamento solicitado (aberto) ·
 *   G pago com cancelamento EM ANÁLISE · I enviado SEM código de rastreio.
 * Pedidos nascem pelo checkout real; estados seguintes ajustados como dado de teste; solicitações pelos SERVIÇOS reais.
 * Idempotente: se a Elisa já existe, nada é recriado. Nenhum dado real.
 */
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { assertNotProduction } from "@/lib/runtime-guard";
import { hashPassword } from "@/lib/password";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { createAfterSalesRequest, changeAfterSalesStatus } from "@/modules/after-sales/after-sales.service";
import { E2E_ACCOUNTS } from "./accounts";
import { fixturePdf } from "./fixture-docs";

const EMAIL = "elisa.teste@exemplo.com";
const ADDR = { zip: "04567-000", street: "Rua de Teste", number: "200", district: "Bairro Teste", city: "São Paulo", state: "SP" };
const DIA = 86_400_000;

async function order(customerId: string, packs: { sku: string; packQty: number; qty: number }[]) {
  const t = Cart.newCartToken();
  for (const p of packs) {
    const product = await db.product.findUniqueOrThrow({ where: { sku: p.sku } });
    const offer = await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: product.id, packQty: p.packQty } } });
    await Cart.addItem(t, null, offer.id, p.qty);
  }
  return (await placeOrder(t, customerId, { name: "Elisa Teste", email: EMAIL, phone: "11900000000", address: ADDR, shippingOptionId: "internal_table:table" })).orderId;
}
async function advance(orderId: string, state: "paid" | "preparing" | "shipped" | "delivered", daysAgo: number, tracking: string | null = null) {
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  const placed = new Date(Date.now() - daysAgo * DIA); const paidAt = new Date(placed.getTime() + 2 * 3_600_000);
  await db.order.update({ where: { id: orderId }, data: { placedAt: placed, status: "paid", paidAt } });
  await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "approved", amountCents: o.totalCents } });
  if (state === "paid") return;
  if (state === "preparing") { await db.order.update({ where: { id: orderId }, data: { status: "preparing" } }); return; }
  const postedAt = new Date(paidAt.getTime() + DIA); const deliveredAt = state === "delivered" ? new Date(postedAt.getTime() + 3 * DIA) : null;
  await db.shipment.create({ data: { orderId, provider: "Transportadora (teste)", serviceName: "Envio padrão (teste)", trackingCode: tracking,
    status: state === "delivered" ? "delivered" : "posted", postedAt, deliveredAt } });
  await db.order.update({ where: { id: orderId }, data: { status: state, shippedAt: postedAt, ...(deliveredAt ? { deliveredAt } : {}) } });
}

async function main() {
  assertNotProduction("scripts/e2e/prepare-after-sales.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  if (await db.customer.findUnique({ where: { email: EMAIL } })) { console.log("cenários de pós-compra já existem — nada a fazer"); return db.$disconnect(); }
  const admin = { id: (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id, email: "", name: "", roles: ["admin"], permissions: [...roles.admin] } as never;
  const elisa = await db.customer.create({ data: { email: EMAIL, name: "Elisa Teste", phone: "11900000000", isGuest: false, emailVerifiedAt: new Date(), passwordHash: await hashPassword(E2E_ACCOUNTS[EMAIL]) } });
  const P = (qty: number, packQty = 500) => [{ sku: "PIX-P39-OUT", packQty, qty }];
  const num = async (id: string) => String((await db.order.findUniqueOrThrow({ where: { id } })).number);

  const A = await order(elisa.id, P(2));                                                  // aguardando pagamento
  const B = await order(elisa.id, P(1, 100)); await advance(B, "preparing", 1);
  const C = await order(elisa.id, [{ sku: "RCV-DH7508", packQty: 1, qty: 1 }]); await advance(C, "shipped", 4, `TESTE${C.slice(0, 6).toUpperCase()}BR`);
  const D = await order(elisa.id, P(1, 1000)); await advance(D, "delivered", 9, `TESTE${D.slice(0, 6).toUpperCase()}BR`);
  const E = await order(elisa.id, [{ sku: "RCV-DH7508", packQty: 1, qty: 2 }]); await advance(E, "delivered", 15, `TESTE${E.slice(0, 6).toUpperCase()}BR`);
  const F = await order(elisa.id, P(1, 100)); await advance(F, "preparing", 2);
  const G = await order(elisa.id, P(3, 100)); await advance(G, "paid", 1);
  const I = await order(elisa.id, P(1, 100)); await advance(I, "shipped", 3, null);   // enviado sem código

  // documento de FIXTURE só no pedido E
  const nE = await num(E);
  const pdf = fixturePdf(`Pedido ${nE} - DANFE de teste`);
  const key = `order-documents/test/${E}/danfe.pdf`;
  await getPrivateFileStorage().put(key, pdf);
  await db.orderDocument.create({ data: { orderId: E, kind: "nfe_danfe", title: "Nota fiscal (TESTE)", number: "000000-TESTE", storageKey: key, contentType: "application/pdf", sizeBytes: pdf.length, source: "test_fixture", issuedAt: new Date(Date.now() - 14 * DIA) } });

  // solicitações pelos serviços reais (mesmas regras do site)
  await createAfterSalesRequest(elisa.id, { orderNumber: await num(F), type: "cancel", reason: "changed_mind", details: "Pedido feito em duplicidade (teste)." });
  const g = await createAfterSalesRequest(elisa.id, { orderNumber: await num(G), type: "cancel", reason: "delay" });
  await changeAfterSalesStatus(admin, { id: g.id, to: "under_review", version: 1, note: "Nota interna de teste: conferir com o financeiro." });
  await createAfterSalesRequest(elisa.id, { orderNumber: await num(D), type: "return", reason: "incompatible", details: "Não serviu no meu módulo (teste)." });

  console.log(`pós-compra pronto em ${dbName}: A=${await num(A)} B=${await num(B)} C=${await num(C)} D=${await num(D)} E=${nE} F=${await num(F)} G=${await num(G)} I=${await num(I)}`);
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

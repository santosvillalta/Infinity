/**
 * Prévia/E2E da área do cliente (24B.2) — roda DEPOIS de prepare-db.ts, SÓ em banco `_test`, nunca em produção.
 * Clientes FICTÍCIOS (@exemplo.com) e pedidos de TESTE em vários estados:
 * Ana, Bruno e Carla entram com as senhas fictícias de `E2E_ACCOUNTS`.
 *   Ana   — conta verificada, sem pedidos
 *   Bruno — conta verificada, 4 pedidos: aguardando pagamento · em preparação · em transporte (rastreio de teste) · entregue
 *           (o entregue tem DANFE/XML de FIXTURE — "sem valor fiscal", visível só fora de produção)
 *   Carla — outra conta com 1 pedido (para testar acesso indevido)
 *   Dora  — conta com 1 pedido ENTREGUE (sem nenhum em andamento: a visão geral mostra o "Último pedido"; e2e de largura da conta, Arq 45)
 *   Diego — pedido de VISITANTE sem conta (para testar o vínculo depois de criar conta)
 * Pedidos nascem pelo checkout real (placeOrder); os estados seguintes são ajustados direto no banco (dado de teste).
 */
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { E2E_ACCOUNTS } from "./accounts";
import { fixturePdf } from "./fixture-docs";
import { assertNotProduction } from "@/lib/runtime-guard";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";

const ADDR = { zip: "04567-000", street: "Rua de Teste", number: "100", district: "Bairro Teste", city: "São Paulo", state: "SP" };
const DIA = 86_400_000;

async function order(email: string, name: string, customerId: string | null, packs: { sku: string; packQty: number; qty: number }[]) {
  const t = Cart.newCartToken();
  for (const p of packs) {
    const product = await db.product.findUniqueOrThrow({ where: { sku: p.sku } });
    const offer = await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: product.id, packQty: p.packQty } } });
    await Cart.addItem(t, null, offer.id, p.qty);
  }
  const r = await placeOrder(t, customerId, { name, email, phone: "11900000000", address: ADDR, shippingOptionId: "internal_table:table" });
  return r.orderId;
}
async function setState(orderId: string, state: "preparing" | "shipped" | "delivered", daysAgo: number) {
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  const placed = new Date(Date.now() - daysAgo * DIA);
  const paidAt = new Date(placed.getTime() + 2 * 3_600_000);
  await db.order.update({ where: { id: orderId }, data: { placedAt: placed, status: "paid", paidAt } });
  await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "approved", amountCents: o.totalCents } });
  if (state === "preparing") { await db.order.update({ where: { id: orderId }, data: { status: "preparing" } }); return; }
  const postedAt = new Date(paidAt.getTime() + DIA);
  await db.shipment.create({ data: { orderId, provider: "Transportadora (teste)", serviceName: "Envio padrão (teste)", trackingCode: `TESTE${orderId.slice(0, 6).toUpperCase()}BR`,
    status: state === "delivered" ? "delivered" : "in_transit", postedAt, deliveredAt: state === "delivered" ? new Date(postedAt.getTime() + 3 * DIA) : null } });
  await db.order.update({ where: { id: orderId }, data: { status: state, shippedAt: postedAt, ...(state === "delivered" ? { deliveredAt: new Date(postedAt.getTime() + 3 * DIA) } : {}) } });
}

async function main() {
  assertNotProduction("scripts/e2e/prepare-accounts.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  if (await db.customer.findUnique({ where: { email: "bruno.teste@exemplo.com" } })) {
    // prévia criada antes das senhas: só completa a senha de teste de quem ainda não tem (nada mais muda)
    for (const [email, password] of Object.entries(E2E_ACCOUNTS))
      await db.customer.updateMany({ where: { email, passwordHash: null }, data: { passwordHash: await hashPassword(password) } });
    console.log("contas de teste já existem — senhas de teste conferidas"); return db.$disconnect();
  }

  const now = new Date();
  const mk = async (email: string, name: string) => db.customer.create({ data: { email, name, phone: "11900000000", isGuest: false, emailVerifiedAt: now,
    passwordHash: await hashPassword(E2E_ACCOUNTS[email as keyof typeof E2E_ACCOUNTS]) } });
  await mk("ana.teste@exemplo.com", "Ana Teste");
  const bruno = await mk("bruno.teste@exemplo.com", "Bruno Teste");
  const carla = await mk("carla.teste@exemplo.com", "Carla Teste");
  const dora = await mk("dora.teste@exemplo.com", "Dora Teste");   // r243 M1: 1 pedido ENTREGUE (nenhum em andamento) → a visão geral mostra o "Último pedido"

  const b1 = await order(bruno.email, bruno.name, bruno.id, [{ sku: "PIX-P39-OUT", packQty: 500, qty: 2 }]);                                   // aguardando pagamento
  await db.order.update({ where: { id: b1 }, data: { placedAt: new Date(Date.now() - 2 * 3_600_000) } });
  const b2 = await order(bruno.email, bruno.name, bruno.id, [{ sku: "RCV-DH7508", packQty: 1, qty: 1 }, { sku: "PIX-P39-OUT", packQty: 100, qty: 3 }]);
  await setState(b2, "preparing", 1);
  const b3 = await order(bruno.email, bruno.name, bruno.id, [{ sku: "PIX-P39-OUT", packQty: 1000, qty: 1 }]);
  await setState(b3, "shipped", 4);
  const b4 = await order(bruno.email, bruno.name, bruno.id, [{ sku: "RCV-DH7508", packQty: 1, qty: 2 }]);
  await setState(b4, "delivered", 12);
  const c1 = await order(carla.email, carla.name, carla.id, [{ sku: "PIX-P39-OUT", packQty: 100, qty: 1 }]);
  await setState(c1, "preparing", 2);
  await order("diego.teste@exemplo.com", "Diego Teste", null, [{ sku: "PIX-P39-OUT", packQty: 100, qty: 2 }]);                               // visitante
  // Dora por ÚLTIMO: não muda o número de nenhum pedido dos cenários anteriores
  // r243 B8: PIX-P39-OUT (50.000 un.), não a receptora RCV-DH7508 (só 8 un. no prepare-preview: com a Dora sobrava 1 de folga)
  const d1 = await order(dora.email, dora.name, dora.id, [{ sku: "PIX-P39-OUT", packQty: 100, qty: 1 }]);
  await setState(d1, "delivered", 20);

  // documento de FIXTURE no pedido entregue do Bruno (armazenamento privado da prévia)
  const store = getPrivateFileStorage(); const n = (await db.order.findUniqueOrThrow({ where: { id: b4 } })).number;
  const pdf = fixturePdf(`Pedido ${n} - DANFE de teste`);
  const xml = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<documentoDeTeste pedido="${n}">Sem valor fiscal. Arquivo apenas para testar a tela.</documentoDeTeste>\n`, "utf8");
  const base = `order-documents/test/${b4}`;
  await store.put(`${base}/danfe.pdf`, pdf); await store.put(`${base}/nfe.xml`, xml);
  const common = { orderId: b4, title: "Nota fiscal (TESTE)", number: "000000-TESTE", source: "test_fixture", issuedAt: new Date(Date.now() - 11 * DIA) };
  await db.orderDocument.createMany({ data: [
    { ...common, kind: "nfe_danfe", storageKey: `${base}/danfe.pdf`, contentType: "application/pdf", sizeBytes: pdf.length },
    { ...common, kind: "nfe_xml", storageKey: `${base}/nfe.xml`, contentType: "application/xml", sizeBytes: xml.length } ] });
  console.log(`contas de teste prontas em ${dbName}`);
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

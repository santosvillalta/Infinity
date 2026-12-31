/**
 * E2E e fotos da tela Clientes (R-223, docs/05-seguranca/R-223_TELA_CLIENTES.md) — roda DEPOIS de prepare-db.ts, SÓ em banco `_test`.
 * Clientes FICTÍCIOS (@exemplo.test, telefones (00) 90000-xxxx) em vários perfis: conta nova e antiga, que entrou ou nunca entrou, sem
 * confirmar o e-mail, empresa, visitante que comprou sem conta, recorrente, sumido, estornado, excluído. Pedidos nascem pelo checkout real
 * (placeOrder); o pagamento e as datas são ajustados direto no banco (dado de teste, como prepare-accounts.ts).
 */
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";

const DIA = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DIA);
type Perfil = { nome: string; empresa?: string; dias: number; conta?: boolean; confirmado?: boolean; entrou?: number | null; cidade?: [string, string];
  pedidos?: { dias: number; packs: number; estado?: "paid" | "refunded" | "cancelled" | "awaiting_payment" }[]; excluido?: boolean };

const PERFIS: Perfil[] = [
  { nome: "Marina Exemplo", dias: 1, entrou: 1 },
  { nome: "Carlos Modelo", dias: 3, entrou: 1, cidade: ["Curitiba", "PR"], pedidos: [{ dias: 2, packs: 1 }] },
  { nome: "Estúdio Fictício", empresa: "Estúdio Fictício Ltda", dias: 5, entrou: 2, cidade: ["Campinas", "SP"], pedidos: [{ dias: 4, packs: 2 }, { dias: 3, packs: 3 }] },
  { nome: "Ana Amostra", dias: 8, conta: false, cidade: ["Belo Horizonte", "MG"], pedidos: [{ dias: 7, packs: 1 }] },
  { nome: "Rafael Teste", dias: 10, confirmado: false, entrou: null },
  { nome: "Bianca Exemplo", dias: 14, entrou: 6, cidade: ["São Paulo", "SP"], pedidos: [{ dias: 13, packs: 2 }, { dias: 7, packs: 4 }] },
  { nome: "Painéis Modelo", empresa: "Painéis Modelo Ltda", dias: 19, entrou: 1, cidade: ["Recife", "PE"], pedidos: [{ dias: 18, packs: 5 }, { dias: 12, packs: 3 }, { dias: 7, packs: 6 }] },
  { nome: "João Amostra", dias: 23, entrou: 5, cidade: ["São Paulo", "SP"], pedidos: [{ dias: 21, packs: 1 }] },
  { nome: "Lívia Teste", dias: 40, entrou: null, cidade: ["Goiânia", "GO"], pedidos: [{ dias: 39, packs: 2, estado: "awaiting_payment" }] },
  { nome: "Pedro Fictício", dias: 52, entrou: 30, cidade: ["Curitiba", "PR"], pedidos: [{ dias: 50, packs: 1 }] },
  { nome: "Eventos Exemplo", empresa: "Eventos Exemplo Ltda", dias: 75, entrou: 9, cidade: ["Goiânia", "GO"], pedidos: [{ dias: 70, packs: 4 }, { dias: 40, packs: 2, estado: "refunded" }] },
  { nome: "Sofia Modelo", dias: 110, entrou: 100, cidade: ["Belo Horizonte", "MG"], pedidos: [{ dias: 108, packs: 3 }] },
  { nome: "Tiago Amostra", dias: 130, conta: false, cidade: ["Recife", "PE"], pedidos: [{ dias: 129, packs: 1, estado: "cancelled" }] },
  { nome: "Helena Teste", dias: 150, entrou: 20, cidade: ["São Paulo", "SP"], pedidos: [{ dias: 140, packs: 2 }, { dias: 95, packs: 1 }] },
  { nome: "Conta Excluída", dias: 60, entrou: 50, excluido: true, pedidos: [{ dias: 55, packs: 1 }] },
];
const email = (p: Perfil) => `${p.nome.normalize("NFD").replace(/[^a-zA-Z ]/g, "").toLowerCase().trim().replace(/ +/g, ".")}@exemplo.test`;

/** Ficha do cliente (R-223, PR B): orçamento, carrinho, atendimento, pergunta, avaliação e troca de UM cliente de exemplo. Roda uma vez só. */
async function ficha() {
  const c = await db.customer.findUniqueOrThrow({ where: { email: email(PERFIS.find((p) => p.nome === "Painéis Modelo")!) } });
  if (await db.supportCase.count({ where: { customerId: c.id } })) return;
  const order = await db.order.findFirstOrThrow({ where: { customerId: c.id }, orderBy: { placedAt: "desc" }, include: { items: true } });
  const productId = order.items[0]!.productId;
  const offer = await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId, packQty: 100 } } });
  const who = { name: c.name, phone: c.phone ?? "", email: c.email };
  await db.quote.create({ data: { ...who, customerId: c.id, createdAt: ago(15), maintenance: { create: { brand: "Marca Exemplo", panelModel: "Modelo P3" } } } });
  await db.supportCase.create({ data: { customerId: c.id, category: "delivery", subject: "Assunto de exemplo", createdAt: ago(6), waitingSince: ago(6) } });
  await db.productQuestion.create({ data: { productId, customerId: c.id, body: "Pergunta de exemplo?", createKey: randomUUID(), createdAt: ago(20), updatedAt: ago(20) } });
  await db.productReview.create({ data: { productId, customerId: c.id, rating: 5, displayName: "Cliente", deliveredAt: ago(12), createKey: randomUUID(), createdAt: ago(5), updatedAt: ago(5) } });
  await db.afterSalesRequest.create({ data: { orderId: order.id, customerId: c.id, type: "return", reason: "other", createdAt: ago(4) } });
  const cart = await db.cart.create({ data: { customerId: c.id, sessionToken: Cart.newCartToken(), expiresAt: ago(-7) } });
  await db.cartItem.create({ data: { cartId: cart.id, productId, offerId: offer.id, quantity: 2 } });
  console.log("dados da ficha de exemplo criados");
}

async function main() {
  assertNotProduction("scripts/e2e/prepare-customers.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  if (await db.customer.findUnique({ where: { email: email(PERFIS[0]!) } })) { console.log("clientes de exemplo já existem"); await ficha(); return db.$disconnect(); }
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  const off = await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix.id, packQty: 100 } } });
  for (const [i, p] of PERFIS.entries()) {
    const conta = p.conta !== false;
    const phone = `0090000${String(1000 + i * 37)}`;
    const c = await db.customer.create({ data: { email: email(p), name: p.nome, phone, isGuest: !conta, companyName: p.empresa ?? null,
      ...(p.empresa ? { document: `000000000001${String(10 + i).padStart(2, "0")}`, documentType: "cnpj" as const } : {}),
      emailVerifiedAt: conta && p.confirmado !== false ? ago(p.dias) : null, createdAt: ago(p.dias) } });
    if (conta && p.entrou != null) await db.customerSession.create({ data: { customerId: c.id, tokenHash: `${String(i).padStart(2, "0")}`.padEnd(64, "e"), createdAt: ago(p.entrou),
      lastSeenAt: ago(p.entrou), expiresAt: ago(p.entrou - 30), revokedAt: ago(p.entrou) } });
    for (const o of p.pedidos ?? []) {
      const t = Cart.newCartToken(); await Cart.addItem(t, null, off.id, o.packs);
      const [city, state] = p.cidade ?? ["São Paulo", "SP"];
      const r = await placeOrder(t, conta ? c.id : null, { name: p.nome, email: email(p), phone, address: { zip: "04567-000", street: "Rua de Exemplo", number: "100", district: "Centro", city, state }, shippingOptionId: "internal_table:table" });
      const placed = ago(o.dias);
      const ord = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
      if (o.estado === "awaiting_payment") { await db.order.update({ where: { id: r.orderId }, data: { placedAt: placed } }); continue; }
      if (o.estado === "cancelled") { await db.order.update({ where: { id: r.orderId }, data: { placedAt: placed, status: "cancelled", cancelledAt: placed } }); continue; }
      await db.order.update({ where: { id: r.orderId }, data: { placedAt: placed, status: o.estado === "refunded" ? "refunded" : "delivered", paidAt: placed, deliveredAt: placed } });
      await db.payment.create({ data: { orderId: r.orderId, gateway: "teste", method: "pix", status: o.estado === "refunded" ? "refunded" : "approved", amountCents: ord.totalCents } });
    }
    if (p.excluido) await db.customer.update({ where: { id: c.id }, data: { deletedAt: new Date(), email: `excluido-${i}@exemplo.test`, name: "Excluído", phone: null } });
  }
  console.log(`${PERFIS.length} clientes de exemplo criados`);
  await ficha();
  await db.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });

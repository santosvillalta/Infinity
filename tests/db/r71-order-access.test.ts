/**
 * R-71 — a página pública de pedido (`/pedido/<uuid>`) e as ações de pagar/verificar aceitavam qualquer UUID presente no
 * cookie `infinity_orders` como prova de posse. O UUID está na própria URL: quem tinha o link montava o cookie e via nome,
 * endereço e pagamento (e podia iniciar uma cobrança). Agora cada entrada do cookie é uma permissão ASSINADA no servidor
 * (HMAC) e com prazo; entrada sem assinatura válida é ignorada (nunca lança).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { customerAccount } from "@config/customer-account";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import { addOwnedOrder, canAccessOrder, ordersCookieOptions, parseOwnedOrders } from "@/modules/orders/order-access";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000f1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const DADOS = { name: "Cliente R71", email: "r71@exemplo.com", phone: "11999993333",
  address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };
const C = customerAccount.orderAccess;
const DAY = 86_400_000;
let off100 = "";

async function pedido() {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
  return placeOrder(t, null, DADOS);
}
/** acesso como as rotas o calculam: cookie cru → ids com permissão válida → canAccessOrder */
const viaCookie = (orderId: string, raw: string | undefined, nowMs?: number) =>
  canAccessOrder(orderId, { ownedOrderIds: parseOwnedOrders(raw, nowMs), customerId: null });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  const pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1000 });
  await setProductStatus(admin, pix, "active");
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-71 — cookie de pedido fabricado não dá acesso", () => {
  it("UUID puro no cookie (o que qualquer um com o link monta) não abre o pedido", async () => {
    const o = await pedido();
    expect(parseOwnedOrders(o.orderId)).toEqual([]);
    expect(await viaCookie(o.orderId, o.orderId)).toBe(false);
    expect(await viaCookie(o.orderId, `${crypto.randomUUID()},${o.orderId}`)).toBe(false);   // formato antigo, vários ids
  });

  it("UUID puro no cookie não permite iniciar cobrança no pedido alheio", async () => {
    const o = await pedido();
    await expect(Pay.payOrderAs({ ownedOrderIds: parseOwnedOrders(o.orderId), customerId: null }, { orderId: o.orderId, method: "pix" }))
      .rejects.toThrow(/não encontrado/i);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(0);
  });

  it("permissão emitida pelo servidor (checkout / código de consulta) abre o pedido", async () => {
    const o = await pedido();
    const raw = addOwnedOrder(undefined, o.orderId);
    expect(parseOwnedOrders(raw)).toEqual([o.orderId]);
    expect(await viaCookie(o.orderId, raw)).toBe(true);
    expect(await viaCookie(o.orderId.toUpperCase(), raw)).toBe(true);                       // a URL aceita maiúsculas
  });

  it("assinatura adulterada, transplantada de outro pedido ou com prazo alterado é ignorada", async () => {
    const a = await pedido(); const b = await pedido();
    const grantA = addOwnedOrder(undefined, a.orderId);
    const [, exp, mac] = grantA.split(".");
    const flipped = mac.slice(0, -1) + (mac.endsWith("A") ? "B" : "A");
    expect(parseOwnedOrders(`${a.orderId}.${exp}.${flipped}`)).toEqual([]);
    expect(await viaCookie(b.orderId, `${b.orderId}.${exp}.${mac}`)).toBe(false);          // assinatura de A com o id de B
    expect(parseOwnedOrders(`${a.orderId}.${Number(exp) + 60}.${mac}`)).toEqual([]);        // prazo esticado sem reassinar
  });

  it("permissão vencida é ignorada; prazo maior que o emitido é recusado", async () => {
    const o = await pedido();
    const now = Date.now();
    const raw = addOwnedOrder(undefined, o.orderId, now);
    expect(parseOwnedOrders(raw, now + C.ttlDays * DAY - 60_000)).toEqual([o.orderId]);
    expect(parseOwnedOrders(raw, now + C.ttlDays * DAY + 1_000)).toEqual([]);
    expect(await viaCookie(o.orderId, raw, now + C.ttlDays * DAY + 1_000)).toBe(false);
    const fromFuture = addOwnedOrder(undefined, o.orderId, now + 10 * DAY);                 // relógio adiantado/forjado
    expect(parseOwnedOrders(fromFuture, now)).toEqual([]);
  });

  it("guarda no máximo `maxOrders`, renova o mesmo pedido sem duplicar e descarta lixo e entradas forjadas", () => {
    const ids = Array.from({ length: C.maxOrders + 3 }, () => crypto.randomUUID());
    let raw: string | undefined = `${crypto.randomUUID()},lixo,,${"x".repeat(50)}`;            // cookie antigo/forjado
    for (const id of ids) raw = addOwnedOrder(raw, id);
    expect(parseOwnedOrders(raw)).toEqual(ids.slice(-C.maxOrders));
    raw = addOwnedOrder(raw, ids[ids.length - 5]);
    const kept = parseOwnedOrders(raw);
    expect(kept).toHaveLength(C.maxOrders);
    expect(kept.at(-1)).toBe(ids[ids.length - 5]);
    expect(new Set(kept).size).toBe(kept.length);
    expect(raw!.length).toBeLessThan(4096);                                                  // cabe num cookie
  });

  it("entrada malformada ou cookie gigante nunca lança", () => {
    for (const raw of [undefined, null, "", ",,,", "a.b.c", "1".repeat(10_000), `${crypto.randomUUID()}.9999999999.${"A".repeat(43)}`])
      expect(parseOwnedOrders(raw)).toEqual([]);
  });

  it("cookie: httpOnly, SameSite=Lax, vida igual ao prazo da permissão", () => {
    expect(ordersCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: C.ttlDays * 86_400 });
  });
});

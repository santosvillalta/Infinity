// Fixture SÓ para capturas do R-103 (banco de TESTE): o pedido (feito pela tela) fica PAGO e ENVIADO (a caminho, não entregue).
// Uso: pnpm tsx --tsconfig tsconfig.json <arquivo> <orderId>
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { applyPaymentStatus } from "@/modules/payments/payments.service";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";

async function main() {
  if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("só banco _test");
  const orderId = process.argv[2]!;
  const u = await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" }, select: { id: true, email: true, name: true } });
  const admin: SessionUser = { id: u.id, email: u.email, name: u.name ?? "Admin", roles: ["admin"], permissions: [...roles.admin] };
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: o.totalCents, externalId: `cap103-${orderId}` } });
  await applyPaymentStatus(p.id, "approved", { source: "manual" });
  await changeOrderStatus(admin, orderId, "preparing");
  await registerShipment(admin, orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `CAP103${o.number}BR`, markShipped: true });
  console.log(JSON.stringify({ ok: true }));
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });

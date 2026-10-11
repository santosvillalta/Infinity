"use server";
import { cookies } from "next/headers";
import { ORDERS_COOKIE, addOwnedOrder, ordersCookieOptions } from "@/modules/orders/order-access";
import { requestOrderLookupCode, verifyOrderLookupCode } from "@/modules/customers/customer-auth.service";
import { trustedRequestIp } from "@/lib/request-ip";
import { CODE_LOCKED_MESSAGE } from "@/lib/customer-messages";

export type LookupState = { ok: true } | { ok: false; field?: "email" | "order"; error: string };

/** Consulta sem conta, passo 1: resposta NEUTRA (não revela se o número existe nem se o e-mail confere). */
export async function requestOrderCodeAction(orderNumber: string, email: string): Promise<LookupState> {
  const r = await requestOrderLookupCode({ orderNumber: String(orderNumber ?? "").slice(0, 20), email: String(email ?? "").slice(0, 254) }, { ip: await trustedRequestIp() });
  if (r.status === "invalid") return { ok: false, field: r.field, error: r.field === "order" ? "Informe o número do pedido (só números)." : "Informe um e-mail válido." };
  if (r.status === "limited") return { ok: false, error: "Muitas consultas seguidas. Aguarde alguns minutos e tente de novo." };
  return { ok: true };
}

/** Passo 2: código certo → este navegador passa a poder abrir o pedido (mesmo cookie do checkout). */
export async function verifyOrderCodeAction(orderNumber: string, email: string, code: string): Promise<{ ok: true; orderId: string } | { ok: false; error: string }> {
  const r = await verifyOrderLookupCode({ orderNumber: String(orderNumber ?? "").slice(0, 20), email: String(email ?? "").slice(0, 254), code: String(code ?? "").slice(0, 12) }, { ip: await trustedRequestIp() });
  if (!r.ok) return { ok: false, error: r.reason === "limited" ? "Muitas tentativas. Aguarde alguns minutos e tente de novo." : r.reason === "locked" ? CODE_LOCKED_MESSAGE : "Código inválido ou expirado." };
  const jar = await cookies();
  jar.set(ORDERS_COOKIE, addOwnedOrder(jar.get(ORDERS_COOKIE)?.value, r.orderId), ordersCookieOptions());
  return { ok: true, orderId: r.orderId };
}

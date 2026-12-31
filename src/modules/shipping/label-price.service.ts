/**
 * R-237 P3 — preço real do envio no pedido. SÓ CONSULTA: nada comprado, nada no carrinho do Melhor Envio, nada gravado, nada em log.
 * Usa o adaptador DIRETO (nunca `quoteShipping`, que aplica frete grátis, cai na tabela própria e guarda o resultado). Saem da loja
 * apenas CEPs, peso, medidas e o valor dos itens como valor declarado.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { MelhorEnvioProvider, type QuoteFailure } from "@/integrations/shipping/melhorenvio/melhorenvio-provider";
import { shippingHold } from "@/modules/orders/orders.service";
import { openStockExceptionFor } from "@/modules/payments/payment-exceptions.service";
import { canPrepareShipment } from "@/modules/orders/shipment-prep";
import { isStorePickupOrder } from "@/modules/orders/shipment-label-data";
import { comparedToPaid, paidSentence, parseBoxes, plannedByStore, splitDeclared, type Chosen, type Compared } from "./label-price";
import { getOriginZip } from "./shipping.service";

export type LabelPriceOption = { serviceCode: string; name: string; etaDays: number | null; priceCents: number; chosen: boolean; compared: Compared | null };
export type LabelPriceResult =
  | { ok: false; message: string }
  | { ok: true; paidSentence: string; options: LabelPriceOption[]; chosenMissing: boolean; declaredCents: number; at: string };

const NOT_CONNECTED = "O preço real não está disponível: o Melhor Envio não está conectado. Peça ao suporte técnico.";
const MESSAGES: Record<QuoteFailure, string> = {
  not_connected: NOT_CONNECTED, refused: NOT_CONNECTED,
  no_response: "O Melhor Envio não respondeu. Nada foi comprado. Tente de novo.",
  no_service: "Nenhum serviço atende esta caixa neste CEP. Confira o peso e as medidas.",
};
const fail = (message: string): LabelPriceResult => ({ ok: false, message });

const limiter = createRateLimiter({ max: 20, windowMs: 10 * 60_000 });
const limitKey = (userId: string) => `preco-envio:${userId}`;
export const resetLabelPriceLimit = (userId: string) => limiter.reset(limitKey(userId));   // testes

type Provider = Pick<MelhorEnvioProvider, "isConfigured" | "quoteDetailed">;

export async function quoteLabelPrice(user: SessionUser, rawOrderId: unknown, rawBoxes: unknown,
  deps: { provider?: () => Provider; now?: Date } = {}): Promise<LabelPriceResult> {
  requirePermission(user, "orders.status");   // a mesma de quem vê o quadro: quem cuida da expedição
  const id = z.string().uuid().safeParse(rawOrderId);
  const order = id.success ? await db.order.findUnique({ where: { id: id.data },
    select: { id: true, status: true, shippingCents: true, shippingSelected: true, shippingAddress: true, items: { select: { totalCents: true } },
      pickupHandoff: { select: { orderId: true } } } }) : null;
  if (!order) throw new NotFoundError("Pedido");
  // tela aberta há tempo (cancelamento, retirada, entrega): o servidor confere de novo, antes de consultar
  const eligible = canPrepareShipment({
    status: order.status, pickup: !!order.pickupHandoff || isStorePickupOrder(order.shippingSelected),
    cancelRequested: !!(await shippingHold(db, order.id)), stockBlocked: !!(await openStockExceptionFor(db, order.id)),
  });
  if (!eligible) return fail("Este pedido não aceita mais consulta de envio. Atualize a página.");

  const parsed = parseBoxes(rawBoxes);
  if ("error" in parsed) return fail(parsed.error);
  const originZip = await getOriginZip();
  if (!originZip) return fail("Falta o CEP de origem da loja. Cadastre em Configurações › Frete.");
  const destinationZip = String((order.shippingAddress as { zip?: unknown } | null)?.zip ?? "").replace(/\D/g, "");
  if (destinationZip.length !== 8) return fail("O CEP deste pedido está incompleto.");

  const provider = deps.provider?.() ?? new MelhorEnvioProvider();
  if (!provider.isConfigured()) return fail(NOT_CONNECTED);
  if (!limiter.hit(limitKey(user.id)).allowed) return fail("Muitas consultas seguidas. Aguarde alguns minutos.");

  const declaredCents = order.items.reduce((s, i) => s + i.totalCents, 0);
  const shares = splitDeclared(declaredCents, parsed.boxes.length);
  const result = await provider.quoteDetailed({ originZip, destinationZip, subtotalCents: declaredCents,
    packages: parsed.boxes.map((b, i) => ({ ...b, quantity: 1, unitPriceCents: shares[i]! })) });
  if (!result.ok) return fail(MESSAGES[result.reason]);

  const chosen = order.shippingSelected as (Chosen & { serviceCode?: string }) | null;
  const chosenCode = chosen?.provider === "melhorenvio" ? chosen.serviceCode : undefined;
  const comparable = chosen?.priceStatus !== "not_quoted";
  const options = [...result.options].sort((a, b) => a.priceCents - b.priceCents).map((o) => ({
    serviceCode: o.serviceCode, name: o.displayName, etaDays: o.etaDays, priceCents: o.priceCents, chosen: o.serviceCode === chosenCode,
    compared: comparable ? comparedToPaid(order.shippingCents, o.priceCents, plannedByStore(chosen)) : null,
  }));
  options.sort((a, b) => Number(b.chosen) - Number(a.chosen));
  return { ok: true, paidSentence: paidSentence(order.shippingCents, chosen), options, declaredCents, at: (deps.now ?? new Date()).toISOString(),
    chosenMissing: !!chosenCode && !options.some((o) => o.chosen) };
}

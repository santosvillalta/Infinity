import { db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { OFFER_PACKAGE_FIELDS, PRODUCT_DIMENSION_FIELDS, offerPackage } from "@/modules/shipping/offer-package";
import type { LabelVolume } from "./shipment-label-data";

/**
 * R-237 P1 (COPIAR_DADOS_ENVIO.md): peso e medidas de cada ITEM do pedido para o quadro "Dados para a etiqueta do Melhor Envio".
 * SÓ LEITURA. O pedido não guarda o peso do dia da venda: lê a opção ATUAL (`OrderItem.offerId`) e aplica a MESMA regra do frete
 * (`offerPackage`: pacote da opção, senão peça × unidades). Item sem opção/peso/medidas → `null` (a tela avisa; nunca inventa).
 */
export async function orderLabelVolumes(user: SessionUser, orderId: string): Promise<Record<string, LabelVolume | null>> {
  requirePermission(user, "orders.read");
  const order = await db.order.findUnique({ where: { id: orderId }, select: { items: { select: { id: true, offerId: true } } } });
  if (!order) throw new NotFoundError("Pedido");
  const offerIds = [...new Set(order.items.map((i) => i.offerId).filter((x): x is string => !!x))];
  const offers = offerIds.length ? await db.productOffer.findMany({ where: { id: { in: offerIds } }, select: { id: true, ...OFFER_PACKAGE_FIELDS, product: { select: PRODUCT_DIMENSION_FIELDS } } }) : [];
  const byId = new Map(offers.map((o) => [o.id, o]));
  const out: Record<string, LabelVolume | null> = {};
  for (const it of order.items) {
    const offer = it.offerId ? byId.get(it.offerId) : undefined;
    const v = offer ? offerPackage(offer) : null;
    out[it.id] = v ? { weightGrams: v.weightGrams, heightMm: v.heightMm, widthMm: v.widthMm, lengthMm: v.lengthMm } : null;
  }
  return out;
}

"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { initGoogleAds, sendPurchaseConversion, type AdsDocLike, type AdsWindowLike, type PurchaseConversion } from "@/modules/conversion-measurement/google-ads-client";

/**
 * Etiqueta do Google Ads (R-220, docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md). O layout só renderiza este componente com o código de
 * conversão CONFIGURADO, e ele só carrega o Google com consentimento CONCEDIDO (`consent === "granted"`, vindo do cookie no servidor).
 * Nunca no `/checkout` (nenhum script de terceiro na página de pagamento). Não desenha nada.
 */
export function GoogleAdsTag({ conversionId, consent }: { conversionId: string; consent: "granted" | "denied" }) {
  const pathname = usePathname() ?? "/";
  const inCheckout = pathname.startsWith("/checkout");
  useEffect(() => {
    if (consent !== "granted" || inCheckout) return;
    initGoogleAds(window as unknown as AdsWindowLike, document as unknown as AdsDocLike, conversionId);
  }, [consent, inCheckout, conversionId]);
  return null;
}

/**
 * Evento de compra. A página do pedido só o renderiza com tudo certo (consentimento + pagamento aprovado + medição ligada): ver
 * `purchaseConversionFor`. Aqui só se manda UMA vez (`sendPurchaseConversion` guarda a marca por pedido). Não desenha nada.
 */
export function PurchaseConversionEvent(props: PurchaseConversion) {
  const { conversionId, label, value, currency, transactionId } = props;
  useEffect(() => {
    sendPurchaseConversion(window as unknown as AdsWindowLike, document as unknown as AdsDocLike, { conversionId, label, value, currency, transactionId });
  }, [conversionId, label, value, currency, transactionId]);
  return null;
}

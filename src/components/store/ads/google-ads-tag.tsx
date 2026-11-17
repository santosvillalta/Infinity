"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { sendPurchaseConversion, syncGoogleAds, type AdsDocLike, type AdsWindowLike, type PurchaseConversion } from "@/modules/conversion-measurement/google-ads-client";

/**
 * Etiqueta do Google Ads (R-220, docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md). O layout só renderiza este componente com o código de
 * conversão CONFIGURADO, e ele só carrega o Google com consentimento CONCEDIDO (`consent === "granted"`, vindo do cookie no servidor).
 * LISTA FECHADA de páginas (`syncGoogleAds`, revisão do #233 A-1/A-2): só vitrine, produto, categoria, busca, carrinho e a página do pedido.
 * Se a etiqueta já subiu e a navegação interna leva para FORA da lista (checkout, conta, login…), a página recarrega: o script sai da
 * memória e nunca fica com acesso ao formulário de dados pessoais. Não desenha nada.
 */
export function GoogleAdsTag({ conversionId, consent }: { conversionId: string; consent: "granted" | "denied" }) {
  const pathname = usePathname() ?? "/";
  useEffect(() => {
    syncGoogleAds(window as unknown as AdsWindowLike, document as unknown as AdsDocLike, { pathname, consent, conversionId, reload: () => window.location.reload() });
  }, [pathname, consent, conversionId]);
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

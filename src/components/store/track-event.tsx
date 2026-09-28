"use client";
import { useEffect } from "react";

type Props = { type: "product_view" | "cart_view" | "checkout_started" | "shipping_calculated"; productId?: string; offerId?: string; optionsCount?: number; onceKey?: string };
const fired = new Set<string>();

/** Envia um evento de navegação sem bloquear nada (sendBeacon; falha em silêncio). */
export function sendAnalytics(payload: Record<string, unknown>) {
  try {
    let referrerHost: string | undefined;
    try { referrerHost = document.referrer ? new URL(document.referrer).hostname : undefined; } catch { /* inválido */ }
    const body = JSON.stringify({ ...payload, eventId: crypto.randomUUID(), ...(referrerHost ? { referrerHost } : {}) });
    if (navigator.sendBeacon) navigator.sendBeacon("/api/analytics", new Blob([body], { type: "application/json" }));
    else void fetch("/api/analytics", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => undefined);
  } catch { /* nunca atrapalha a compra */ }
}

export function TrackEvent({ type, productId, offerId, optionsCount, onceKey }: Props) {
  useEffect(() => {
    const key = onceKey ?? `${type}:${productId ?? ""}:${location.pathname}`;
    if (fired.has(key)) return;           // evita duplo disparo do mesmo carregamento
    fired.add(key);
    sendAnalytics({ type, ...(productId ? { productId } : {}), ...(offerId ? { offerId } : {}), ...(optionsCount != null ? { optionsCount } : {}) });
  }, [type, productId, offerId, optionsCount, onceKey]);
  return null;
}

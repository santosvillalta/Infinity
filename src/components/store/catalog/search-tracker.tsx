"use client";
import { useEffect } from "react";
import { sendAnalytics } from "../track-event";

/**
 * Rastreio da busca (24B.2.5). O servidor já registrou o que mostrou (recibo `searchId`); aqui só avisamos
 * "a busca foi vista" (uma vez por recibo) e "clicou no produto X". Nada da consulta sai daqui.
 * Delegação de clique: não precisa mexer no card; só links /p/<slug> da própria página de resultados contam.
 */
const sent = new Set<string>();

export function SearchTracker({ searchId, items }: { searchId: string; items: { productId: string; slug: string }[] }) {
  useEffect(() => {
    if (!sent.has(searchId)) { sent.add(searchId); sendAnalytics({ type: "search_submitted", searchId }); }
    const bySlug = new Map(items.map((i) => [i.slug, i.productId]));
    const onClick = (ev: MouseEvent) => {
      const a = (ev.target as Element | null)?.closest?.("a[href^='/p/']") as HTMLAnchorElement | null;
      if (!a || !a.closest("main")) return;
      const slug = decodeURIComponent(a.getAttribute("href")!.slice(3).split(/[?#]/)[0]);
      const productId = bySlug.get(slug);
      if (productId) sendAnalytics({ type: "search_result_clicked", searchId, productId });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [searchId, items]);
  return null;
}

"use client";
import { useEffect } from "react";

const SUMMARY = "details.st-collapse > summary";
const DESKTOP = "(min-width: 768px)";

/** Abre o bloco da âncora (e os blocos de dentro marcados com `data-anchor-open`) e os `<details>` que o envolvem. Só abre, nunca fecha. */
function openForHash(hash: string) {
  const id = decodeURIComponent(hash.replace(/^#/, ""));
  if (!id) return;
  const target = document.getElementById(id);
  if (!target) return;
  target.querySelectorAll<HTMLDetailsElement>("details.st-collapse[data-anchor-open]").forEach((d) => { d.open = true; });
  for (let d = target.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
}

/**
 * R-228 — o que o CSS sozinho não faz nos blocos `Collapse`:
 *  1) âncora (`/manutencao#pacotes`, "Ver os pacotes") abre o que ela promete, antes da rolagem;
 *  2) no computador o resumo não é botão: clique não fecha nada e sai da ordem do Tab;
 *  3) navegador sem `::details-content` (mais antigo): no computador abre todos (e fecha os que ele abriu ao voltar ao celular).
 * No celular, fora a âncora, não mexe em nada: o visitante abre e fecha como quiser.
 */
export function CollapseController() {
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const cssWorks = typeof CSS !== "undefined" && CSS.supports("selector(::details-content)");
    const openedByUs = new Set<HTMLDetailsElement>();
    const apply = () => {
      const desktop = mq.matches;
      document.querySelectorAll<HTMLElement>(SUMMARY).forEach((s) => { if (desktop) s.tabIndex = -1; else s.removeAttribute("tabindex"); });
      if (cssWorks) return;
      document.querySelectorAll<HTMLDetailsElement>("details.st-collapse").forEach((d) => {
        if (desktop && !d.open) { d.open = true; openedByUs.add(d); }
        if (!desktop && openedByUs.has(d)) { d.open = false; openedByUs.delete(d); }
      });
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (mq.matches && t?.closest(SUMMARY)) { e.preventDefault(); return; }               // computador: o resumo é só título
      const a = t?.closest<HTMLAnchorElement>("a[href*='#']");
      if (!a) return;
      const u = new URL(a.href, window.location.href);
      if (u.origin === window.location.origin && u.pathname === window.location.pathname) openForHash(u.hash);
    };
    const onHash = () => openForHash(window.location.hash);
    apply(); onHash();
    mq.addEventListener("change", apply);
    document.addEventListener("click", onClick);
    window.addEventListener("hashchange", onHash);
    return () => { mq.removeEventListener("change", apply); document.removeEventListener("click", onClick); window.removeEventListener("hashchange", onHash); };
  }, []);
  return null;
}

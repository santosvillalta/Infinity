"use client";
import { useEffect } from "react";
import { hashTargetId } from "./collapse-hash";

const SUMMARY = "details.st-collapse > summary";
const DESKTOP = "(min-width: 768px)";

/** Abre o bloco da âncora (e os blocos de dentro marcados com `data-anchor-open`) e os `<details>` que o envolvem. Só abre, nunca fecha. */
function openForHash(hash: string) {
  const id = hashTargetId(hash);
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
 *  3) no computador abre todos, em qualquer navegador: o CSS já mostra o conteúdo, mas o leitor de tela anunciaria "recolhido" num bloco
 *     aberto (r264 B-3). Ao voltar ao celular fecha só o que ele mesmo abriu, nunca o que o visitante abriu;
 *  4) impressão: abre todos (navegador sem `::details-content`) e devolve o estado depois (r264 B-2).
 * No celular, fora a âncora, não mexe em nada: o visitante abre e fecha como quiser.
 */
export function CollapseController() {
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const openedByUs = new Set<HTMLDetailsElement>();
    const printed = new Set<HTMLDetailsElement>();
    const all = () => document.querySelectorAll<HTMLDetailsElement>("details.st-collapse");
    const apply = () => {
      const desktop = mq.matches;
      document.querySelectorAll<HTMLElement>(SUMMARY).forEach((s) => { if (desktop) s.tabIndex = -1; else s.removeAttribute("tabindex"); });
      all().forEach((d) => {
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
    const beforePrint = () => all().forEach((d) => { if (!d.open) { d.open = true; printed.add(d); } });
    const afterPrint = () => { printed.forEach((d) => { d.open = false; }); printed.clear(); };
    apply(); onHash();
    mq.addEventListener("change", apply);
    document.addEventListener("click", onClick);
    window.addEventListener("hashchange", onHash);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      mq.removeEventListener("change", apply); document.removeEventListener("click", onClick); window.removeEventListener("hashchange", onHash);
      window.removeEventListener("beforeprint", beforePrint); window.removeEventListener("afterprint", afterPrint);
    };
  }, []);
  return null;
}

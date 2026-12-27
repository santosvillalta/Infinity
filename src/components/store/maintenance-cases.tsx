"use client";
import { useEffect, useRef, useState } from "react";
import { ProjectCard } from "./project-card";
import { CASES_DESKTOP, CASES_PHONE, CASES_STEP } from "./maintenance-cases-rules";
import type { PortfolioCase } from "./home-content";

/**
 * "Antes e depois" da Manutenção (R-228): cartão pequeno do R-226 (`ProjectCard`), 2 colunas no celular e 4 no computador.
 * Todos os cartões estão no HTML; os que ainda não "apareceram" ficam escondidos por CSS (4 no celular, 8 no computador) e cada
 * "Ver mais consertos" mostra mais 8. Sem JavaScript o `<noscript>` mostra todos e some com o botão. Ao mostrar, o FOCO vai ao 1º cartão
 * novo (revisão r262 B-2). Capas: só as 2 primeiras carregam já; vídeo nunca baixa na lista (só poster).
 */
export function MaintenanceCases({ items }: { items: PortfolioCase[] }) {
  const [extra, setExtra] = useState(0);
  const [note, setNote] = useState("");
  const focusIndex = useRef<number | null>(null);
  const phoneLimit = CASES_PHONE + CASES_STEP * extra;
  const desktopLimit = CASES_DESKTOP + CASES_STEP * extra;
  const total = items.length;

  useEffect(() => {
    const n = focusIndex.current;
    if (n == null) return;
    focusIndex.current = null;
    const li = document.querySelector<HTMLElement>(`[data-case-index="${n}"]`);
    if (!li) return;
    const target = li.querySelector<HTMLElement>("a") ?? li;
    if (target === li) li.tabIndex = -1;
    target.focus();
  }, [extra]);

  const more = () => {
    const desktop = window.matchMedia("(min-width: 768px)").matches;
    focusIndex.current = (desktop ? desktopLimit : phoneLimit) + 1;
    setNote("Mais consertos na lista.");
    setExtra((e) => e + 1);
  };

  return (<>
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:gap-[1.125rem]">
      {items.map((c, i) => {
        const n = i + 1;
        const hide = n > desktopLimit ? "hidden st-case-hidden" : n > phoneLimit ? "max-md:hidden st-case-hidden" : undefined;
        return (<li key={c.key} data-case-index={n} className={hide}><ProjectCard item={c} position={i + 2} heading="h3" /></li>);
      })}
    </ul>
    {total > phoneLimit && <div className={`st-case-more mt-5 flex justify-center ${total > desktopLimit ? "" : "md:hidden"}`}>
      <button type="button" onClick={more} className={`st-btn st-btn-secondary min-h-11 ${total > desktopLimit ? "" : "md:hidden"}`}>Ver mais consertos</button></div>}
    <p role="status" className="sr-only">{note}</p>
    <noscript><style>{".st-case-hidden{display:list-item!important}.st-case-more{display:none!important}"}</style></noscript>
  </>);
}

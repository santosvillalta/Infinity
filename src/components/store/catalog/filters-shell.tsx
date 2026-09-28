"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";

/** Casca do catálogo: UM painel de filtros (renderizado no servidor) que é barra lateral no desktop e
 *  gaveta no celular. Os filtros são links: abrir/fechar é o único estado de cliente.
 *  A gaveta fecha ao navegar (novo filtro aplicado), com Esc, no véu ou no botão; foco preso enquanto aberta. */
export function FiltersShell({ panel, activeCount, mobileBar, children }:
  { panel: React.ReactNode; activeCount: number; mobileBar?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const pathname = usePathname(); const search = useSearchParams();

  useEffect(() => { setOpen(false); }, [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); opener.current?.focus(); return; }
      if (e.key !== "Tab" || !sheet.current) return;
      const f = sheet.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), select, input");
      if (!f.length) return;
      const [firstEl, lastEl] = [f[0], f[f.length - 1]];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (<div className="lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:gap-10">
    {/* celular/tablet: barra com Filtros + ordenação */}
    <div className="mb-4 flex items-center gap-2 lg:hidden">
      <button ref={opener} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="filtros-catalogo"
        className="st-btn st-btn-secondary min-h-11 px-4">
        <SlidersHorizontal className="h-4 w-4" aria-hidden />Filtros{activeCount > 0 && <span className="rounded-full bg-st-ink px-1.5 text-xs leading-5 text-st-bg">{activeCount}<span className="sr-only"> ativos</span></span>}
      </button>
      <div className="ml-auto min-w-0">{mobileBar}</div>
    </div>

    {open && <button type="button" tabIndex={-1} aria-label="Fechar filtros" onClick={() => { setOpen(false); opener.current?.focus(); }} className="fixed inset-0 z-50 bg-black/40 lg:hidden" />}
    <div ref={sheet} id="filtros-catalogo" role={open ? "dialog" : undefined} aria-modal={open || undefined} aria-label={open ? "Filtros" : undefined}
      className={open
        ? "fixed inset-y-0 left-0 z-50 flex w-[min(22rem,88vw)] flex-col overflow-y-auto bg-st-surface shadow-2xl lg:hidden"
        : "hidden lg:block"}>
      {open && <div className="sticky top-0 z-10 flex items-center justify-between border-b border-st-line bg-st-surface px-5 py-3">
        <p className="font-semibold">Filtros</p>
        <button ref={closeBtn} type="button" onClick={() => { setOpen(false); opener.current?.focus(); }} aria-label="Fechar filtros" className="st-icon-btn -mr-2"><X className="h-5 w-5" aria-hidden /></button>
      </div>}
      <div className={open ? "px-5 py-4" : "lg:sticky lg:top-24"}>{panel}</div>
    </div>

    <div className="min-w-0">{children}</div>
  </div>);
}

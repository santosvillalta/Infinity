"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Caixa de compra fixa ao rolar (Arq 23, PR B), a partir do tablet (`md`). Se couber na tela, gruda logo abaixo do cabeçalho;
 * se for mais alta que a tela (muitos packs numa tela baixa), rola até mostrar o FIM e gruda por baixo — nada fica escondido.
 * Teclado (r212 M-2): com a caixa colada por baixo, o foco num item que ficou atrás do cabeçalho faz a caixa colar pelo TOPO
 * (e vice-versa), então o item focado sempre aparece. Sem JS ela só gruda no topo padrão (`md:top-28`); no celular não gruda.
 */
export function StickyBox({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const header = document.querySelector("header");
    const headBottom = () => {
      const pos = header ? getComputedStyle(header).position : "";
      return (header && (pos === "sticky" || pos === "fixed") ? header.getBoundingClientRect().height : 0) + 16;
    };
    const byTop = () => headBottom();
    const byBottom = () => Math.min(headBottom(), window.innerHeight - el.offsetHeight - 16);
    const fit = () => setTop(Math.round(byBottom()));
    const onFocus = (e: FocusEvent) => {
      const t = e.target instanceof Element ? e.target.getBoundingClientRect() : null; if (!t) return;
      if (t.top < headBottom()) setTop(Math.round(byTop()));              // item atrás do cabeçalho: mostra o topo da caixa
      else if (t.bottom > window.innerHeight) setTop(Math.round(byBottom()));   // item abaixo da tela: volta a colar pelo fim
    };
    fit();
    // B-5 (r212): o cabeçalho também é observado — se ele mudar de altura, o `top` acompanha
    const ro = new ResizeObserver(fit); ro.observe(el); if (header) ro.observe(header);
    window.addEventListener("resize", fit);
    el.addEventListener("focusin", onFocus);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); el.removeEventListener("focusin", onFocus); };
  }, []);
  return <div ref={ref} className={`md:sticky md:top-28 ${className ?? ""}`} style={top == null ? undefined : { top }}>{children}</div>;
}

"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Caixa de compra fixa ao rolar (Arq 23, PR B), a partir do tablet (`md`). Se couber na tela, gruda logo abaixo do cabeçalho;
 * se for mais alta que a tela (muitos packs numa tela baixa), rola até mostrar o FIM e gruda por baixo — nada fica escondido.
 * Sem JS ela só gruda no topo padrão (classe `md:top-28`); no celular não gruda (lá existe a barra fixa de compra).
 */
export function StickyBox({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const fit = () => {
      const header = document.querySelector("header");
      const pos = header ? getComputedStyle(header).position : "";
      const head = (header && (pos === "sticky" || pos === "fixed") ? header.getBoundingClientRect().height : 0) + 16;
      setTop(Math.round(Math.min(head, window.innerHeight - el.offsetHeight - 16)));
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    window.addEventListener("resize", fit);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, []);
  return <div ref={ref} className={`md:sticky md:top-28 ${className ?? ""}`} style={top == null ? undefined : { top }}>{children}</div>;
}

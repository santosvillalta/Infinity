"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Caixa de compra fixa ao rolar (Arq 23, PR B), a partir do tablet (`md`). R-212 (Arq 28): gruda LOGO ABAIXO do cabeçalho sempre que o
 * trecho essencial — do topo da caixa até os botões de compra, ou até a mensagem de erro quando há uma (`[data-caixa-essencial]`) — cabe
 * na tela; o resto (estoque, dúvida, frete por CEP, devolução) continua abaixo e aparece quando a seção termina. Antes ela colava pelo FIM da caixa
 * inteira, e o topo (rótulo "Preço") ficava atrás do cabeçalho em 1440. Só quando nem o essencial cabe (tela baixa com muitos packs) ela
 * alinha o fim da compra ao pé da tela: os botões nunca somem. Nada rola por dentro da caixa (no tablet os botões ficariam escondidos).
 * Teclado (r212 M-2, r218 M-2): o foco num item atrás do cabeçalho faz a caixa colar pelo TOPO; num item abaixo da tela, pelo FIM da caixa
 * inteira (o item aparece). Sem JS: gruda no topo padrão
 * (`md:top-28`). No celular não gruda.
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
    /** do topo da caixa até o fim do último marcador com conteúdo (botões; a mensagem de erro, quando há) — sem marcador, a caixa inteira */
    const essentialHeight = () => {
      const ends = [...el.querySelectorAll("[data-caixa-essencial]")].map((n) => n.getBoundingClientRect()).filter((r) => r.height > 0);
      return ends.length ? Math.max(...ends.map((r) => r.bottom)) - el.getBoundingClientRect().top : el.offsetHeight;
    };
    const byTop = () => headBottom();
    const byEssential = () => Math.min(headBottom(), window.innerHeight - essentialHeight() - 16);
    /** fim da caixa INTEIRA no pé da tela (regra do PR B) — só enquanto o teclado está na parte de baixo */
    const byWhole = () => Math.min(headBottom(), window.innerHeight - el.offsetHeight - 16);
    // M-2 (r218): foco do teclado num item ABAIXO da tela (frete por CEP, dúvida, devolução) → a caixa cola pelo fim da caixa inteira e o
    // item aparece; continua assim (inclusive quando o frete abre e a caixa cresce) até o foco voltar para cima ou sair da caixa
    let focusLow = false;
    const fit = () => setTop(Math.round(focusLow ? byWhole() : byEssential()));
    const onFocus = (e: FocusEvent) => {
      const t = e.target instanceof Element ? e.target.getBoundingClientRect() : null; if (!t) return;
      if (t.top < headBottom()) { focusLow = false; setTop(Math.round(byTop())); }   // item atrás do cabeçalho: mostra o topo da caixa
      else if (t.bottom > window.innerHeight) { focusLow = true; setTop(Math.round(byWhole())); }   // item abaixo da tela: mostra o fim
    };
    const onBlur = (e: FocusEvent) => { if (!(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) { focusLow = false; fit(); } };
    fit();
    // B-5 (r212): caixa (mensagem de erro, troca de pack, frete aberto) e cabeçalho observados — se mudarem de altura, o `top` acompanha
    const ro = new ResizeObserver(fit); ro.observe(el); if (header) ro.observe(header);
    window.addEventListener("resize", fit);
    el.addEventListener("focusin", onFocus); el.addEventListener("focusout", onBlur);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); el.removeEventListener("focusin", onFocus); el.removeEventListener("focusout", onBlur); };
  }, []);
  return <div ref={ref} data-testid="caixa-compra" className={`md:sticky md:top-28 ${className ?? ""}`} style={top == null ? undefined : { top }}>{children}</div>;
}

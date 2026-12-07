"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { boxMode, COMPACT_RESERVE, compactShown, stickyTop } from "./sticky-box-math";
import { CompactSlotContext } from "./sticky-box-context";

/**
 * Caixa de compra fixa ao rolar (Arq 23, PR B), a partir do tablet (`md`). R-212 (Arq 28): gruda LOGO ABAIXO do cabeçalho sempre que o
 * trecho essencial — do topo da caixa até os botões de compra, ou até a mensagem de erro quando há uma (`[data-caixa-essencial]`) — cabe
 * na tela; o resto (estoque, dúvida, frete por CEP, devolução) continua abaixo e aparece quando a seção termina.
 *
 * Arq 46 (defeito do dono no PCB-P29: topo/título cortados; opção B escolhida por ele em 07/12/2026): o cálculo vive em
 * `sticky-box-math.ts` (testado) e NUNCA deixa o topo acima do cabeçalho (antes: `top` negativo). Quando nem o essencial cabe na tela
 * (notebook baixo, título comprido, retirada expressa), a caixa INTEIRA rola normal (`position: static`) e, depois que ela saiu da tela por
 * cima, aparece a versão COMPACTA — nome, preço, escolha atual e os dois botões — colada logo abaixo do cabeçalho
 * (`CompactBuyBar`, desenhada pelo PurchasePanel por portal neste `slot`, com o mesmo estado e as mesmas ações). Ela aparece ASSIM QUE os
 * botões da caixa inteira deixam de aparecer inteiros por cima ("botões sempre visíveis", Coord 12); a parte de baixo da caixa inteira (sem botões) continua
 * aparecendo embaixo dela, então nunca há dois pares de botões. O slot é o 1º filho da coluna (sticky, altura reservada, margem negativa na
 * caixa), com um espaço no fim da coluna para a compacta não cobrir o fim da caixa. Nada rola por dentro da caixa.
 *
 * Teclado (r212 M-2, r218 M-2): o foco num item atrás do cabeçalho faz a caixa colar pelo TOPO; num item abaixo da tela, pelo FIM da caixa
 * inteira (o item aparece) — só com a caixa colada; solta, o navegador rola até o item. Sem JS: gruda no topo padrão (`md:top-28`).
 * No celular nada disso vale (não gruda, sem compacta).
 */
export function StickyBox({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  /** undefined = antes do JS (classe `md:top-28`); null = não gruda (essencial não cabe); número = `top` em px */
  const [top, setTop] = useState<number | null | undefined>(undefined);
  /** opção B: tela sem espaço para a caixa inteira → existe o slot da compacta; `slotTop` = onde ela cola (fim do cabeçalho + respiro) */
  const [tight, setTight] = useState(false);
  const [slotTop, setSlotTop] = useState(0);
  const [shown, setShown] = useState(false);
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const slotRef = useRef<HTMLElement | null>(null);
  const setSlot = useCallback((n: HTMLElement | null) => { slotRef.current = n; setSlotEl(n); }, []);   // identidade estável: ref instável seria solto e refeito a cada render

  useEffect(() => {
    const el = ref.current; if (!el) return;
    const header = document.querySelector("header");
    const tablet = typeof matchMedia === "function" ? matchMedia("(min-width: 768px)") : null;
    const headBottom = () => {
      const pos = header ? getComputedStyle(header).position : "";
      return (header && (pos === "sticky" || pos === "fixed") ? header.getBoundingClientRect().height : 0) + 16;
    };
    /** do topo da caixa até o fim do último marcador com conteúdo (botões; a mensagem de erro, quando há) — sem marcador, a caixa inteira */
    const essentialHeight = () => {
      const ends = [...el.querySelectorAll("[data-caixa-essencial]")].map((n) => n.getBoundingClientRect()).filter((r) => r.height > 0);
      return ends.length ? Math.max(...ends.map((r) => r.bottom)) - el.getBoundingClientRect().top : el.offsetHeight;
    };
    const input = (focusLow: boolean) => ({ headBottom: headBottom(), innerHeight: window.innerHeight, essentialHeight: essentialHeight(), wholeHeight: el.offsetHeight, focusLow });
    const isTablet = () => (tablet ? tablet.matches : true);
    // M-2 (r218): foco do teclado num item ABAIXO da tela (frete por CEP, dúvida, devolução) → a caixa cola pelo fim da caixa inteira e o
    // item aparece; continua assim (inclusive quando o frete abre e a caixa cresce) até o foco voltar para cima ou sair da caixa
    let focusLow = false;
    /** fim do cabeçalho fixo na tela (0 se não for fixo) */
    const headerEdge = () => (header && ["sticky", "fixed"].includes(getComputedStyle(header).position) ? header.getBoundingClientRect().bottom : 0);
    /** topo do botão mais alto da caixa INTEIRA na tela; sem botões (compra indisponível) = Infinity (a compacta nunca aparece) */
    const buttonsTop = () => Math.min(Infinity, ...[...el.querySelectorAll('[data-testid="comprar-agora"], [data-testid="adicionar-carrinho"]')].map((n) => n.getBoundingClientRect().top));
    let shownNow = false;
    const updateShown = () => {
      const m = boxMode(input(false), isTablet());
      const next = compactShown(m?.mode === "compacta", buttonsTop(), headerEdge());
      // sem foco preso: se a compacta vai sumir com o foco dentro dela, o foco passa ANTES para o mesmo botão da caixa inteira (depois do
      // portal desmontar o elemento focado já teria ido embora)
      const slot = slotRef.current; const active = document.activeElement;
      if (!next && slot && active && slot.contains(active)) el.querySelector<HTMLElement>('[data-testid="comprar-agora"]')?.focus({ preventScroll: true });
      shownNow = next; setShown(next);
    };
    const fit = () => {
      const m = boxMode(input(false), isTablet());
      setTight(m?.mode === "compacta"); setSlotTop(headBottom());
      setTop(!isTablet() ? undefined : m?.mode === "compacta" ? null : stickyTop(input(focusLow)));
      updateShown();
    };
    const onFocus = (e: FocusEvent) => {
      if (slotRef.current?.contains(e.target as Node)) return;                              // foco na própria compacta
      const t = e.target instanceof Element ? e.target.getBoundingClientRect() : null; if (!t) return;
      if (boxMode(input(false), isTablet())?.mode !== "inteira") {
        // solta: o navegador rola até o item focado; com a compacta por cima, o item não pode ficar escondido atrás dela (foco não obscurecido)
        requestAnimationFrame(() => {
          if (!shownNow) return;
          const r = (e.target as Element).getBoundingClientRect(); const limit = headBottom() + COMPACT_RESERVE;
          if (r.top < limit && r.bottom > headerEdge()) window.scrollBy(0, Math.round(r.top - limit - 8));
        });
        return;
      }
      if (t.top < headBottom()) { focusLow = false; setTop(Math.round(headBottom())); }       // item atrás do cabeçalho: mostra o topo da caixa
      else if (t.bottom > window.innerHeight) { focusLow = true; setTop(stickyTop(input(true))); }   // item abaixo da tela: mostra o fim
    };
    const onBlur = (e: FocusEvent) => { if (!(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) { focusLow = false; fit(); } };
    fit();
    // B-5 (r212): caixa (mensagem de erro, troca de pack, frete aberto) e cabeçalho observados — se mudarem de altura, o `top` acompanha
    const ro = new ResizeObserver(fit); ro.observe(el); if (header) ro.observe(header);
    let raf = 0; const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; updateShown(); }); };
    window.addEventListener("resize", fit); window.addEventListener("scroll", onScroll, { passive: true });
    tablet?.addEventListener?.("change", fit);
    el.addEventListener("focusin", onFocus); el.addEventListener("focusout", onBlur);
    return () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); window.removeEventListener("resize", fit); window.removeEventListener("scroll", onScroll);
      tablet?.removeEventListener?.("change", fit); el.removeEventListener("focusin", onFocus); el.removeEventListener("focusout", onBlur); };
  }, []);

  const ctx = useMemo(() => ({ slot: tight ? slotEl : null, shown: tight && shown }), [tight, slotEl, shown]);
  const boxStyle = top === undefined ? undefined : top === null ? { position: "static" as const, marginTop: -COMPACT_RESERVE } : { top };
  return (<CompactSlotContext.Provider value={ctx}>
    {/* onde a compacta é desenhada: PRIMEIRO da coluna, colado sob o cabeçalho enquanto a coluna durar; fica por cima do começo da caixa (margem
        negativa na caixa) sem ocupar lugar e sem pegar clique (pointer-events none; só a compacta aceita). Vazio até os botões da caixa saírem da tela */}
    {tight && <div ref={setSlot} data-testid="caixa-compacta-slot" className="pointer-events-none sticky z-30 hidden md:block" style={{ top: slotTop, height: COMPACT_RESERVE }} />}
    <div ref={ref} data-testid="caixa-compra" className={`md:sticky md:top-28 ${className ?? ""}`} style={boxStyle}>{children}</div>
    {/* espaço no fim da coluna: a compacta chega ao fim da coluna sem cobrir a parte de baixo da caixa */}
    {tight && <div aria-hidden="true" className="hidden md:block" style={{ height: COMPACT_RESERVE }} />}
  </CompactSlotContext.Provider>);
}

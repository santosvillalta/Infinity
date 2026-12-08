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
 * inteira (o item aparece) — só com a caixa colada. Solta (modo compacta), o navegador rola até o item e, SÓ para foco de teclado
 * (`:focus-visible`), o código ainda rola o item que ficou atrás do cabeçalho ou da compacta; o foco do clique do mouse nunca rola a página
 * (senão o botão se mexe entre apertar e soltar e o clique se perde). Sem JS: gruda no topo padrão (`md:top-28`).
 * No celular nada disso vale (não gruda, sem compacta).
 */
export function StickyBox({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  /** undefined = antes do JS (classe `md:top-28`); null = não gruda (essencial não cabe); número = `top` em px */
  const [top, setTop] = useState<number | null | undefined>(undefined);
  /** opção B: tela sem espaço para a caixa inteira (e com botões de compra) → existe o slot da compacta; `slotTop` = onde ela cola (fim do cabeçalho + respiro) */
  const [tight, setTight] = useState(false);
  const [slotTop, setSlotTop] = useState(0);
  const [shown, setShown] = useState(false);
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const slotRef = useRef<HTMLElement | null>(null);
  const setSlot = useCallback((n: HTMLElement | null) => { slotRef.current = n; setSlotEl(n); }, []);   // identidade estável: ref instável seria solto e refeito a cada render
  /** altura reservada para a compacta (slot + espaço no fim da coluna): a REAL, informada por ela (cresce com "Adicionado"/erro); antes, o padrão */
  const [reserve, setReserve] = useState(COMPACT_RESERVE);
  const reserveRef = useRef(COMPACT_RESERVE);
  const reportHeight = useCallback((px: number) => { if (px > 0 && px !== reserveRef.current) { reserveRef.current = px; setReserve(px); } }, []);

  useEffect(() => {
    const el = ref.current; if (!el) return;
    const header = document.querySelector("header");
    // MESMO critério do `md:` do Tailwind v4 (48rem: acompanha a fonte do navegador) — com a largura fixa em pixels, fonte grande deixava o JS em "tablet" e o CSS em "celular" (r245 M-1)
    const tablet = typeof matchMedia === "function" ? matchMedia("(min-width: 48rem)") : null;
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
    const buttons = () => [...el.querySelectorAll('[data-testid="comprar-agora"], [data-testid="adicionar-carrinho"]')];
    /** topo do botão mais alto da caixa INTEIRA na tela; sem botões (compra indisponível) = Infinity (a compacta nunca aparece) */
    const buttonsTop = () => Math.min(Infinity, ...buttons().map((n) => n.getBoundingClientRect().top));
    // estado lido na rolagem SEM medir layout: só muda em fit() (caixa, cabeçalho, janela ou breakpoint mudaram) — celular e 1920 não gastam nada
    let tightNow = false; let shownNow = false;
    const updateShown = () => {
      const next = compactShown(tightNow, tightNow ? buttonsTop() : Infinity, tightNow ? headerEdge() : 0);
      // sem foco preso: se a compacta vai sumir com o foco dentro dela, o foco passa ANTES para o botão correspondente da caixa inteira
      // (depois do portal desmontar o elemento focado já teria ido embora)
      const slot = slotRef.current; const active = document.activeElement;
      if (!next && slot && active && slot.contains(active)) {
        const id = (active as HTMLElement).dataset.testid === "adicionar-carrinho-compacta" ? "adicionar-carrinho" : "comprar-agora";
        el.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.focus({ preventScroll: true });
      }
      if (next !== shownNow) { shownNow = next; setShown(next); }
    };
    const fit = () => {
      const m = boxMode(input(false), isTablet());
      tightNow = m?.mode === "compacta" && buttons().length > 0;       // sem botões de compra (indisponível, sob consulta) não há compacta: a caixa só não gruda
      setTight(tightNow); setSlotTop(headBottom());
      setTop(!isTablet() ? undefined : m?.mode === "compacta" ? null : stickyTop(input(focusLow)));
      updateShown();
    };
    const onFocus = (e: FocusEvent) => {
      if (slotRef.current?.contains(e.target as Node)) return;                              // foco na própria compacta
      const target = e.target instanceof Element ? e.target : null; if (!target) return;
      if (tightNow) {
        // solta: o navegador rola até o item focado, mas não conhece o cabeçalho nem a compacta por cima: item atrás de um deles é rolado para
        // baixo (foco não obscurecido; r245 M-2). Limite = fim do cabeçalho (+ a altura REAL da compacta, se ela está à mostra).
        // SÓ foco de TECLADO (`:focus-visible`): o foco que o CLIQUE do mouse dá a botão/rádio/summary (Chrome/Edge no Windows) NÃO pode rolar a
        // página — o botão se mexeria entre apertar e soltar e o clique (a compra!) se perderia (r245-b M-1).
        if (!target.matches(":focus-visible")) return;
        requestAnimationFrame(() => {
          const r = target.getBoundingClientRect(); const limit = headBottom() + (shownNow ? reserveRef.current : 0);
          if (r.top < limit) window.scrollBy(0, Math.round(r.top - limit - 8));
        });
        return;
      }
      if (boxMode(input(false), isTablet())?.mode !== "inteira") return;                    // celular / sem compra: o navegador cuida
      const t = target.getBoundingClientRect();
      if (t.top < headBottom()) { focusLow = false; setTop(Math.round(headBottom())); }       // item atrás do cabeçalho: mostra o topo da caixa
      else if (t.bottom > window.innerHeight) { focusLow = true; setTop(stickyTop(input(true))); }   // item abaixo da tela: mostra o fim
    };
    const onBlur = (e: FocusEvent) => { if (!(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) { focusLow = false; fit(); } };
    fit();
    // B-5 (r212): caixa (mensagem de erro, troca de pack, frete aberto) e cabeçalho observados — se mudarem de altura, o `top` acompanha
    const ro = new ResizeObserver(fit); ro.observe(el); if (header) ro.observe(header);
    let raf = 0; const onScroll = () => { if (tightNow || shownNow) { if (!raf) raf = requestAnimationFrame(() => { raf = 0; updateShown(); }); } };
    window.addEventListener("resize", fit); window.addEventListener("scroll", onScroll, { passive: true });
    tablet?.addEventListener?.("change", fit);
    el.addEventListener("focusin", onFocus); el.addEventListener("focusout", onBlur);
    return () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); window.removeEventListener("resize", fit); window.removeEventListener("scroll", onScroll);
      tablet?.removeEventListener?.("change", fit); el.removeEventListener("focusin", onFocus); el.removeEventListener("focusout", onBlur); };
  }, []);

  const ctx = useMemo(() => ({ slot: tight ? slotEl : null, shown: tight && shown, reportHeight }), [tight, slotEl, shown, reportHeight]);
  const boxStyle = top === undefined ? undefined : top === null ? { position: "static" as const, ...(tight ? { marginTop: -reserve } : {}) } : { top };
  return (<CompactSlotContext.Provider value={ctx}>
    {/* onde a compacta é desenhada: PRIMEIRO da coluna, colado sob o cabeçalho enquanto a coluna durar; fica por cima do começo da caixa (margem
        negativa na caixa) sem ocupar lugar e sem pegar clique (pointer-events none; só a compacta aceita). Vazio até os botões da caixa saírem da tela */}
    {tight && <div ref={setSlot} data-testid="caixa-compacta-slot" className="pointer-events-none sticky z-30 hidden md:block" style={{ top: slotTop, height: reserve }} />}
    <div ref={ref} data-testid="caixa-compra" className={`md:sticky md:top-28 ${className ?? ""}`} style={boxStyle}>{children}</div>
    {/* espaço no fim da coluna: a compacta chega ao fim da coluna sem cobrir a parte de baixo da caixa */}
    {tight && <div aria-hidden="true" className="hidden md:block" style={{ height: reserve }} />}
  </CompactSlotContext.Provider>);
}

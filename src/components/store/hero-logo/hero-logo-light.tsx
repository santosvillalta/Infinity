"use client";
import { useEffect, useRef } from "react";

/** Mostrar a arte do topo também no celular (< 640 px)? Hoje não: no celular as categorias sobem (decisão de 01/11/2026).
 *  Para ligar, troque para `true` — o componente passa a aparecer e animar em qualquer largura. */
export const HERO_ART_ON_PHONE = false;
const PHONE_QUERY = "(max-width: 639px)";

/**
 * Arte animada do topo da home: o ∞ da Infinity acendendo (ver `logo-light.ts`). Decoração pura (`aria-hidden`).
 * O motor (`logo-light.ts`) só é baixado no navegador, depois da primeira pintura, e só quando a arte está visível
 * pelo tamanho da tela — no celular, escondida, nada é baixado nem roda.
 */
export function HeroLogoLight({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    let stop: (() => void) | null = null, cancelled = false;
    const phone = window.matchMedia(PHONE_QUERY);
    const sync = () => {
      const want = HERO_ART_ON_PHONE || !phone.matches;
      if (want && !stop) import("./logo-light").then((m) => { if (!cancelled && !stop && (HERO_ART_ON_PHONE || !phone.matches)) stop = m.mountLogoLight(canvas); });
      if (!want && stop) { stop(); stop = null; }
    };
    sync(); phone.addEventListener?.("change", sync);
    return () => { cancelled = true; phone.removeEventListener?.("change", sync); stop?.(); };
  }, []);
  return <canvas ref={ref} aria-hidden="true" className={`${HERO_ART_ON_PHONE ? "block" : "hidden sm:block"} aspect-[560/400] h-auto w-full ${className}`} />;
}

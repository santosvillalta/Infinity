"use client";
import { useEffect, useRef } from "react";

/** Mostrar a arte do topo também no celular (< 640 px)? Sim, pequena e discreta numa faixa baixa (decisão do dono, 01/11/2026:
 *  "deixa essa animação pequena e de uma forma discreta no celular"). Com `false`, ela some no celular e nada é baixado. */
export const HERO_ART_ON_PHONE = true;
const PHONE_QUERY = "(max-width: 639px)";

/**
 * Arte animada do topo da home: o ∞ da Infinity acendendo (ver `logo-light.ts`). Decoração pura (`aria-hidden`).
 * Computador/tablet: o mesmo quadro do antigo painel de LED (440×300), à direita do título. Celular: faixa baixa (440×100).
 * O motor (`logo-light.ts`) só é baixado no navegador, depois da primeira pintura.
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
  const box = HERO_ART_ON_PHONE ? "block aspect-[440/100] sm:aspect-[440/300]" : "hidden aspect-[440/300] sm:block";
  return <canvas ref={ref} aria-hidden="true" className={`${box} h-auto w-full ${className}`} />;
}

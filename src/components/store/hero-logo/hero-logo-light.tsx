"use client";
import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "../brand";

/** Mostrar a arte do topo também no celular (< 768 px)? NÃO desde 19/11/2026 (Arq 42, pedido do dono: "no celular o foco tem que ser os produtos"). Antes (decisão de 01/11/2026:
 *  "deixa essa animação pequena e de uma forma discreta no celular") ela ficava numa faixa baixa. Com `false`, ela some no celular e nada é baixado; `true` devolve a faixa. */
export const HERO_ART_ON_PHONE = false;
const PHONE_QUERY = "(max-width: 767px)";

/** Roda `f` quando o navegador estiver ocioso (depois de hidratar e pintar a página); devolve o cancelamento. */
function whenIdle(f: () => void): () => void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  if (w.requestIdleCallback) { const id = w.requestIdleCallback(f, { timeout: 3000 }); return () => w.cancelIdleCallback?.(id); }
  const id = window.setTimeout(f, 1200); return () => window.clearTimeout(id);
}

/**
 * Arte animada do topo da home: o ∞ da Infinity acendendo (ver `logo-light.ts`). Decoração pura (`aria-hidden`).
 * Computador/tablet: o mesmo quadro do antigo painel de LED (440×300), à direita do título. Celular: faixa baixa (440×100).
 * O motor (`logo-light.ts`) só é baixado no navegador quando ele fica ocioso, depois de hidratar e pintar a página; se o
 * download falhar (rede, versão nova no ar), fica a logo parada, sem erro.
 */
export function HeroLogoLight({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    let stop: (() => void) | null = null, cancelled = false, cancelIdle: (() => void) | null = null;
    const phone = window.matchMedia(PHONE_QUERY);
    const want = () => HERO_ART_ON_PHONE || !phone.matches;
    const sync = () => {
      if (want() && !stop && !cancelIdle) cancelIdle = whenIdle(() => {
        cancelIdle = null;
        import("./logo-light")
          .then((m) => { if (!cancelled && !stop && want()) stop = m.mountLogoLight(canvas); })
          .catch(() => { if (!cancelled) setFailed(true); });
      });
      if (!want()) { cancelIdle?.(); cancelIdle = null; stop?.(); stop = null; }
    };
    sync(); phone.addEventListener?.("change", sync);
    return () => { cancelled = true; phone.removeEventListener?.("change", sync); cancelIdle?.(); stop?.(); };
  }, []);
  const box = HERO_ART_ON_PHONE ? "block aspect-[440/100] md:aspect-[440/300]" : "hidden aspect-[440/300] md:block";
  const still = HERO_ART_ON_PHONE ? "flex aspect-[440/100] md:aspect-[440/300]" : "hidden aspect-[440/300] md:flex";
  if (failed) return (<div aria-hidden="true" className={`${still} items-center justify-center ${className}`}>
    <BrandLogo variant="simbolo" label="" className="h-auto w-1/2 max-w-[18rem]" />
  </div>);
  return <canvas ref={ref} aria-hidden="true" className={`${box} h-auto w-full ${className}`} />;
}

"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { BrandLogo } from "../brand";
import type { LogoHandle } from "./logo-light";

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

/** Botão de pausa: a animação não termina sozinha, então quem quiser precisa poder parar. Em pausa, o ∞ fica montado e parado. */
export function PauseButton({ paused, onToggle }: { paused: boolean; onToggle: () => void }) {
  const label = paused ? "Retomar animação" : "Pausar animação";
  return (<button type="button" onClick={onToggle} aria-label={label} title={label}
    className="absolute right-0 top-0 inline-flex h-8 w-8 items-center justify-center rounded-full border border-st-line bg-st-surface text-st-muted hover:text-st-ink">
    {paused ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
  </button>);
}

/**
 * Arte animada do topo da home: as três cores se encaixando no ∞ da Infinity (ver `logo-light.ts`). Decoração pura (canvas
 * `aria-hidden`). Computador/tablet: quadro 440×300 à direita do título. Celular: faixa baixa (440×100), hoje desligada.
 * O motor (`logo-light.ts`) só é baixado no navegador quando ele fica ocioso, depois de hidratar e pintar a página; se o
 * download falhar (rede, versão nova no ar) ou o navegador
 * der erro ao desenhar, fica a logo parada, sem erro. O botão de pausa aparece junto com o movimento
 * (não aparece com "reduzir movimento", porque aí nada se move).
 */
export function HeroLogoLight({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const handle = useRef<LogoHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    let cancelled = false, broken = false, cancelIdle: (() => void) | null = null;
    const fail = () => { broken = true; if (!cancelled) setFailed(true); };   // não baixou ou não desenhou: fica a logo parada
    const phone = window.matchMedia(PHONE_QUERY), still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const want = () => !broken && (HERO_ART_ON_PHONE || !phone.matches);
    const drop = () => { handle.current?.(); handle.current = null; };
    const sync = () => {
      if (want() && !handle.current && !cancelIdle) cancelIdle = whenIdle(() => {
        cancelIdle = null;
        import("./logo-light")
          .then((m) => { if (!cancelled && !handle.current && want()) { handle.current = m.mountLogoLight(canvas, undefined, fail); setPaused(false); setMounted(true); } })
          .catch(fail);
      });
      if (!want()) { cancelIdle?.(); cancelIdle = null; drop(); setMounted(false); }
    };
    const motion = () => setReduced(still.matches);
    motion(); sync(); phone.addEventListener?.("change", sync); still.addEventListener?.("change", motion);
    return () => { cancelled = true; phone.removeEventListener?.("change", sync); still.removeEventListener?.("change", motion); cancelIdle?.(); drop(); };
  }, []);
  const toggle = () => { handle.current?.setPaused(!paused); setPaused(!paused); };
  const box = HERO_ART_ON_PHONE ? "block aspect-[440/100] md:aspect-[440/300]" : "hidden aspect-[440/300] md:block";
  const still = HERO_ART_ON_PHONE ? "flex aspect-[440/100] md:aspect-[440/300]" : "hidden aspect-[440/300] md:flex";
  if (failed) return (<div aria-hidden="true" className={`${still} items-center justify-center ${className}`}>
    <BrandLogo variant="simbolo" label="" className="h-auto w-1/2 max-w-[18rem]" />
  </div>);
  return (<div className={`relative ${box} h-auto w-full ${className}`}>
    <canvas ref={ref} aria-hidden="true" className="absolute inset-0 h-full w-full" />
    {mounted && !reduced && <PauseButton paused={paused} onToggle={toggle} />}
  </div>);
}

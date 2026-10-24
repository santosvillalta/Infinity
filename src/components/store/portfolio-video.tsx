"use client";
import { useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

/**
 * Vídeo de um Trabalho (D-2, D-5): sem som, em repetição, só toca quando o cliente TOCA (economiza dados no celular; nada se mexe sozinho —
 * respeita quem pede menos movimento). `preload="metadata"` + capa; botão de pausar sempre à vista enquanto toca (WCAG 2.2.2). Sem os
 * controles nativos de volume: o vídeo já chega sem trilha de som. Um botão só alterna tocar/pausar (o foco não se perde).
 */
export function PortfolioVideo({ src, poster, alt, width, height, durationMs, className }: {
  src: string; poster: string | null; alt: string; width: number; height: number; durationMs: number | null; className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const toggle = () => { const v = ref.current; if (!v) return; if (v.paused) void v.play().catch(() => setPlaying(false)); else v.pause(); };
  const secs = durationMs ? `${Math.round(durationMs / 1000)} s` : null;
  return (<div className={`relative overflow-hidden bg-[#0c0d10] ${className ?? ""}`}>
    <video ref={ref} src={src} poster={poster ?? undefined} width={width} height={height} muted loop playsInline preload="metadata"
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} aria-label={alt} className="block h-full w-full object-contain" />
    {/* UM botão só (revisão do #129): o foco fica nele ao tocar e ao pausar; o rótulo e aria-pressed dizem o estado */}
    <button type="button" onClick={toggle} aria-pressed={playing} aria-label={playing ? `Pausar o vídeo: ${alt}` : `Tocar o vídeo: ${alt}`}
      className={playing ? "absolute bottom-3 left-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-black/75 px-4 text-sm font-semibold text-white"
        : "absolute inset-0 grid place-items-center"}>
      {playing ? <><Pause className="h-4 w-4 fill-current" aria-hidden />Pausar</>
        : <span className="grid h-14 w-14 place-items-center rounded-full bg-white/95 text-[#111] shadow-lg"><Play className="ml-0.5 h-6 w-6 fill-current" aria-hidden /></span>}
    </button>
    {secs && <span className="pointer-events-none absolute bottom-3 right-3 rounded-md bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">{secs}</span>}
  </div>);
}

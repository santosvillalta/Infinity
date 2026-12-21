"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { SafeImg } from "./safe-img";
import { autoplayAllowed, pickPlaying, SCROLL_VIDEO, type ScrollVideoEnv } from "@/lib/scroll-video-policy";

/**
 * Vídeo que TOCA SOZINHO AO ROLAR (pedido do dono, 21/12/2026: "como se já estivesse tocando, é assim que o Mercado Livre faz").
 * Regras em `src/lib/scroll-video-policy.ts` (PESQUISA_VIDEOS_VERTICAIS.md §11.2): sem som, começa com ≥ 60% visível, para ao sair da tela e com a
 * aba escondida, no máximo 1 tocando no celular (3 no computador), repete 3 vezes e para na capa com ▶, UM botão (tocar/pausar, alvo ≥ 44 px).
 * Capa = `<img>` leve (nunca o `poster` do <video>); o arquivo só começa a baixar quando está a ~1/3 de tela de aparecer. Com "reduzir movimento",
 * economia de dados, conexão 2G ou o navegador recusando (iPhone em baixa energia): só a capa + botão, e nada de vídeo é baixado até a pessoa tocar.
 * Uma versão só do arquivo (540 px, ~1 Mbps, H.264, sem som, faststart) em celular e computador.
 */
type Inst = {
  id: string; el: HTMLElement; v: HTMLVideoElement; src: string;
  ratio: number; plays: number; pausedByUser: boolean; manual: boolean; blocked: boolean; loaded: boolean;
  ui: (p: { playing?: boolean; idle?: boolean; note?: string | null }) => void;
};
const registry = new Set<Inst>();
let frame = 0;
let listening = false;

function readEnv(): ScrollVideoEnv {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return { reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches, saveData: !!c?.saveData, effectiveType: c?.effectiveType ?? null };
}
const whyNoAuto = (e: ScrollVideoEnv) => e.reducedMotion ? "Reduzir movimento: toque para ver" : e.saveData ? "Economia de dados: toque para ver" : "Conexão lenta: toque para ver";

function schedule() {
  if (typeof window === "undefined" || frame) return;
  frame = requestAnimationFrame(() => { frame = 0; update(); });
}
function ensureSrc(i: Inst, preload: "metadata" | "auto") {
  if (!i.loaded) { i.v.preload = preload; i.v.src = i.src; i.loaded = true; i.v.load(); } else if (preload === "auto") i.v.preload = "auto";
}
function start(i: Inst) {
  if (!i.v.paused && !i.v.ended) return;
  ensureSrc(i, "auto");
  const p = i.v.play();
  if (p && p.catch) p.catch((e: unknown) => {
    const name = (e as { name?: string })?.name;
    if (name === "AbortError") return;                       // pausou no meio do começo: normal ao rolar rápido
    i.blocked = true;                                         // navegador recusou (iPhone em baixa energia etc.): fica a capa + botão
    i.ui({ playing: false, idle: true, note: name === "NotAllowedError" ? "O navegador não deixou iniciar sozinho: toque para ver" : "Não foi possível carregar o vídeo: toque para tentar" });
  });
}
function update() {
  const env = readEnv(); const auto = autoplayAllowed(env);
  const list = [...registry];
  const playing = new Set(pickPlaying(list.map((i) => { const r = i.el.getBoundingClientRect();
    return { id: i.id, ratio: i.ratio, centerY: (r.top + r.bottom) / 2, plays: i.plays, pausedByUser: i.pausedByUser || i.blocked, manual: i.manual }; }),
  { auto, viewportHeight: innerHeight, viewportWidth: innerWidth }));
  for (const i of list) {
    if (playing.has(i.id)) { if (i.v.paused) start(i); }
    else {
      if (!i.v.paused) i.v.pause();
      if (!auto && !i.manual && !i.loaded) i.ui({ idle: true, note: whyNoAuto(env) });
    }
  }
}
function onVisibility() { if (document.hidden) { for (const i of registry) if (!i.v.paused) i.v.pause(); } else schedule(); }
function listen(on: boolean) {
  if (on === listening) return; listening = on;
  const f = on ? addEventListener : removeEventListener;
  f("scroll", schedule, { passive: true }); f("resize", schedule);
  (on ? document.addEventListener : document.removeEventListener).call(document, "visibilitychange", onVisibility);
}

/** Foco POR DENTRO da caixa (WCAG 2.4.7): a caixa tem overflow-hidden e cortaria o contorno de fora; `!` vence o `.store :focus-visible` global (offset +3px). Branco com fundo escuro por baixo: aparece em vídeo claro e escuro. */
const FOCUS = "focus-visible:!outline-white focus-visible:!outline-offset-[-6px] focus-visible:shadow-[inset_0_0_0_8px_rgba(0,0,0,0.55)]";

export function ScrollVideo({ src, poster, alt, width, height, durationMs, className, fit = "contain" }: {
  src: string; poster: string | null; alt: string; width: number; height: number; durationMs: number | null; className?: string; fit?: "cover" | "contain";
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const inst = useRef<Inst | null>(null);
  const [ui, setUi] = useState<{ playing: boolean; idle: boolean; note: string | null }>({ playing: false, idle: false, note: null });

  useEffect(() => {
    const el = box.current; const v = vid.current; if (!el || !v) return;
    v.muted = true;
    const i: Inst = { id, el, v, src, ratio: 0, plays: 0, pausedByUser: false, manual: false, blocked: false, loaded: false,
      ui: (p) => setUi((s) => {
        const n = { playing: p.playing ?? s.playing, idle: p.idle ?? s.idle, note: p.note === undefined ? s.note : p.note };
        return n.playing === s.playing && n.idle === s.idle && n.note === s.note ? s : n;       // sem mudança = sem nova renderização (o scroll chama isto toda hora)
      }) };
    inst.current = i; registry.add(i); listen(true);
    const onPlaying = () => i.ui({ playing: true, idle: false, note: null });
    const onPause = () => i.ui({ playing: false });
    const onEnded = () => {
      i.plays += 1;
      if (i.plays < SCROLL_VIDEO.maxLoops) { v.currentTime = 0; start(i); }
      else i.ui({ playing: false, idle: true, note: "Fim: toque para ver de novo" });
    };
    v.addEventListener("playing", onPlaying); v.addEventListener("pause", onPause); v.addEventListener("ended", onEnded);
    const ioPlay = new IntersectionObserver((es) => { for (const e of es) i.ratio = e.intersectionRatio; schedule(); }, { threshold: [...SCROLL_VIDEO.thresholds] });
    const ioLoad = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting && !i.loaded && autoplayAllowed(readEnv())) ensureSrc(i, "metadata");
    }, { rootMargin: SCROLL_VIDEO.preloadMargin });
    ioPlay.observe(el); ioLoad.observe(el);
    return () => {
      ioPlay.disconnect(); ioLoad.disconnect();
      v.removeEventListener("playing", onPlaying); v.removeEventListener("pause", onPause); v.removeEventListener("ended", onEnded);
      v.pause(); registry.delete(i); if (registry.size === 0) listen(false);
    };
  }, [id, src]);

  const toggle = () => {
    const i = inst.current; if (!i) return;
    if (!i.v.paused && !i.v.ended) { i.pausedByUser = true; i.v.pause(); i.ui({ playing: false, idle: true, note: null }); return; }
    i.pausedByUser = false; i.manual = true; i.blocked = false; i.plays = 0; i.ui({ idle: false, note: null }); start(i);
  };
  const secs = durationMs ? `${Math.round(durationMs / 1000)} s` : null;
  const { playing, idle, note } = ui;
  return (<div ref={box} className={`relative overflow-hidden bg-[#0c0d10] ${className ?? ""}`}>
    {/* capa: imagem leve (o vídeo nunca é o maior elemento da página); some quando o vídeo começa */}
    {poster && <SafeImg src={poster} alt="" width={width} height={height} loading="lazy" decoding="async" fallback={null}
      className={`absolute inset-0 h-full w-full ${fit === "cover" ? "object-cover" : "object-contain"}`} />}
    <video ref={vid} width={width} height={height} muted playsInline preload="none" aria-label={`${alt} (vídeo sem som)`}
      className={`absolute inset-0 h-full w-full ${fit === "cover" ? "object-cover" : "object-contain"} transition-opacity duration-200 ${playing ? "opacity-100" : "opacity-0"}`} />
    {/* UM botão só: tocar/pausar (o foco não se perde); o rótulo e aria-pressed dizem o estado */}
    <button type="button" onClick={toggle} aria-pressed={playing} aria-label={playing ? `Pausar o vídeo: ${alt}` : `Tocar o vídeo: ${alt}`}
      className={`${FOCUS} ${playing ? "absolute bottom-3 left-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-black/75 px-4 text-sm font-semibold text-white"
        : idle ? "absolute inset-0 grid place-items-center" : "absolute bottom-3 left-3 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-black/60 text-white"}`}>
      {playing ? <><Pause className="h-4 w-4 fill-current" aria-hidden />Pausar</>
        : idle ? <span className="grid h-14 w-14 place-items-center rounded-full bg-white/95 text-[#111] shadow-lg"><Play className="ml-0.5 h-6 w-6 fill-current" aria-hidden /></span>
          : <Play className="h-4 w-4 fill-current" aria-hidden />}
    </button>
    {idle && note && <span className="pointer-events-none absolute inset-x-3 top-3 rounded-lg bg-black/70 px-2.5 py-1 text-xs font-medium text-white">{note}</span>}
    {secs && <span className="pointer-events-none absolute bottom-3 right-3 rounded-md bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">{secs}</span>}
  </div>);
}

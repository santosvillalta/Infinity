"use client";
import { useCallback, useRef, useState } from "react";
import { Play, ZoomIn } from "lucide-react";
import { ProductArt } from "../product-tile";
import { SafeImg } from "../safe-img";
import { ScrollVideo } from "../scroll-video";
import { photoSrcSet, photoVariantUrl } from "../photo-srcset";
import type { TileArt } from "../tile-model";
import { PhotoViewer } from "./photo-viewer";

/** Galeria sem biblioteca. Proporção fixa (sem layout shift). 1 imagem → sem controles; várias → miniaturas
 *  acessíveis (botões com rótulo, estado selecionado, setas ←/→ e ↑/↓). Sem foto → ilustração identificada como tal.
 *  Clicar/tocar na foto principal abre a ampliação em tela cheia (`PhotoViewer`, pedido do dono 17/11/2026).
 *  VÍDEOS (docs/03-funcionalidades/VIDEO_NO_PRODUTO.md): entram DEPOIS de todas as fotos — a 1ª mídia é sempre foto (é ela o LCP; o vídeo nem entra
 *  na página até alguém escolher a miniatura) — e tocam ao aparecer pelas regras do `ScrollVideo` (mudo, só a capa com internet fraca, botão Pausar). */
export type GalleryVideo = { id: string; src: string; poster: string; width: number; height: number; durationMs: number; alt: string };
export function ProductGallery({ images, videos: allVideos = [], name, art }: { images: { url: string; alt: string | null }[]; videos?: GalleryVideo[]; name: string; art: TileArt }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);     // a foto atual não carregou → sem botão de ampliar sobre a ilustração
  const opener = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  // devolve o foco ao botão; se ele sumiu (a foto atual não carregou), à moldura da foto — nunca ao <body>
  const closeViewer = useCallback(() => { setOpen(false); window.requestAnimationFrame(() => (opener.current ?? frame.current)?.focus()); }, []);
  const videos = images.length ? allVideos : [];            // sem nenhuma foto, vídeo não aparece (o vídeo nunca é a 1ª mídia)
  const total = images.length + videos.length;
  const video = index >= images.length ? videos[index - images.length] : undefined;
  const current = video ? undefined : images[index];
  const go = (i: number) => setIndex((i + total) % total);

  const many = total > 1;
  // computador (lg, Arq 23): miniaturas numa coluna estreita em pé à esquerda da foto; celular/tablet: fileira embaixo
  return (<div className={many ? "lg:grid lg:grid-cols-[5.25rem_minmax(0,1fr)] lg:gap-2" : undefined}>
    <div ref={frame} tabIndex={-1} className="relative aspect-[4/3] overflow-hidden rounded-[1.25rem] border border-st-line bg-st-soft md:aspect-square lg:col-start-2 lg:row-start-1 lg:aspect-[4/3] dark:bg-[#2c2f36]">
      {video
        ? <ScrollVideo key={video.id} src={video.src} poster={video.poster} alt={video.alt} width={video.width} height={video.height} durationMs={video.durationMs} fit="contain" className="h-full w-full" />
        : current
        ? <>
          <SafeImg src={current.url} srcSet={photoSrcSet(current.url, 1280, 480)} sizes="(min-width: 1024px) 50vw, (min-width: 768px) 70vw, 100vw" alt={current.alt ?? name} className="h-full w-full object-contain" fetchPriority="high" decoding="async"
            onFailedChange={setBroken} fallback={<ProductArt kind={art} className="h-full w-full p-[12%]" />} />
          {/* botão sobre a foto toda (cursor de lupa no computador); a dica fica SEMPRE visível — nada depende de hover */}
          {!broken && <button ref={opener} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
            className="absolute inset-0 cursor-zoom-in rounded-[inherit] focus-visible:rounded-[inherit]! focus-visible:outline-offset-[-4px]!">
            <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-st-surface/90 px-3 py-1.5 text-xs font-medium text-st-ink shadow-sm">
              <ZoomIn className="h-4 w-4" aria-hidden />
              <span className="[@media(pointer:coarse)]:hidden">Clique para ampliar</span><span className="hidden [@media(pointer:coarse)]:inline">Toque para ampliar</span>
            </span>
            <span className="sr-only">{`: ${current.alt ?? name}`}</span>
          </button>}
          {open && <PhotoViewer images={images} index={index} name={name} onIndexChange={setIndex} onClose={closeViewer} />}
        </>
        : <>
          <ProductArt kind={art} className="h-full w-full p-[12%]" />
          <span className="absolute bottom-3 left-3 rounded-full bg-st-surface/90 px-2.5 py-1 text-xs text-st-muted">Ilustração — foto do produto em breve</span>
        </>}
    </div>
    {/* coluna das miniaturas não estica a linha: rola dentro da altura da foto. Folga de 6 px em volta (p-1.5) para o anel de
        foco (2 px + 3 px de afastamento) não ser cortado pela rolagem (r210 M-2). */}
    {many && <div className="relative lg:col-start-1 lg:row-start-1"><div role="group" aria-label={videos.length ? "Fotos e vídeos do produto" : "Fotos do produto"} className="-mx-1.5 mt-1.5 flex gap-2 overflow-x-auto p-1.5 lg:absolute lg:inset-0 lg:mx-0 lg:mt-0 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden"
      onKeyDown={(e) => {
        // ↑/↓ só com a coluna em pé (computador); na fileira deitada elas continuam rolando a página (r210 B-2)
        const vertical = typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
        if (e.key === "ArrowRight" || (vertical && e.key === "ArrowDown")) { e.preventDefault(); go(index + 1); }
        if (e.key === "ArrowLeft" || (vertical && e.key === "ArrowUp")) { e.preventDefault(); go(index - 1); } }}>
      {images.map((img, i) => (
        <button key={img.url} type="button" onClick={() => setIndex(i)} aria-pressed={i === index} aria-label={`Foto ${i + 1} de ${images.length}`}
          className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-st-soft transition-colors sm:h-20 sm:w-20 lg:h-[4.5rem] lg:w-[4.5rem] ${i === index ? "border-st-ink" : "border-transparent hover:border-st-line-strong"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoVariantUrl(img.url, 320) ?? img.url} alt="" loading="lazy" className="h-full w-full object-cover" />
        </button>))}
      {videos.map((v, j) => { const i = images.length + j; return (
        <button key={v.id} type="button" onClick={() => setIndex(i)} aria-pressed={i === index} aria-label={`Vídeo ${j + 1} de ${videos.length}: ${v.alt}`}
          className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-[#0c0d10] transition-colors sm:h-20 sm:w-20 lg:h-[4.5rem] lg:w-[4.5rem] ${i === index ? "border-st-ink" : "border-transparent hover:border-st-line-strong"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={v.poster} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          <span aria-hidden className="absolute inset-0 grid place-items-center"><span className="grid h-7 w-7 place-items-center rounded-full bg-white/90 text-[#111]"><Play className="ml-px h-3.5 w-3.5 fill-current" /></span></span>
        </button>); })}
    </div></div>}
  </div>);
}

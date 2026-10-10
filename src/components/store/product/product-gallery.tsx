"use client";
import { useState } from "react";
import { ProductArt } from "../product-tile";
import { SafeImg } from "../safe-img";
import type { TileArt } from "../tile-model";

/** Galeria sem biblioteca. Proporção fixa (sem layout shift). 1 imagem → sem controles; várias → miniaturas
 *  acessíveis (botões com rótulo, estado selecionado, setas ←/→). Sem foto → ilustração identificada como tal. */
export function ProductGallery({ images, name, art }: { images: { url: string; alt: string | null }[]; name: string; art: TileArt }) {
  const [index, setIndex] = useState(0);
  const current = images[index];
  const go = (i: number) => setIndex((i + images.length) % images.length);

  return (<div>
    <div className="relative aspect-[4/3] overflow-hidden rounded-[1.25rem] border border-st-line bg-st-soft lg:aspect-square dark:bg-[#2c2f36]">
      {current
        ? <SafeImg src={current.url} alt={current.alt ?? name} className="h-full w-full object-contain" fetchPriority="high" decoding="async"
          fallback={<ProductArt kind={art} className="h-full w-full p-[12%]" />} />
        : <>
          <ProductArt kind={art} className="h-full w-full p-[12%]" />
          <span className="absolute bottom-3 left-3 rounded-full bg-st-surface/90 px-2.5 py-1 text-xs text-st-muted">Ilustração — foto do produto em breve</span>
        </>}
    </div>
    {images.length > 1 && <div role="group" aria-label="Fotos do produto" className="mt-3 flex gap-2 overflow-x-auto pb-1"
      onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(index + 1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(index - 1); } }}>
      {images.map((img, i) => (
        <button key={img.url} type="button" onClick={() => setIndex(i)} aria-pressed={i === index} aria-label={`Foto ${i + 1} de ${images.length}`}
          className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-st-soft transition-colors sm:h-20 sm:w-20 ${i === index ? "border-st-ink" : "border-transparent hover:border-st-line-strong"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img.url} alt="" loading="lazy" className="h-full w-full object-cover" />
        </button>))}
    </div>}
  </div>);
}

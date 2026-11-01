"use client";
import { useState } from "react";
import { ProductArt } from "../product-tile";
import { SafeImg } from "../safe-img";
import type { TileArt } from "../tile-model";

/** Galeria sem biblioteca. Proporção fixa (sem layout shift). 1 imagem → sem controles; várias → miniaturas
 *  acessíveis (botões com rótulo, estado selecionado, setas ←/→ e ↑/↓). Sem foto → ilustração identificada como tal. */
export function ProductGallery({ images, name, art }: { images: { url: string; alt: string | null }[]; name: string; art: TileArt }) {
  const [index, setIndex] = useState(0);
  const current = images[index];
  const go = (i: number) => setIndex((i + images.length) % images.length);

  const many = images.length > 1;
  // computador (lg, Arq 23): miniaturas numa coluna estreita em pé à esquerda da foto; celular/tablet: fileira embaixo
  return (<div className={many ? "lg:grid lg:grid-cols-[5.25rem_minmax(0,1fr)] lg:gap-2" : undefined}>
    <div className="relative aspect-[4/3] overflow-hidden rounded-[1.25rem] border border-st-line bg-st-soft md:aspect-square lg:col-start-2 lg:row-start-1 lg:aspect-[4/3] dark:bg-[#2c2f36]">
      {current
        ? <SafeImg src={current.url} alt={current.alt ?? name} className="h-full w-full object-contain" fetchPriority="high" decoding="async"
          fallback={<ProductArt kind={art} className="h-full w-full p-[12%]" />} />
        : <>
          <ProductArt kind={art} className="h-full w-full p-[12%]" />
          <span className="absolute bottom-3 left-3 rounded-full bg-st-surface/90 px-2.5 py-1 text-xs text-st-muted">Ilustração — foto do produto em breve</span>
        </>}
    </div>
    {/* coluna das miniaturas não estica a linha: rola dentro da altura da foto. Folga de 6 px em volta (p-1.5) para o anel de
        foco (2 px + 3 px de afastamento) não ser cortado pela rolagem (r210 M-2). */}
    {many && <div className="relative lg:col-start-1 lg:row-start-1"><div role="group" aria-label="Fotos do produto" className="-mx-1.5 mt-1.5 flex gap-2 overflow-x-auto p-1.5 lg:absolute lg:inset-0 lg:mx-0 lg:mt-0 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden"
      onKeyDown={(e) => {
        // ↑/↓ só com a coluna em pé (computador); na fileira deitada elas continuam rolando a página (r210 B-2)
        const vertical = typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
        if (e.key === "ArrowRight" || (vertical && e.key === "ArrowDown")) { e.preventDefault(); go(index + 1); }
        if (e.key === "ArrowLeft" || (vertical && e.key === "ArrowUp")) { e.preventDefault(); go(index - 1); } }}>
      {images.map((img, i) => (
        <button key={img.url} type="button" onClick={() => setIndex(i)} aria-pressed={i === index} aria-label={`Foto ${i + 1} de ${images.length}`}
          className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-st-soft transition-colors sm:h-20 sm:w-20 lg:h-[4.5rem] lg:w-[4.5rem] ${i === index ? "border-st-ink" : "border-transparent hover:border-st-line-strong"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img.url} alt="" loading="lazy" className="h-full w-full object-cover" />
        </button>))}
    </div></div>}
  </div>);
}

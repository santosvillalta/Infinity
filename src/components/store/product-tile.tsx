import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { partnerPrice } from "@/modules/partners/partner-price";
import { TemplateText } from "./partner/partner-bits";
import { PartnerPriceTag, PartnershipSeal } from "./partner/partner-price-tag";
import type { ProductPartner } from "./partner/partner-ui";
import { Price } from "./ui";
import { SafeImg } from "./safe-img";
import { photoSrcSet } from "./photo-srcset";
import { tileVisibilityClass, type TileArt, type TileItem } from "./tile-model";

/** Ilustração neutra de tipo de peça — usada quando não há foto. Não representa um produto específico. */
export function ProductArt({ kind, className }: { kind: TileArt; className?: string }) {
  const dots = (cols: number, rows: number, x0: number, y0: number, step: number, r: number) =>
    Array.from({ length: cols * rows }, (_, i) => <circle key={i} cx={x0 + (i % cols) * step} cy={y0 + Math.floor(i / cols) * step} r={r} fill="#f6f2e9" opacity={0.35 + ((i * 7) % 10) / 16} />);
  return (<svg viewBox="0 0 160 120" className={className} aria-hidden="true" focusable="false">
    {kind === "pixel" && <g>{[0, 1, 2].map((i) => <g key={i} transform={`translate(${34 + i * 34} 38)`}>
      <rect width="24" height="24" rx="4" fill="#1a1c21" /><circle cx="12" cy="12" r="6.5" fill="#f6f2e9" opacity={0.6 + i * 0.15} />
      <rect x="5" y="26" width="2.5" height="16" fill="#8a8f99" /><rect x="16.5" y="26" width="2.5" height="16" fill="#8a8f99" /></g>)}</g>}
    {kind === "module" && <g><rect x="22" y="22" width="116" height="76" rx="8" fill="#1a1c21" />{dots(10, 6, 31, 31, 11, 3.2)}</g>}
    {kind === "card" && <g><rect x="24" y="28" width="112" height="64" rx="6" fill="#1f3a2c" /><rect x="40" y="42" width="30" height="30" rx="3" fill="#15171c" />
      <rect x="80" y="42" width="18" height="12" rx="2" fill="#15171c" /><rect x="80" y="60" width="18" height="12" rx="2" fill="#15171c" />
      <rect x="108" y="36" width="20" height="48" rx="2" fill="#d9d4c7" />{[0, 1, 2, 3, 4].map((i) => <rect key={i} x={30 + i * 10} y="86" width="6" height="6" fill="#c9a95a" />)}</g>}
    {kind === "kit" && <g><rect x="28" y="40" width="104" height="58" rx="8" fill="#1a1c21" /><rect x="28" y="30" width="104" height="16" rx="6" fill="#3a3d45" />
      <rect x="40" y="54" width="22" height="30" rx="3" fill="#f6f2e9" opacity="0.8" /><rect x="68" y="54" width="22" height="30" rx="3" fill="#f6f2e9" opacity="0.55" /><rect x="96" y="54" width="22" height="30" rx="3" fill="#f6f2e9" opacity="0.7" /></g>}
    {kind === "chip" && <g><rect x="52" y="32" width="56" height="56" rx="6" fill="#1a1c21" /><circle cx="62" cy="42" r="3" fill="#6b707a" />
      {[0, 1, 2, 3, 4].map((i) => <g key={i} fill="#9ca0a8"><rect x={58 + i * 10} y="24" width="4" height="8" /><rect x={58 + i * 10} y="88" width="4" height="8" /><rect x="44" y={38 + i * 10} width="8" height="4" /><rect x="108" y={38 + i * 10} width="8" height="4" /></g>)}</g>}
    {kind === "psu" && <g><rect x="20" y="36" width="120" height="50" rx="4" fill="#b8bcc3" /><rect x="20" y="36" width="120" height="8" rx="3" fill="#cfd2d7" />
      {Array.from({ length: 9 }, (_, i) => <rect key={i} x={30 + i * 8} y="52" width="3.5" height="26" rx="1.5" fill="#8f949c" />)}
      <rect x="108" y="50" width="26" height="30" rx="2" fill="#1a1c21" />{[0, 1, 2].map((i) => <circle key={i} cx="121" cy={56 + i * 9} r="2.6" fill="#c9a95a" />)}</g>}
    {kind === "cable" && <g><rect x="18" y="46" width="26" height="28" rx="3" fill="#1a1c21" /><rect x="116" y="46" width="26" height="28" rx="3" fill="#1a1c21" />
      <path d="M44 54 C 74 30, 86 90, 116 66" stroke="#9aa0a8" strokeWidth="16" fill="none" strokeLinecap="butt" />
      {[-5, 0, 5].map((d) => <path key={d} d="M44 54 C 74 30, 86 90, 116 66" transform={`translate(0 ${d})`} stroke="#c3c7cd" strokeWidth="1" fill="none" />)}</g>}
  </svg>);
}

/** Largura do cartão por tela (celular: 2 colunas; md: 3 no catálogo; lg+: cerca de 300 px) — o navegador escolhe a variante (320/480/640) pelo DPR. */
/** `wide` (home, relacionados): 2 colunas abaixo de lg, 4 a partir de lg (~300 px). `sidebar` (catálogo/busca): 2 colunas, 3 a partir de md, ~300 px a partir de lg. */
const TILE_SIZES = { wide: "(min-width: 1024px) 300px, 50vw", sidebar: "(min-width: 1024px) 300px, (min-width: 768px) 33vw, 50vw" } as const;

/** `priority` (Arq 42, r238 M1): foto carregada já (eager + fetchPriority alta) — só para os cartões que aparecem na 1ª tela do celular (candidatos a LCP);
 *  os outros continuam lazy. A foto exibida é a variante leve do `srcSet` (`/fotos/v1/<largura>/…`); `src` segue sendo o original (plano B).
 *
 *  Card de produto expansivo — componente genérico (não sabe se o item é real ou exemplo).
 *  Desktop com hover, e foco por teclado: cresce 3%, sobe 4px, a imagem amplia e uma faixa com a descrição curta
 *  sobe DENTRO da área da imagem — não cobre outro card nem empurra o layout, mesmo em grade de várias linhas.
 *  Toque: sem faixa extra; nome, aplicação, preço e disponibilidade estão sempre visíveis. */
/** `partner` (Arq 49, PR 3): só para quem veio pelo link — preço cortado, valor da parceria e selo; sem ele, o cartão é o de sempre. */
export function ProductTile({ item, priority = false, layout = "wide", partner = null }: { item: TileItem; priority?: boolean; layout?: "wide" | "sidebar"; partner?: ProductPartner | null }) {
  const deal = partner && !item.demo ? partnerPrice(item.priceCents, partner.percent) : null;
  const srcSet = photoSrcSet(item.imageUrl, 640);
  return (<Link href={item.href} className="st-product">
    {/* no tema escuro o fundo clareia um pouco para peças escuras (placas, CIs) não sumirem */}
    <div className="relative aspect-[4/3] overflow-hidden rounded-t-[inherit] bg-st-soft dark:bg-[#2c2f36]">
      {item.imageUrl
        ? <SafeImg src={item.imageUrl} srcSet={srcSet} sizes={srcSet ? TILE_SIZES[layout] : undefined} alt={item.imageAlt ?? item.name} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} decoding="async" className="st-zoom h-full w-full object-contain"
          fallback={<ProductArt kind={item.art} className="st-zoom h-full w-full" />} />
        : <ProductArt kind={item.art} className="st-zoom h-full w-full" />}
      {item.demo && <span className="absolute left-3 top-3 rounded-full border border-dashed border-st-line-strong bg-st-surface/90 px-2 py-0.5 text-[0.7rem] font-medium text-st-muted">Exemplo</span>}
      <div className="st-product-more">
        {item.summary && <p className="line-clamp-2 text-[0.82rem] leading-snug text-st-muted">{item.summary}</p>}
        <span className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-semibold">Ver produto<ArrowRight className="st-shift h-4 w-4" aria-hidden /></span>
      </div>
    </div>
    <div className="flex flex-1 flex-col p-3.5 sm:p-4">
      {item.categoryName && <p className="truncate text-xs text-st-muted">{item.categoryName}</p>}
      {/* celular/tablet (< lg): nome em até 3 linhas — os nomes técnicos são longos e o que identifica a peça (P3.9, Outdoor) vem no meio */}
      <p className="mt-1 line-clamp-3 text-[0.93rem] font-medium leading-snug sm:text-[0.95rem] lg:line-clamp-2 lg:min-h-[2.6em]">{item.name}</p>
      {item.application && <p className="mt-2 truncate text-xs text-st-muted">{item.application}</p>}
      <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 pt-3">
        {item.demo ? <span className="text-sm text-st-muted">Preço a definir</span>
          : partner && deal ? <span className="grid w-full gap-1"><PartnerPriceTag price={deal} />
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-green-800 dark:text-green-300">
              {partner.seal && <PartnershipSeal name={partner.name} logo={partner.logo ?? null} symbol decorative />}
              <span>{partner.text ? <TemplateText template={partner.text} values={{ parceiro: partner.name, desconto: `${partner.percent}%` }} /> : `com a parceria ${partner.name}`}</span></span></span>
          : <Price cents={item.priceCents} regular={item.regularCents} onSale={item.onSale} />}
        {item.availabilityLabel && <span className="inline-flex items-center gap-1.5 text-xs text-st-muted">
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${item.purchasable ? "bg-[var(--st-g-ui)]" : "bg-st-line-strong"}`} />{item.availabilityLabel}</span>}
      </div>
      {/* Arq 42: botão visível no celular/tablet (< lg), onde não há hover. É só aparência do cartão (o cartão inteiro já é o link):
          `aria-hidden` para o nome acessível do link não repetir "Ver produto". No computador, a faixa de hover continua como estava. */}
      <span aria-hidden="true" data-testid="tile-cta" className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-st-ink px-4 text-sm font-semibold text-st-bg lg:hidden">Ver produto<ArrowRight className="h-4 w-4" aria-hidden /></span>
    </div>
  </Link>);
}

/** Grade de produtos. `mobileLimit` / `desktopLimit` limitam quantos cartões aparecem abaixo / a partir de `lg` (ver `tileVisibilityClass`).
 *  `layout="sidebar"`: grade ao lado dos filtros do catálogo (3 colunas no desktop). */
export function TileGrid({ items, mobileLimit, desktopLimit, priorityCount = 0, layout = "wide", partner = null }: { partner?: ProductPartner | null; items: TileItem[]; mobileLimit?: number; desktopLimit?: number; priorityCount?: number; layout?: "wide" | "sidebar" }) {
  const cols = layout === "sidebar" ? "grid-cols-2 md:grid-cols-3" : "grid-cols-2 lg:grid-cols-4";
  return (<ul className={`grid ${cols} gap-3 sm:gap-4 lg:gap-5`}>
    {items.map((i, n) => <li key={i.key} className={tileVisibilityClass(n, mobileLimit, desktopLimit)}><ProductTile item={i} priority={n < priorityCount} layout={layout} partner={partner} /></li>)}
  </ul>);
}

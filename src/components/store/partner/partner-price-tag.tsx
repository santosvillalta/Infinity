import { Handshake } from "lucide-react";
import { BrandLogo } from "@/components/store/brand";
import { formatBRL } from "@/lib/money";
import type { LookLogo } from "@/modules/partners/partner-look";
import type { PartnerPrice } from "@/modules/partners/partner-price";
import { PartnerLogo } from "./partner-bits";

/**
 * O preço cortado e o selo da parceria (Arq 49, PR 3 — docs/03-funcionalidades/LINK_PARCEIRO.md §17; desenho aprovado pelo dono em 21/12, selo A).
 * Os valores chegam PRONTOS de `partner-price.ts`. Leitor de tela: "de R$ X por R$ Y" (nada depende do risco nem da cor).
 */
const SIZES = {
  hero: { wrap: "gap-x-3", old: "text-lg", now: "text-[2.4rem] leading-none tracking-tight sm:text-[2.6rem]" },
  bar: { wrap: "gap-x-2", old: "text-sm", now: "text-lg leading-tight" },
  compact: { wrap: "gap-x-2", old: "text-sm", now: "text-[1.4rem] leading-tight" },
  card: { wrap: "gap-x-2", old: "text-sm", now: "text-base" },
  line: { wrap: "gap-x-2 justify-end", old: "text-xs", now: "" },
  option: { wrap: "gap-x-1.5", old: "text-xs", now: "text-sm" },
} as const;

export function PartnerPriceTag({ price, size = "card", className = "" }: { price: PartnerPrice; size?: keyof typeof SIZES; className?: string }) {
  const s = SIZES[size];
  return (<span className={`inline-flex flex-wrap items-baseline tabular-nums ${s.wrap} ${className}`} data-testid="preco-parceria">
    <span className="sr-only">de </span><s className={`font-normal text-st-muted ${s.old}`}>{formatBRL(price.fullCents)}</s>
    <span className="sr-only"> por </span><span className={`whitespace-nowrap font-semibold text-green-800 dark:text-green-300 ${s.now}`}>{formatBRL(price.finalCents)}</span></span>);
}

/**
 * Selo A, em linha: Infinity + aperto de mão + parceiro (a logo do cadastro; sem ela, ou se ela não carregar, o nome). `symbol`: só o símbolo da
 * Infinity (cartões e barras). `decorative`: quando o texto ao lado já diz a parceria, o leitor de tela não repete.
 */
export function PartnershipSeal({ name, logo, symbol = false, banner = false, decorative = false, className = "" }: { name: string; logo: LookLogo | null; symbol?: boolean; banner?: boolean; decorative?: boolean; className?: string }) {
  const label = <span className="max-w-32 truncate text-sm font-semibold">{name}</span>;
  return (<span className={`inline-flex max-w-full items-center gap-1.5 ${symbol ? "flex-wrap" : ""} ${className}`} aria-hidden={decorative || undefined} data-testid="selo-parceria">
    {/* na faixa (fundo próprio) o nome "infinity" acompanha a cor do texto dela */}
    <span className={`inline-flex shrink-0 ${banner ? "[--brand-ink:currentColor]" : ""}`}><BrandLogo variant={symbol ? "simbolo" : "compacta"} label="Infinity" className={banner ? "h-5 w-auto" : symbol ? "h-3.5 w-auto" : "h-4 w-auto"} /></span>
    <span className="sr-only"> em parceria com </span><Handshake className="h-4 w-4 shrink-0" aria-hidden />
    {logo ? <PartnerLogo logo={logo} name={name} size={banner ? "banner" : "sm"} fallback={label} /> : label}
  </span>);
}

"use client";
import { SafeImg } from "@/components/store/safe-img";
import type { LookLogo } from "@/modules/partners/partner-look";
import { templateParts, type TextValues } from "@/modules/partners/partner-text";

/**
 * Peças da aparência do parceiro (Arq 51, PR 2 — LINK_PARCEIRO.md §14), usadas na loja e na prévia do painel.
 *
 * `TemplateText`: o texto do painel vira TEXTO (o React escapa cada pedaço); o negrito vem só dos asteriscos do modelo (`partner-text.ts`).
 *
 * `PartnerLogo`: a logo numa plaquinha arredondada de ALTURA FIXA (24 px no celular, 28 px no computador na faixa; 20 px nas linhas), para a
 * logo de fundo preto nunca virar um quadrado solto no tema escuro, nem empurrar o cabeçalho. A versão leve vem no `srcSet` (fábrica de fotos);
 * se ela falhar, o original; se o original falhar, `fallback` (o ícone de sempre). Texto alternativo = nome do parceiro. `fetchPriority="low"`: o
 * React não a pré-carrega no `<head>`, na frente da foto do produto.
 */
export function TemplateText({ template, values }: { template: string; values: TextValues }) {
  return <>{templateParts(template, values).map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}</>;
}

const PLATE = { escura: "bg-[#0b0b0c]", clara: "bg-white ring-1 ring-black/10" } as const;
/** Alturas para o nome dentro da logo continuar legível (dono, 21/12). banner: 32 px, e 36 px quando a FAIXA (o `@container` dela) passa de 40rem — o
 * computador; sm: 28 px, nos cartões, no produto, nas barras fixas e nos avisos */
const SIZE = { banner: "h-8 @min-[40rem]:h-9", sm: "h-7" } as const;

export function PartnerLogo({ logo, name, size = "sm", fallback, className = "" }: { logo: LookLogo; name: string; size?: keyof typeof SIZE; fallback: React.ReactNode; className?: string }) {
  return (<span className={`inline-flex shrink-0 items-center overflow-hidden rounded-md px-1.5 py-0.5 ${PLATE[logo.plate]} ${SIZE[size]} ${className}`} data-testid="logo-parceiro">
    {/* key: ao trocar a logo na prévia do painel, a imagem recomeça (o navegador guardava a escala do srcSet da anterior) */}
    <SafeImg key={logo.src} src={logo.src} srcSet={logo.srcSet ?? undefined} sizes="96px" alt={name} className="h-full w-auto max-w-24 object-contain" decoding="async" fetchPriority="low" fallback={fallback} />
  </span>);
}

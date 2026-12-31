import { storeDefaults } from "@config/store";
import { brandTones } from "@config/brand-visual";
import { BRAND_COLORS, BRAND_PARTS, BRAND_VARIANTS, type BrandPath, type BrandVariantName } from "./brand-data";

/**
 * Marca Infinity Technology (logo oficial do dono, ver docs/03-funcionalidades/IDENTIDADE_VISUAL.md). Desenha o MESMO vetor de
 * `public/brand/*.svg` em linha (sem pedido extra e sem piscar ao trocar de tema): o símbolo ∞ e os pingos levam as três cores
 * da marca; a tinta do nome ("infinity") e o cinza do "technology" vêm do tema — escuros no claro, branco/cinza-claro no escuro
 * (`--brand-ink` e `--brand-tech` em globals.css, com reserva para telas fora do tema da loja).
 *
 * Variações: `horizontal` (símbolo + nome + technology), `compacta` (símbolo + nome; topo do site), `empilhado`, `nome`
 * (só o nome, sem símbolo) e `simbolo` (só o ∞). Altura/largura vêm do `className`; a proporção é a do desenho.
 */
const NEUTRAL = { ink: `var(--brand-ink, ${brandTones.light.ink.toLowerCase()})`, tech: `var(--brand-tech, ${brandTones.light.tech.toLowerCase()})` } as const;

function Piece({ part }: { part: "symbol" | "word" | "tech" }) {
  return (<>{BRAND_PARTS[part].map((p: BrandPath, i) => {
    const colored = p.c === "r" || p.c === "g" || p.c === "b";
    const color = colored ? BRAND_COLORS[p.c as "r" | "g" | "b"] : undefined;
    return part === "symbol"
      ? <path key={i} transform={p.t ? `translate(${p.t})` : undefined} d={p.d} fill="none" stroke={color} style={color ? undefined : { stroke: NEUTRAL[p.c as "ink" | "tech"] }} strokeWidth={p.w} strokeLinecap="round" />
      : <path key={i} d={p.d} fill={color} style={color ? undefined : { fill: NEUTRAL[p.c as "ink" | "tech"] }} />;
  })}</>);
}

export function BrandLogo({ variant = "compacta", className = "h-8 w-auto", label = storeDefaults.name }: { variant?: BrandVariantName; className?: string; label?: string }) {
  const v = BRAND_VARIANTS[variant];
  return (<svg viewBox={v.viewBox} className={className} role="img" aria-label={label}>
    {v.placed.map(([part, x, y, s], i) => <g key={i} transform={`translate(${x} ${y})${s ? ` scale(${s})` : ""}`}><Piece part={part} /></g>)}
  </svg>);
}

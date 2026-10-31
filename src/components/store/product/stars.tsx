import { Star } from "lucide-react";

/**
 * Estrelas só para LEITURA (avaliações — PR 3). A nota vai também em texto para leitor de tela ("4,6 de 5 estrelas"); a meia estrela é só
 * visual (arredonda para meia). Cor da estrela com contraste ≥ 3:1 nos dois temas (âmbar 600/400); a vazia na cor da linha.
 */
export function Stars({ value, size = "md", label }: { value: number; size?: "sm" | "md" | "lg"; label?: string }) {
  const px = size === "lg" ? "h-6 w-6" : size === "sm" ? "h-3.5 w-3.5" : "h-[1.1rem] w-[1.1rem]";
  const v = Math.round(value * 2) / 2;
  return (<span role="img" aria-label={label ?? `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} de 5 estrelas`} className="inline-flex shrink-0 items-center gap-0.5">
    {[1, 2, 3, 4, 5].map((i) => (<span key={i} aria-hidden className={`relative inline-block ${px}`}>
      <Star className={`absolute inset-0 ${px} fill-st-line-strong text-st-line-strong`} strokeWidth={1.5} />
      {v >= i ? <Star className={`absolute inset-0 ${px} fill-amber-500 text-amber-600 dark:fill-amber-400 dark:text-amber-400`} strokeWidth={1.5} />
        : v >= i - 0.5 ? <span className="absolute inset-y-0 left-0 w-1/2 overflow-hidden"><Star className={`${px} fill-amber-500 text-amber-600 dark:fill-amber-400 dark:text-amber-400`} strokeWidth={1.5} /></span> : null}
    </span>))}
  </span>);
}

/** "4,6" com vírgula (pt-BR) */
export const ratingText = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

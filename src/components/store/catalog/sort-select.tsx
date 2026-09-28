"use client";
import { useRouter } from "next/navigation";

/** Ordenação como navegação: cada opção já traz a URL pronta (montada no servidor por `catalogHref`).
 *  Voltar/avançar do navegador funcionam; nenhum estado paralelo no cliente. */
export function SortSelect({ id, options, current }: { id: string; options: { value: string; label: string; href: string }[]; current: string }) {
  const router = useRouter();
  return (<label htmlFor={id} className="flex items-center gap-2 text-sm text-st-muted">
    <span className="whitespace-nowrap">Ordenar</span>
    <select id={id} value={current} onChange={(e) => { const o = options.find((x) => x.value === e.target.value); if (o) router.push(o.href, { scroll: false }); }}
      className="h-11 min-w-0 max-w-[11rem] rounded-full border border-st-line bg-st-surface px-3 text-sm text-st-ink outline-none transition-colors hover:border-st-line-strong focus-visible:border-st-ink">
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>);
}

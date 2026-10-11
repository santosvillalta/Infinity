import Link from "next/link";
import { cn } from "@/components/admin/ui/cn";
import { dateShortcuts, periodHref } from "@/components/admin/date-shortcuts";

/**
 * Faixa de atalhos de período (dias de Brasília) acima dos campos "De / Até" — um componente só para o Financeiro e a lista
 * de pedidos. O atalho do período da tela fica marcado (cor de fundo + `aria-current`; nada depende de hover); `keep` = os
 * outros filtros da tela, que os links mantêm (e a paginação volta à 1ª página); `allLabel` = atalho sem período, só onde a
 * tela não tem período inicial (pedidos).
 */
export function DateShortcutNav({ path, keep, from, to, allLabel }: { path: string; keep: Record<string, string | undefined>; from?: string; to?: string; allLabel?: string }) {
  const items = [
    ...(allLabel ? [{ key: "tudo", label: allLabel, period: null, on: !from && !to }] : []),
    ...dateShortcuts().map((s) => ({ key: s.key, label: s.label, period: { from: s.from, to: s.to }, on: from === s.from && to === s.to })),
  ];
  return (
    <nav aria-label="Período" className="mb-3 flex flex-wrap gap-1">{items.map((s) =>
      <Link key={s.key} href={periodHref(path, s.period, keep)} aria-current={s.on ? "page" : undefined}
        className={cn("inline-flex min-h-10 items-center rounded-lg px-3 text-sm sm:min-h-8", s.on ? "bg-ad-accent font-medium text-ad-on-accent" : "text-ad-muted hover:bg-ad-subtle hover:text-ad-ink")}>{s.label}</Link>)}</nav>
  );
}

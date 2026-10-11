/**
 * Atalhos de período para filtros "De / Até" do painel (dias no horário de Brasília, formato do <input type="date">).
 * Só monta os links: a tela continua validando e interpretando as datas como antes (pedidos: `civilDayBounds` no serviço).
 */
import { toCivilDate } from "@/lib/dates";

export type DateShortcut = { key: "hoje" | "7d" | "30d" | "mes" | "mes-passado"; label: string; from: string; to: string };

/** Dia da loja (`toCivilDate`, fonte única) como Date ao meio-dia UTC (contas de dia sem pular por fuso). */
function storeDayNoon(now: Date): Date {
  const [y, m, d] = toCivilDate(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export function dateShortcuts(now: Date = new Date()): DateShortcut[] {
  const today = storeDayNoon(now);
  const firstOfMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1, 12));
  const lastOfPrev = addDays(firstOfMonth, -1);
  const firstOfPrev = new Date(Date.UTC(lastOfPrev.getUTCFullYear(), lastOfPrev.getUTCMonth(), 1, 12));
  return [
    { key: "hoje", label: "Hoje", from: fmt(today), to: fmt(today) },
    { key: "7d", label: "7 dias", from: fmt(addDays(today, -6)), to: fmt(today) },
    { key: "30d", label: "30 dias", from: fmt(addDays(today, -29)), to: fmt(today) },
    { key: "mes", label: "Este mês", from: fmt(firstOfMonth), to: fmt(today) },
    { key: "mes-passado", label: "Mês passado", from: fmt(firstOfPrev), to: fmt(lastOfPrev) },
  ];
}

/**
 * Link da tela com um período ("De / Até") e os OUTROS filtros dela — atalhos e paginação usam esta função, para nenhum
 * link perder filtro. Período primeiro; valores vazios ficam de fora; `null` = sem período ("Todo o período").
 */
export function periodHref(path: string, period: { from?: string; to?: string } | null, keep: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of [["from", period?.from], ["to", period?.to], ...Object.entries(keep)] as const) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

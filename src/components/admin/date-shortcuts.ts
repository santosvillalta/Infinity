/**
 * Atalhos de período para filtros "De / Até" do painel (dias no horário de Brasília, formato do <input type="date">).
 * Só monta os links: a tela continua validando e interpretando as datas como antes.
 */
export type DateShortcut = { key: "hoje" | "7d" | "30d" | "mes" | "mes-passado"; label: string; from: string; to: string };

const TZ = "America/Sao_Paulo";
/** Dia de calendário em Brasília como Date ao meio-dia UTC (contas de dia sem pular por fuso). */
function spDay(now: Date): Date {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export function dateShortcuts(now: Date = new Date()): DateShortcut[] {
  const today = spDay(now);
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

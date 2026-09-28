/** Formatação da central de promoções (datas em São Paulo). Puro, sem banco. */
export const SP_TZ = "America/Sao_Paulo";
/** Data em São Paulo no formato do input `datetime-local` (AAAA-MM-DDTHH:MM). `forceTime` troca a hora. */
export function spLocalInput(d: Date, forceTime?: string) {
  const s = d.toLocaleString("sv-SE", { timeZone: SP_TZ }).replace(" ", "T").slice(0, 16);
  return forceTime ? `${s.slice(0, 10)}T${forceTime}` : s;
}
export const fmtDateTime = (d: Date | null | undefined) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: SP_TZ, dateStyle: "short", timeStyle: "short" }) : "—");
export const fmtDay = (iso: string) => iso.split("-").reverse().join("/");
export const brl = (c: number | null | undefined) => (c == null ? "—" : (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
export const pct = (r: number | null | undefined) => (r == null ? "—" : `${(r * 100).toFixed(1).replace(".", ",")}%`);
export const discountLabel = (type: string, value: number) => (type === "percent" ? `${value}%` : `${brl(value)} por unidade de venda`);

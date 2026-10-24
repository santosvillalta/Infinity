import { formatBRL } from "@/lib/money";

export { pct } from "@/lib/pt-format";   // L4: formatador único (antes "62.2%", com ponto)
export const money = (c: number | null) => (c == null ? "—" : formatBRL(c));

import { formatBRL } from "@/lib/money";

export const pct = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(1)}%`);
export const money = (c: number | null) => (c == null ? "—" : formatBRL(c));

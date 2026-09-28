import { formatBRL } from "@/lib/money";

export const pct = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(1)}%`);
export const money = (c: number | null) => (c == null ? "—" : formatBRL(c));

export function Kpi({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (<div className={`rounded-lg border p-3 ${warn ? "border-amber-400" : "border-black/10 dark:border-white/10"}`}>
    <div className="text-xs opacity-60">{label}</div>
    <div className="mt-1 text-lg font-semibold">{value}</div>
    {hint && <div className="mt-0.5 text-xs opacity-60">{hint}</div>}
  </div>);
}

/** Barras simples em CSS: sem biblioteca, sem dado inventado. */
export function MiniBars({ points }: { points: { label: string; value: number }[] }) {
  const max = Math.max(1, ...points.map((p) => p.value));
  if (points.length === 0) return <p className="text-sm opacity-60">Sem vendas no período.</p>;
  return (<div className="flex h-32 items-end gap-1">{points.map((p) => (
    <div key={p.label} className="flex flex-1 flex-col items-center gap-1" title={`${p.label}: ${formatBRL(p.value)}`}>
      <div className="w-full rounded-t bg-blue-700/80" style={{ height: `${Math.max(2, (p.value / max) * 100)}%` }} />
      <span className="truncate text-[10px] opacity-60">{p.label.slice(5)}</span>
    </div>))}</div>);
}

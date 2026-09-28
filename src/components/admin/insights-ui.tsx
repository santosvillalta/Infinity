/**
 * Peças visuais da visão geral (Etapa 23C.1): filtro de período, variação vs período anterior,
 * severidade e montagem de query string. Severidade SEMPRE com símbolo + texto — a cor só reforça.
 * (Reconstruído com o mesmo contrato usado pelas telas de indicadores, operação e visão geral.)
 */
import Link from "next/link";
import { cn } from "./ui/cn";
import { PRESETS, PRESET_LABEL, type PeriodInput, type Severity } from "@/modules/insights/insights.service";

const SEV: Record<Severity, { icon: string; text: string; cls: string }> = {
  ok: { icon: "✓", text: "Em dia", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:ring-emerald-900" },
  atencao: { icon: "!", text: "Atenção", cls: "bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-900" },
  acao: { icon: "✕", text: "Ação necessária", cls: "bg-red-50 text-red-800 ring-red-200 dark:bg-red-950 dark:text-red-200 dark:ring-red-900" },
};

export function SeverityBadge({ s, label }: { s: Severity; label?: string }) {
  const v = SEV[s];
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", v.cls)}><span aria-hidden="true">{v.icon}</span>{label ?? v.text}</span>;
}

/** Query string só com filtros conhecidos (nada arbitrário é propagado). */
export function qs(f: Partial<PeriodInput> & Record<string, unknown>, over: Partial<PeriodInput> & Record<string, unknown> = {}) {
  const m = { ...f, ...over };
  const u = new URLSearchParams();
  for (const k of ["periodo", "de", "ate", "canal", "produto", "pagina", "filtro", "categoria", "dispositivo", "origem", "ordem", "aba", "estado", "prioridade"] as const) {
    const v = m[k];
    if (v === undefined || v === null || v === "") continue;
    if (k === "canal" && v === "all") continue;
    if (k === "pagina" && Number(v) === 1) continue;
    if (k === "periodo" && v === "30d") continue;
    if ((k === "de" || k === "ate") && m.periodo !== "personalizado") continue;
    u.set(k, String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : "";
}

/** Variação em relação ao período anterior; sem base de comparação, diz isso em vez de inventar %. */
export function Delta({ cur, prev, kind = "number" }: { cur: number | null | undefined; prev: number | null | undefined; kind?: "number" | "ratio" }) {
  if (cur == null || prev == null) return <span className="text-xs text-ad-muted">sem comparação</span>;
  let text: string; let dir: number;
  if (kind === "ratio") { const pp = (cur - prev) * 100; dir = Math.sign(pp); text = `${pp >= 0 ? "+" : ""}${pp.toFixed(1).replace(".", ",")} p.p.`; }
  else if (prev === 0) { dir = 0; text = cur === 0 ? "igual" : "sem base anterior"; }
  else { const p = ((cur - prev) / Math.abs(prev)) * 100; dir = Math.sign(p); text = `${p >= 0 ? "+" : ""}${p.toFixed(0)}%`; }
  // todas as métricas daqui são "quanto maior, melhor": subiu = verde, caiu = vermelho (seta + texto, cor nunca sozinha)
  const pill = dir > 0 ? "bg-ad-success-bg text-ad-success" : dir < 0 ? "bg-ad-danger-bg text-ad-danger" : "bg-ad-neutral-bg text-ad-neutral";
  return <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-ad-muted"><span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold tabular-nums", pill)}><span aria-hidden="true">{dir > 0 ? "▲" : dir < 0 ? "▼" : "■"}</span>{text}</span><span><span className="sr-only">em relação ao</span> vs período anterior</span></span>;
}

/** Filtro de período e canal (GET): funciona sem JavaScript e mantém o produto filtrado. */
export function PeriodFilter({ base, f }: { base: string; f: PeriodInput }) {
  return (
    <form action={base} method="get" className="mb-4 flex flex-wrap items-end gap-2" aria-label="Filtros do período">
      <nav aria-label="Período" className="flex flex-wrap gap-1">
        {PRESETS.filter((p) => p !== "personalizado").map((p) => (
          <Link key={p} href={`${base}${qs(f, { periodo: p, pagina: 1 })}`} aria-current={f.periodo === p ? "page" : undefined}
            className={cn("rounded-full px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600",
              f.periodo === p ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>{PRESET_LABEL[p]}</Link>))}
      </nav>
      <input type="hidden" name="periodo" value="personalizado" />
      {f.produto && <input type="hidden" name="produto" value={f.produto} />}
      {(f as { aba?: string }).aba && <input type="hidden" name="aba" value={(f as { aba?: string }).aba} />}
      <label className="text-xs"><span className="block text-slate-500">De</span><input type="date" name="de" defaultValue={f.de} required className="h-8 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950" /></label>
      <label className="text-xs"><span className="block text-slate-500">Até</span><input type="date" name="ate" defaultValue={f.ate} required className="h-8 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950" /></label>
      <label className="text-xs"><span className="block text-slate-500">Canal</span>
        <select name="canal" defaultValue={f.canal} className="h-8 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950">
          <option value="all">Todos</option><option value="site">Loja própria</option><option value="mercado_livre">Mercado Livre</option></select></label>
      <button type="submit" className="h-8 rounded-md border border-slate-300 px-3 text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-700">Aplicar</button>
    </form>
  );
}

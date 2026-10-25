/**
 * Visualização do funil (Etapa 23C.2): barras proporcionais com NÚMERO + TAXA + ABANDONO em texto;
 * cada etapa é link para o detalhe. Amostra pequena é avisada por texto, não só por cor.
 */
import Link from "next/link";
import { pct, plural } from "@/lib/pt-format";
import type { Funnel } from "@/modules/analytics/analytics.service";
import { MIN_SAMPLE, DEVICE_LABEL, SOURCE_LABEL } from "@/modules/analytics/analytics.service";

export const pct1 = (r: number | null | undefined) => pct(r);   // L4: formatador único (src/lib/pt-format.ts)

export function FunnelView({ funnel, previous, stepHref }: { funnel: Funnel; previous?: Funnel | null; stepHref: (step: string) => string }) {
  const max = Math.max(1, funnel.steps[0]?.sessions ?? 0);
  return (
    <div>
      <ol className="space-y-2" aria-label="Etapas do funil de compra">
        {funnel.steps.map((s, i) => {
          const prev = previous?.steps[i]?.sessions;
          return (
            <li key={s.key}>
              <Link href={stepHref(s.key)} className="block rounded-md p-2 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:hover:bg-slate-800/50">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span><span className="font-medium">{i + 1}. {s.label}</span> <span className="text-xs text-slate-500">— {plural(s.sessions, "sessão", "sessões")}{prev != null && ` · antes: ${prev}`}</span></span>
                  {i > 0 && <span className="text-xs">
                    <b>{pct1(s.rateFromPrevious)}</b> da etapa anterior · abandono {pct1(s.dropFromPrevious)}
                    {s.lowSample && <span className="ml-1 text-amber-800 dark:text-amber-300">(amostra pequena)</span>}</span>}
                </div>
                <div className="mt-1 h-2 rounded bg-slate-100 dark:bg-slate-800" aria-hidden="true"><div className="h-2 rounded bg-sky-600" style={{ width: `${(s.sessions / max) * 100}%` }} /></div>
                <span className="sr-only">Ver de onde vêm as sessões desta etapa</span>
              </Link>
            </li>);
        })}
      </ol>
      <p className="mt-3 text-sm">Conversão final: <b>{pct1(funnel.finalConversion)}</b>
        {funnel.lowSample && <span className="ml-1 text-xs text-amber-800 dark:text-amber-300">— menos de {MIN_SAMPLE} sessões: use como indício, não como conclusão.</span>}</p>
      <p className="mt-1 text-xs text-slate-500">{plural(funnel.views, "visualização", "visualizações")} · {plural(funnel.unitsAddedToCart, "unidade adicionada", "unidades adicionadas")} · {plural(funnel.unitsPurchased, "unidade", "unidades")} em {plural(funnel.ordersPurchased, "pedido comprado", "pedidos comprados")}. Sessões são visitas estimadas (30 min), não pessoas.</p>
    </div>
  );
}

/** Filtros extras de analytics (GET, sem JavaScript). Valores fora da allowlist o servidor descarta. */
export function AnalyticsExtraFilters({ base, f, categories, keep }: { base: string; f: { dispositivo?: string; origem?: string; categoria?: string }; categories?: { id: string; name: string }[]; keep: Record<string, string | undefined> }) {
  return (
    <form action={base} method="get" className="mb-4 flex flex-wrap items-end gap-2 text-xs" aria-label="Filtros de comportamento">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label><span className="block text-slate-500">Dispositivo</span><select name="dispositivo" defaultValue={f.dispositivo ?? ""} className="h-8 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950">
        <option value="">Todos</option>{Object.entries(DEVICE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label><span className="block text-slate-500">Origem</span><select name="origem" defaultValue={f.origem ?? ""} className="h-8 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950">
        <option value="">Todas</option>{Object.entries(SOURCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {categories && <label><span className="block text-slate-500">Categoria</span><select name="categoria" defaultValue={f.categoria ?? ""} className="h-8 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950">
        <option value="">Todas</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <button type="submit" className="h-8 rounded-md border border-slate-300 px-3 text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-700">Filtrar</button>
    </form>
  );
}

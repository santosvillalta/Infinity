import Link from "next/link";
import { PRESETS, PRESET_LABEL, periodInput, resolveRange, type PeriodInput } from "@/modules/insights/insights.service";
import { ValidationError } from "@/lib/errors";
import { cn } from "@/components/admin/ui/cn";

/** Período do resumo (padrão: este mês). Reaproveita o período dos indicadores (`resolveRange`, horário de Brasília). */
export function partnerPeriod(sp: Record<string, string | undefined>) {
  let f = periodInput.parse({ periodo: "mes", ...sp }); let erro: string | null = null;
  let range;
  try { range = resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = periodInput.parse({ periodo: "mes" }); range = resolveRange(f); }
  return { f, range, erro };
}

export function PartnerPeriodFilter({ base, f }: { base: string; f: PeriodInput }) {
  return (<form action={base} method="get" className="mb-4 flex flex-wrap items-end gap-2" aria-label="Período do resumo">
    <nav aria-label="Período" className="flex flex-wrap gap-1">
      {PRESETS.filter((p) => p !== "personalizado").map((p) => (
        <Link key={p} href={`${base}?periodo=${p}`} aria-current={f.periodo === p ? "page" : undefined}
          className={cn("inline-flex min-h-10 items-center rounded-full px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ad-focus sm:min-h-8",
            f.periodo === p ? "bg-ad-ink text-ad-raised" : "text-ad-ink-2 hover:bg-ad-subtle")}>{PRESET_LABEL[p]}</Link>))}
    </nav>
    <input type="hidden" name="periodo" value="personalizado" />
    <label className="text-xs"><span className="block text-ad-muted">De</span><input type="date" name="de" defaultValue={f.de} required className="h-10 rounded-md border border-ad-line-strong bg-ad-raised px-2 text-sm sm:h-8" /></label>
    <label className="text-xs"><span className="block text-ad-muted">Até</span><input type="date" name="ate" defaultValue={f.ate} required className="h-10 rounded-md border border-ad-line-strong bg-ad-raised px-2 text-sm sm:h-8" /></label>
    <button type="submit" className="h-10 rounded-md border border-ad-line-strong px-3 text-sm hover:bg-ad-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ad-focus sm:h-8">Aplicar</button>
  </form>);
}

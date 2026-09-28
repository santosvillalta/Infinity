import Link from "next/link";
import { cn } from "./ui/cn";
import type { Insight } from "@/modules/insights/engine.service";
import { SEVERITY_LABEL, INSIGHT_TYPE_LABEL } from "@/modules/insights/engine.service";

const SEV = {
  importante: { icon: "✕", cls: "border-red-300 dark:border-red-900", tag: "bg-red-50 text-red-800 ring-red-200 dark:bg-red-950 dark:text-red-200 dark:ring-red-900" },
  atencao: { icon: "!", cls: "border-amber-300 dark:border-amber-900", tag: "bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-900" },
  informacao: { icon: "i", cls: "border-slate-200 dark:border-slate-800", tag: "bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-900" },
} as const;
const CONF = { alta: "Confiança alta", media: "Confiança média", baixa: "Confiança baixa" } as const;

/** Card de insight: o que aconteceu → evidência → confiança (e por quê) → ação sugerida → detalhe. Severidade com símbolo + texto. */
export function InsightCard({ i, compact = false, children }: { i: Insight; compact?: boolean; children?: React.ReactNode }) {
  const s = SEV[i.severity];
  return (
    <article id={`insight-${i.id.replace(/[^a-z0-9_-]/gi, "-")}`} className={cn("rounded-lg border bg-white p-4 dark:bg-slate-900", s.cls)} aria-label={i.title}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1 ring-inset", s.tag)}><span aria-hidden="true">{s.icon}</span>{SEVERITY_LABEL[i.severity]}</span>
        <span className="text-slate-500">{INSIGHT_TYPE_LABEL[i.type]} · {i.period}</span>
        <span className="ml-auto text-slate-600 dark:text-slate-400" title={i.confidenceReason}>{CONF[i.confidence]}</span>
      </div>
      <h3 className="mt-2 font-semibold">{i.title}</h3>
      <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{i.description}</p>
      {!compact && <>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
          {i.evidence.map((e) => (<div key={e.label}><dt className="text-slate-500">{e.label}</dt><dd className="font-medium tabular-nums">{e.value}{e.previous != null && <span className="font-normal text-slate-500"> (antes: {e.previous})</span>}</dd></div>))}
        </dl>
        <p className="mt-2 text-xs text-slate-500">Por que esta confiança: {i.confidenceReason}.</p>
        <p className="mt-2 text-sm"><span className="font-medium">Sugestão:</span> {i.suggestedAction}</p>
      </>}
      {children}
      <Link href={i.href} className="mt-3 inline-block text-sm text-sky-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:text-sky-300">Ver os dados <span aria-hidden="true">→</span><span className="sr-only"> de {i.title}</span></Link>
    </article>
  );
}

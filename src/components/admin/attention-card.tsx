import Link from "next/link";
import { cn } from "./ui/cn";
import type { AttentionItem } from "@/modules/attention/attention.service";
import { PRIORITY_LABEL, LEVEL_LABEL } from "@/modules/attention/attention.service";
import { ACTION_LABEL } from "@/modules/ai/interpretation";
import { STATE_LABEL } from "@config/attention";

const PRI = {
  alta: { icon: "✕", cls: "border-red-300 dark:border-red-900", tag: "bg-red-50 text-red-800 ring-red-200 dark:bg-red-950 dark:text-red-200 dark:ring-red-900" },
  media: { icon: "!", cls: "border-amber-300 dark:border-amber-900", tag: "bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-900" },
  baixa: { icon: "i", cls: "border-slate-200 dark:border-slate-800", tag: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700" },
} as const;
const CONF = { alta: "alta", media: "média", baixa: "baixa" } as const;

/** Item de atenção: onde, prioridade (com o porquê), impacto, evidências, próxima ação; a IA vem por último. */
const dt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const detailHref = (id: string) => `/admin/atencao/${id.replace(/^atencao:/, "")}`;

export function AttentionCard({ item, actions }: { item: AttentionItem; actions?: React.ReactNode }) {
  const p = PRI[item.priority];
  return (
    <article className={cn("rounded-lg border bg-white p-4 dark:bg-slate-900", p.cls)} aria-label={item.title}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1 ring-inset", p.tag)}><span aria-hidden="true">{p.icon}</span>{PRIORITY_LABEL[item.priority]}</span>
        <span className="text-slate-500">{item.familyLabel} · {item.product ? item.product.name : item.channel === "site" ? "Site Infinity" : "Loja"} · {item.period}</span>
        <span className="ml-auto text-slate-600 dark:text-slate-400">Confiança {CONF[item.confidence]}</span>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded border border-slate-300 px-1.5 py-0.5 font-medium dark:border-slate-700">Estado: {STATE_LABEL[item.state]}</span>
        {item.tracking?.newEvidenceAt && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">! Nova evidência</span>}
        <span className="text-slate-500">{item.duration}</span>
        {item.tracking && <span className="text-slate-500">Última atualização {dt(item.tracking.updatedAt)}{item.tracking.updatedBy ? ` por ${item.tracking.updatedBy}` : ""}</span>}
      </p>
      <h3 className="mt-2 font-semibold">{item.title}</h3>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Impacto {LEVEL_LABEL[item.impact]} · urgência {LEVEL_LABEL[item.urgency]} · esforço {LEVEL_LABEL[item.effort]}</p>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-sky-800 underline-offset-2 hover:underline dark:text-sky-300">Por que merece atenção</summary>
        <ul className="mt-1 ml-5 list-disc space-y-0.5 text-xs">{item.reasons.map((r, k) => <li key={k}>{r}</li>)}</ul>
      </details>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
        {item.evidence.slice(0, 9).map((e, k) => (<div key={`${e.from}-${e.label}-${k}`}><dt className="text-slate-500">{e.label}</dt><dd className="font-medium tabular-nums">{e.value}{e.previous != null && <span className="font-normal text-slate-500"> (antes: {e.previous})</span>}</dd></div>))}
      </dl>
      {item.insights.length > 1 && <p className="mt-2 text-xs text-slate-500">Sinais agrupados: {item.insights.map((i) => i.title).join(" · ")}</p>}
      <p className="mt-2 text-sm"><span className="font-medium">Próxima ação:</span> {item.nextAction}</p>
      {item.ai && <section aria-label="Análise da Infinity" className="mt-3 rounded-md border border-dashed border-slate-300 p-3 text-sm dark:border-slate-700">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Análise da Infinity <span className="font-normal normal-case">· IA{item.ai.status === "stale" ? " · pode estar desatualizada" : ""}</span></p>
        <p className="mt-1">{item.ai.interpretation.summary}</p>
        <ol className="ml-5 mt-1 list-decimal text-xs">{item.ai.interpretation.recommended_actions.map((a, k) => <li key={k}>{ACTION_LABEL[a.category]}: {a.text}</li>)}</ol>
      </section>}
      {actions && <div className="mt-3">{actions}</div>}
      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        <Link href={detailHref(item.id)} className="text-sky-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:text-sky-300">Abrir item <span aria-hidden="true">→</span><span className="sr-only"> {item.title}</span></Link>
        <Link href={item.href} className="text-slate-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:text-slate-400">Ver os dados<span className="sr-only"> de {item.title}</span></Link>
      </div>
    </article>
  );
}

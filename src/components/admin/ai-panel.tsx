import type { StoredInterpretation } from "@/modules/ai/ai-insights.service";
import { ACTION_LABEL } from "@/modules/ai/interpretation";
import { brand } from "@config/brand-text";

const CONF = { alta: "alta", media: "média", baixa: "baixa" } as const;

/**
 * "Análise da Infinity" — interpretação por IA, SEMPRE abaixo dos dados determinísticos.
 * Tudo é texto (React escapa); o conteúdo já foi validado no servidor. Nada aqui executa ações.
 */
export function AiPanel({ insightId, stored, available, hidden, action }: {
  insightId: string; stored?: StoredInterpretation; available: boolean; hidden: Record<string, string | undefined>; action: (fd: FormData) => Promise<void>;
}) {
  const form = (label: string, regenerate: boolean) => (
    <form action={action} className="mt-2">
      <input type="hidden" name="insightId" value={insightId} />
      {regenerate && <input type="hidden" name="regenerate" value="1" />}
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <button type="submit" className="rounded-md border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-700 dark:hover:bg-slate-800">{label}</button>
    </form>
  );
  return (
    <section aria-label={`Análise ${brand.of}`} className="mt-3 rounded-md border border-dashed border-slate-300 p-3 text-sm dark:border-slate-700">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{`Análise ${brand.of}`} <span className="font-normal normal-case">· gerada por IA a partir dos números acima</span></p>
      {!available && !stored && <p className="mt-1 text-xs text-slate-500">Interpretação por IA indisponível. Os dados e a sugestão acima continuam válidos.</p>}
      {available && !stored && form("Gerar análise", false)}
      {stored && <>
        {stored.status === "stale" && <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">Os números mudaram desde esta análise — ela pode estar desatualizada.</p>}
        <p className="mt-2">{stored.interpretation.summary}</p>
        <p className="mt-2 text-slate-700 dark:text-slate-300"><span className="font-medium">Interpretação:</span> {stored.interpretation.interpretation}</p>
        <p className="mt-1 text-xs text-slate-500">Confiança da análise: {CONF[stored.interpretation.confidence]} — {stored.interpretation.confidence_reason}</p>
        <p className="mt-2 font-medium">Recomendações</p>
        <ol className="ml-5 list-decimal space-y-0.5">{stored.interpretation.recommended_actions.map((a, k) => <li key={k}><span className="text-xs text-slate-500">{ACTION_LABEL[a.category]}:</span> {a.text}</li>)}</ol>
        {stored.interpretation.caveats.length > 0 && <><p className="mt-2 font-medium">Limitações</p><ul className="ml-5 list-disc text-xs text-slate-600 dark:text-slate-400">{stored.interpretation.caveats.map((c, k) => <li key={k}>{c}</li>)}</ul></>}
        <p className="mt-2 text-xs text-slate-500">Gerada em {stored.generatedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })} · {stored.provider}/{stored.model}. Recomendações não são executadas automaticamente.</p>
        {available && form(stored.status === "stale" ? "Atualizar análise" : "Gerar de novo", true)}
      </>}
    </section>
  );
}

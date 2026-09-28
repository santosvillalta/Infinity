import { TRANSITIONS, STATE_LABEL, type AttentionState } from "@config/attention";

const VERB: Partial<Record<AttentionState, string>> = { em_analise: "Em análise", acompanhado: "Acompanhar", resolvido: "Resolver", ignorado: "Ignorar", aberto: "Reabrir" };

/**
 * Ações de estado — botões diretos (sem dropdown), um por transição permitida. Sem hover obrigatório.
 * Só funcionam para itens já registrados (têm versão); o servidor revalida tudo.
 */
export function AttentionActions({ attentionId, state, version, back, action, withNote = false, newEvidence = false }: {
  attentionId: string; state: AttentionState; version?: number; back: string; action: (fd: FormData) => Promise<void>; withNote?: boolean; newEvidence?: boolean;
}) {
  // ignorado com nova evidência: "Reabrir" ou "Manter ignorado" (reconhece a evidência sem reabrir)
  const destinos: AttentionState[] = [...TRANSITIONS[state], ...(state === "ignorado" && newEvidence ? ["ignorado" as const] : [])];
  if (!version) return <p className="text-xs text-slate-500">Acompanhamento disponível depois da primeira observação (recorte “Últimos 30 dias”).</p>;
  return (
    <div className="flex flex-wrap items-end gap-2">
      {destinos.map((to) => (
        <form key={to} action={action} className="flex flex-wrap items-end gap-1">
          <input type="hidden" name="attentionId" value={attentionId} /><input type="hidden" name="to" value={to} />
          <input type="hidden" name="version" value={version} /><input type="hidden" name="$back" value={back} /><input type="hidden" name="$from" value={state} />
          {withNote && to !== "aberto" && <label className="text-xs"><span className="sr-only">Nota para “{STATE_LABEL[to]}” (opcional)</span>
            <input name="note" maxLength={280} placeholder="Nota (opcional)" className="h-8 w-40 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950" /></label>}
          <button type="submit" className="h-8 rounded-md border border-slate-300 px-3 text-xs font-medium hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-700 dark:hover:bg-slate-800">{to === state ? "Manter ignorado" : VERB[to] ?? STATE_LABEL[to]}</button>
        </form>))}
    </div>
  );
}

import Link from "next/link";
import type { Funnel } from "@/modules/search/search-analytics.service";
import { STATE_LABEL, type AttentionState } from "@config/attention";
import { ALIAS_KINDS, ALIAS_KIND_LABEL } from "@/modules/search/search-aliases.service";
import { Badge, Button, FieldLabel, Input, Select } from "./ui";

const pct = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(1).replace(".", ",")}%`);

/** Funil da busca com o DENOMINADOR escrito embaixo de cada taxa (nada de misturar página vista com busca). */
export function SearchKpis({ f }: { f: Funnel }) {
  const tiles = [
    { l: "Buscas", v: String(f.searches), d: "buscas vistas (refresh não conta)" },
    { l: "Sem resultado", v: pct(f.rates.zero), d: `${f.zero} de ${f.searches} buscas` },
    { l: "Cliques (CTR)", v: pct(f.rates.ctr), d: `${f.clicked} de ${f.withResults} buscas com resultado` },
    { l: "Reformulação", v: pct(f.rates.reformulation), d: `${f.reformulated} de ${f.searches} buscas` },
    { l: "Carrinho depois", v: pct(f.rates.cart), d: `${f.cartAfter} de ${f.clicked} buscas com clique (30 min)` },
    { l: "Compra depois", v: pct(f.rates.purchase), d: `${f.purchaseAfter} de ${f.clicked} buscas com clique (24 h)` },
  ];
  return (<section aria-label="Funil da busca" className="mb-2 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
    {tiles.map((t) => (<div key={t.l} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-xs text-slate-500">{t.l}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{t.v}</p><p className="mt-1 text-[11px] leading-snug text-slate-500">{t.d}</p></div>))}
  </section>);
}

export function StateBadge({ state }: { state: AttentionState | null }) {
  if (!state) return <Badge tone="neutral" title="Registrado no Centro de Atenção na próxima observação diária">Novo</Badge>;
  return <Badge tone={state === "resolvido" ? "success" : state === "ignorado" ? "neutral" : state === "em_analise" ? "info" : "warning"}>{STATE_LABEL[state]}</Badge>;
}

export type TargetOption = { value: string; label: string };

/** Formulário da ÚNICA ação de escrita desta tela: adicionar um termo ao vocabulário (baixo risco, reversível, auditado). */
export function AliasForm({ action, term, targets, insightId, suggestedKind, back }: { action: (fd: FormData) => Promise<void>; term: string; targets: TargetOption[]; insightId?: string; suggestedKind?: string; back: string }) {
  return (<form action={action} className="grid gap-3 sm:grid-cols-2">
    <input type="hidden" name="back" value={back} />
    {insightId && <input type="hidden" name="insightId" value={insightId} />}
    <FieldLabel label="Termo que o cliente usa"><Input name="term" defaultValue={term} required maxLength={80} /></FieldLabel>
    <FieldLabel label="Tipo de relação" hint="“Termo relacionado” aproxima sem igualar — use quando não for sinônimo.">
      <Select name="kind" defaultValue={suggestedKind ?? "synonym"}>{ALIAS_KINDS.map((k) => <option key={k} value={k}>{ALIAS_KIND_LABEL[k]}</option>)}</Select></FieldLabel>
    <FieldLabel label="Destino" className="sm:col-span-2"><Select name="target" required defaultValue={targets[0]?.value}>{targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></FieldLabel>
    <FieldLabel label="Motivo (fica na auditoria)" className="sm:col-span-2"><Input name="reason" maxLength={280} placeholder="Ex.: 40 sessões reformularam e clicaram em placas receptoras" /></FieldLabel>
    <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="allowConflict" value="1" className="h-4 w-4" />Se o termo já apontar para outro destino, manter os dois (resultados múltiplos)</label>
    <div className="sm:col-span-2"><Button type="submit">Adicionar termo e verificar a busca</Button>
      <p className="mt-1 text-xs text-slate-500">Depois de gravar, a busca é executada com o termo para confirmar que o destino aparece. Dá para desfazer (desativar) a qualquer momento.</p></div>
  </form>);
}

export function MiniBars({ rows }: { rows: { label: string; value: number; extra?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (<ul className="space-y-1 text-xs">{rows.map((r) => (<li key={r.label} className="grid grid-cols-[6rem_1fr_auto] items-center gap-2">
    <span className="truncate text-slate-500">{r.label}</span>
    <span className="h-2 rounded bg-slate-100 dark:bg-slate-800"><span className="block h-2 rounded bg-sky-600" style={{ width: `${(r.value / max) * 100}%` }} /></span>
    <span className="tabular-nums">{r.value}{r.extra ? ` ${r.extra}` : ""}</span></li>))}</ul>);
}

export const TermLink = ({ q, periodo }: { q: string; periodo?: string }) => (
  <Link className="underline underline-offset-2 [overflow-wrap:anywhere]" href={`/admin/busca/termo?q=${encodeURIComponent(q)}${periodo && periodo !== "30d" ? `&periodo=${periodo}` : ""}`}>“{q}”</Link>);

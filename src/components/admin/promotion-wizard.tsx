"use client";
import { useMemo, useState, useTransition } from "react";
import { plural } from "@/lib/pt-format";
import { useRouter } from "next/navigation";
import { AlertTriangle, Ban, CheckCircle2, Info, Loader2 } from "lucide-react";
import { Badge, Button, Input, Select, Textarea, inputClass } from "./ui";
import { cn } from "./ui/cn";
import { ImpactPanel } from "./impact-panel";
import type { ImpactPreview } from "@/modules/promotions/promotions.service";
import type { PreviewState, SaveState } from "@/app/(admin)/admin/promocoes/actions";
import type { StepUpView } from "@/modules/auth/step-up";
import { StepUpField } from "./step-up-field";

/**
 * ASSISTENTE DE PROMOÇÃO (26A.4/26A.5): 1 Informações · 2 Escopo · 3 Desconto · 4 Período · 5 Revisão.
 * A REVISÃO mostra a prévia CALCULADA NO SERVIDOR (produtos afetados, preço atual × promocional, margem, conflitos,
 * bloqueios e avisos). Publicar manda a impressão digital da prévia vista + as ciências marcadas; o servidor recalcula
 * e recusa se algo mudou. Rascunho não muda preço. Nada do cálculo acontece aqui — a tela só mostra o que o servidor diz.
 */
export type WizardInitial = {
  id?: string; version?: number; published?: boolean; name: string; description: string; type: "percent" | "fixed"; valueText: string;
  scope: "all" | "category" | "products"; categoryId: string; productIds: string[]; startsAtLocal: string; endsAtLocal: string;
  origin: "manual" | "suggestion"; suggestionType: string | null; originNote?: string;
};
type Opt = { id: string; label: string; sub?: string };

const STEPS = ["Informações", "Escopo", "Desconto", "Período", "Revisão"] as const;
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(1).replace(".", ",")}%`);
/** "R$ 5,50" / "5,5" / "5.50" → centavos (o servidor valida de novo) */
function toCents(v: string) { const s = v.replace(/[^\d,.-]/g, "").trim(); if (!s) return NaN; const n = s.includes(",") ? Number(s.replace(/\./g, "").replace(",", ".")) : Number(s); return Math.round(n * 100); }
const toIso = (local: string) => (local ? new Date(`${local}:00-03:00`).toISOString() : null);

export function PromotionWizard({ initial, products, categories, previewAction, saveAction, stepUp }: {
  initial: WizardInitial; products: Opt[]; categories: Opt[];
  previewAction: (draft: unknown, excludeId?: string) => Promise<PreviewState>; saveAction: (payload: unknown) => Promise<SaveState>;
  /** B1 (R-02): salvar/publicar promoção = ação crítica (preço em massa) — o código do aplicativo vai junto */
  stepUp: StepUpView;
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [f, setF] = useState(initial);
  const [filter, setFilter] = useState("");
  const [pv, setPv] = useState<ImpactPreview | null>(null); const [pvFor, setPvFor] = useState<string>("");
  const [ack, setAck] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof WizardInitial>(k: K, v: WizardInitial[K]) => { setF((x) => ({ ...x, [k]: v })); setPv(null); setMsg(null); };

  const draft = useMemo(() => ({ name: f.name, description: f.description || null, type: f.type,
    value: f.type === "percent" ? Number.parseInt(f.valueText, 10) : toCents(f.valueText), startsAt: toIso(f.startsAtLocal), endsAt: toIso(f.endsAtLocal),
    scope: f.scope, categoryId: f.scope === "category" ? f.categoryId || null : null, productIds: f.scope === "products" ? f.productIds : [], origin: f.origin, suggestionType: f.suggestionType }), [f]);
  const draftKey = JSON.stringify(draft);

  const stepError = (s: number): string | null => {
    if (s === 0 && f.name.trim().length < 2) return "Dê um nome à promoção.";
    if (s === 1 && f.scope === "products" && f.productIds.length === 0) return "Escolha ao menos um produto.";
    if (s === 1 && f.scope === "category" && !f.categoryId) return "Escolha a categoria.";
    if (s === 2 && !(Number.isFinite(draft.value) && (draft.value as number) > 0)) return "Informe um desconto maior que zero.";
    if (s === 3 && !f.startsAtLocal) return "Informe quando a promoção começa.";
    return null;
  };
  const go = (to: number) => {
    for (let s = 0; s < to; s++) { const e = stepError(s); if (e) { setStep(s); setMsg({ kind: "error", text: e }); return; } }
    setMsg(null); setStep(to);
    if (to === 4 && pvFor !== draftKey) runPreview();
  };
  const runPreview = () => start(async () => {
    const r = await previewAction(draft, f.id);
    if (r.error) { setPv(null); setMsg({ kind: "error", text: r.error }); return; }
    setPv(r.preview!); setPvFor(draftKey); setAck([]);
  });
  const save = (mode: "draft" | "publish") => start(async () => {
    const field = document.getElementById("su-promocao") as HTMLInputElement | null;
    const stepUpCode = field?.value ?? "";
    const r = await saveAction({ mode, id: f.id, version: f.version, fingerprint: mode === "publish" || f.published ? pv?.fingerprint : undefined, ack, draft, stepUpCode });
    if (r.error) {
      setMsg({ kind: "error", text: r.error }); if (/impacto mudou/.test(r.error)) { setPv(null); setPvFor(""); }
      // revisão do #69 (P-8): o código digitado não vale de novo (vence em 30 s) — limpa e relê a página (o estado do assistente fica)
      if (field) { field.value = ""; field.focus(); }
      router.refresh();
      return;
    }
    router.push(`/admin/promocoes/${r.id}?msg=${encodeURIComponent(mode === "draft" && !f.published ? "Rascunho salvo — nada mudou na loja." : r.status === "scheduled" ? "Promoção publicada e agendada." : "Promoção publicada: já vale na loja.")}`);
  });

  const visible = products.filter((p) => !filter || `${p.label} ${p.sub ?? ""}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 200);
  const acksOk = !!pv && pv.acks.every((a) => ack.includes(a.code));
  const canPublish = !!pv && pvFor === draftKey && pv.blockers.length === 0 && acksOk && !pending;
  const live = !!f.published;

  return (<div className="grid gap-5">
    <ol className="flex flex-wrap gap-1 rounded-xl border border-ad-line bg-ad-subtle p-1 text-sm" aria-label="Etapas">
      {STEPS.map((s, i) => (<li key={s}><button type="button" onClick={() => go(i)} aria-current={i === step ? "step" : undefined}
        className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 sm:min-h-8", i === step ? "bg-ad-raised font-medium shadow-sm" : "text-ad-muted hover:text-ad-ink")}>
        <span className={cn("grid h-5 w-5 place-items-center rounded-full text-[11px] font-semibold", i < step ? "bg-ad-success-bg text-ad-success" : i === step ? "bg-ad-accent text-ad-on-accent" : "bg-ad-raised text-ad-muted")}>{i < step ? "✓" : i + 1}</span>{s}</button></li>))}
    </ol>
    {f.originNote && <p className="rounded-lg border border-ad-line bg-ad-subtle px-3 py-2 text-sm"><Badge tone="info">Sugestão</Badge> {f.originNote} — revise tudo; nada foi aplicado.</p>}
    <div aria-live="polite" className="empty:hidden">{msg && <p role={msg.kind === "error" ? "alert" : "status"} className={cn("rounded-lg border px-3 py-2 text-sm", msg.kind === "error" ? "border-ad-danger/25 bg-ad-danger-bg text-ad-danger" : "border-ad-success/25 bg-ad-success-bg text-ad-success")}>{msg.text}</p>}</div>

    {step === 0 && <section className="grid gap-4" aria-label="Informações">
      <label className="grid gap-1 text-sm font-medium">Nome da promoção<Input value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={120} placeholder="Ex.: Semana do pixel P3.9" /></label>
      <label className="grid gap-1 text-sm font-medium">Descrição interna <span className="font-normal text-ad-muted">(opcional; não aparece na loja)</span>
        <Textarea value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={500} rows={3} placeholder="Objetivo, público, observações para a equipe." /></label>
    </section>}

    {step === 1 && <section className="grid gap-4" aria-label="Escopo">
      <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-medium">Vale para</legend>
        {([["products", "Produtos escolhidos", "Você escolhe cada produto."], ["category", "Uma categoria", "Todos os produtos da categoria (exatamente dela)."], ["all", "Loja inteira", "Todo produto com preço no site — use com cuidado."]] as const).map(([v, l, h]) => (
          <label key={v} className={cn("flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5", f.scope === v ? "border-ad-ink bg-ad-subtle" : "border-ad-line")}>
            <input type="radio" name="scope" checked={f.scope === v} onChange={() => set("scope", v)} className="mt-1 size-4" />
            <span><span className="block text-sm font-medium">{l}</span><span className="block text-xs text-ad-muted">{h}</span></span></label>))}
      </fieldset>
      {f.scope === "category" && <label className="grid gap-1 text-sm font-medium">Categoria
        <Select value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}><option value="">Escolha…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></label>}
      {f.scope === "products" && <div className="grid gap-2">
        <label className="grid gap-1 text-sm font-medium">Buscar produto<Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Nome ou código" /></label>
        <p className="text-xs text-ad-muted">{plural(f.productIds.length, "selecionado", "selecionados")}</p>
        <ul className="grid max-h-80 gap-1 overflow-y-auto rounded-lg border border-ad-line p-1" aria-label="Produtos">{visible.map((p) => { const on = f.productIds.includes(p.id);
          return (<li key={p.id}><label className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 text-sm", on ? "bg-ad-subtle" : "hover:bg-ad-subtle/60")}>
            <input type="checkbox" checked={on} onChange={() => set("productIds", on ? f.productIds.filter((x) => x !== p.id) : [...f.productIds, p.id])} className="size-4" />
            <span className="min-w-0"><span className="block truncate">{p.label}</span>{p.sub && <span className="block text-xs text-ad-muted">{p.sub}</span>}</span></label></li>); })}</ul>
      </div>}
    </section>}

    {step === 2 && <section className="grid gap-4" aria-label="Desconto">
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr] sm:items-end">
        <label className="grid gap-1 text-sm font-medium">Tipo<Select value={f.type} onChange={(e) => set("type", e.target.value as "percent" | "fixed")}><option value="percent">Percentual (%)</option><option value="fixed">Valor fixo (R$)</option></Select></label>
        <label className="grid gap-1 text-sm font-medium">{f.type === "percent" ? "Desconto (%)" : "Desconto por unidade de venda (R$)"}
          <Input value={f.valueText} onChange={(e) => set("valueText", e.target.value)} inputMode="decimal" placeholder={f.type === "percent" ? "10" : "5,00"} /></label>
      </div>
      <p className="text-xs text-ad-muted">O desconto é sempre sobre o PREÇO REGULAR (o preço regular não muda). Promoções não acumulam: em cada produto vale o maior desconto. {f.type === "percent" ? "Entre 1% e 90%." : "Por pacote/unidade de venda."}</p>
    </section>}

    {step === 3 && <section className="grid gap-4" aria-label="Período">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">Começa<input type="datetime-local" value={f.startsAtLocal} onChange={(e) => set("startsAtLocal", e.target.value)} className={inputClass} /></label>
        <label className="grid gap-1 text-sm font-medium">Termina<input type="datetime-local" value={f.endsAtLocal} onChange={(e) => set("endsAtLocal", e.target.value)} className={inputClass} /></label>
      </div>
      <p className="text-xs text-ad-muted">Horário de São Paulo. Para publicar é preciso um fim (até 120 dias). Começo no futuro = promoção agendada.</p>
    </section>}

    {step === 4 && <section className="grid gap-4" aria-label="Revisão">
      {pending && !pv && <p className="flex items-center gap-2 text-sm text-ad-muted"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />Calculando o impacto no servidor…</p>}
      {pv && <>
        <div className="grid gap-3 sm:grid-cols-4">
          {[["Produtos afetados", String(pv.productsAffected)], ["Opções de venda", String(pv.offersAffected)], ["Desconto médio", pct(pv.summary.avgDiscount)], ["Menor margem estimada", pv.showCost ? pct(pv.summary.minMargin) : "sem acesso a custo"]].map(([l, v]) => (
            <div key={l} className="rounded-xl border border-ad-line bg-ad-raised p-3"><p className="text-xs text-ad-muted">{l}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{v}</p></div>))}
        </div>
        {pv.blockers.length > 0 && <div role="alert" className="rounded-lg border border-ad-danger/30 bg-ad-danger-bg p-3 text-sm text-ad-danger">
          <p className="flex items-center gap-2 font-semibold"><Ban className="h-4 w-4" aria-hidden />Não é possível publicar</p>
          <ul className="mt-1 list-disc pl-5">{pv.blockers.slice(0, 10).map((b) => <li key={b.code}>{b.message}</li>)}</ul></div>}
        {pv.acks.length > 0 && <fieldset className="rounded-lg border border-ad-warning/30 bg-ad-warning-bg/60 p-3 text-sm">
          <legend className="flex items-center gap-2 px-1 font-semibold text-ad-warning"><AlertTriangle className="h-4 w-4" aria-hidden />Confirme que está ciente</legend>
          {pv.acks.map((a) => (<label key={a.code} className="flex min-h-10 items-start gap-2 py-1"><input type="checkbox" className="mt-0.5 size-4" checked={ack.includes(a.code)} onChange={(e) => setAck(e.target.checked ? [...ack, a.code] : ack.filter((x) => x !== a.code))} /><span>{a.message}</span></label>))}
        </fieldset>}
        {pv.warnings.length > 0 && <ul className="grid gap-1 text-sm" aria-label="Avisos">{pv.warnings.slice(0, 12).map((w) => <li key={w.code} className="flex gap-2 text-ad-ink-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-ad-muted" aria-hidden />{w.message}</li>)}</ul>}
        <div className="overflow-x-auto rounded-xl border border-ad-line">
          <table className="w-full min-w-[42rem] text-left text-sm" aria-label="Produtos afetados">
            <thead className="bg-ad-subtle text-xs text-ad-muted"><tr><th className="px-3 py-2 font-medium">Produto</th><th className="px-3 py-2 font-medium">Preço atual</th><th className="px-3 py-2 font-medium">Com a promoção</th><th className="px-3 py-2 font-medium">Desconto</th>
              <th className="px-3 py-2 font-medium">Ref. Mercado Livre</th>{pv.showCost && <th className="px-3 py-2 font-medium">Margem estimada</th>}<th className="px-3 py-2 font-medium">Estoque</th><th className="px-3 py-2 font-medium">Situação</th></tr></thead>
            <tbody>{pv.rows.map((r) => (<tr key={r.offerId} className="border-t border-ad-line align-top">
              <td className="px-3 py-2"><span className="font-medium">{r.productName}</span><span className="block text-xs text-ad-muted">{r.sku} · {r.offerLabel}</span></td>
              <td className="px-3 py-2 tabular-nums">{brl(r.currentCents)}{r.currentCents !== r.regularCents && <span className="block text-xs text-ad-muted">regular {brl(r.regularCents)}</span>}</td>
              <td className="px-3 py-2 font-semibold tabular-nums">{brl(r.promoCents)}</td>
              <td className="px-3 py-2 tabular-nums">{pct(r.discountRatio)}</td>
              <td className="px-3 py-2 tabular-nums">{r.mlReferenceCents == null ? "—" : brl(r.mlReferenceCents)}</td>
              {pv.showCost && <td className={cn("px-3 py-2 tabular-nums", r.marginRatio != null && r.marginRatio * 100 < pv.summary.minMarginPercentSetting && "font-semibold text-ad-danger")}>{r.unitCostCents == null ? "sem custo" : pct(r.marginRatio)}</td>}
              <td className="px-3 py-2 tabular-nums">{r.available}</td>
              <td className="px-3 py-2">{r.flags.some((x) => x.level === "block") ? <Badge tone="danger">Bloqueado</Badge> : !r.willApply ? <Badge tone="warning">Outra vence</Badge> : r.flags.some((x) => x.level === "ack") ? <Badge tone="warning">Atenção</Badge> : <Badge tone="success">Ok</Badge>}</td>
            </tr>))}</tbody></table>
        </div>
        {pv.truncated && <p className="text-xs text-ad-muted">Mostrando as primeiras linhas; todas foram consideradas no cálculo.</p>}
        <ImpactPanel action={live ? "promotion.update_live" : "promotion.publish"} />
        {pvFor !== draftKey && <p className="text-sm text-ad-warning">Você alterou algo depois da prévia. <button type="button" className="underline" onClick={runPreview}>Recalcular</button></p>}
      </>}
    </section>}

    {/* "Salvar rascunho" (em todos os passos): o painel compacto do rascunho — publicar tem o painel completo na prévia */}
    {!live && <ImpactPanel action="promotion.draft" compact />}
    <StepUpField stepUp={stepUp} id="su-promocao" />
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ad-line pt-4">
      <Button type="button" variant="ghost" onClick={() => go(Math.max(0, step - 1))} disabled={step === 0 || pending}>Voltar</Button>
      <div className="flex flex-wrap gap-2">
        {!live && <Button type="button" variant="secondary" onClick={() => save("draft")} disabled={pending || f.name.trim().length < 2}>Salvar rascunho</Button>}
        {step < 4 ? <Button type="button" onClick={() => go(step + 1)} disabled={pending}>Continuar</Button>
          : <Button type="button" onClick={() => save("publish")} disabled={!canPublish}>{pending ? "Salvando…" : live ? "Salvar alterações na promoção publicada" : "Publicar promoção"}</Button>}
      </div>
    </div>
    {step === 4 && pv && !canPublish && pv.blockers.length === 0 && !acksOk && <p className="-mt-3 text-right text-xs text-ad-muted">Marque as confirmações acima para publicar.</p>}
    {step === 4 && pv && pv.blockers.length === 0 && <p className="-mt-3 flex items-center justify-end gap-1 text-xs text-ad-muted"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />O servidor recalcula tudo ao publicar e recusa se o impacto mudou.</p>}
  </div>);
}

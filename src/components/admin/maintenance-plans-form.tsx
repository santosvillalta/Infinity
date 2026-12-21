"use client";
import { useActionState, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { ActionState } from "@/lib/admin-action";
import type { StepUpView } from "@/modules/auth/step-up";
import { maintenancePlanLimits as L, type MaintenancePlan, type MaintenancePlansDoc } from "@config/maintenance-plans";
import { StepUpField } from "./step-up-field";
import { useKeepForm } from "../use-keep-form";
import { Button, Card, Feedback, Input, Textarea } from "./ui";

/**
 * Editor dos pacotes da manutenção (TRABALHOS_E_MANUTENCAO.md §11). Tudo fica na tela até salvar (erro não apaga o que foi digitado); a
 * ordem é por botões ↑ ↓ (nada depende de arrastar). O servidor valida de novo (texto puro, limites, sem preço) e pede o código.
 */
const move = <T,>(a: T[], i: number, d: -1 | 1) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return a; [b[i], b[j]] = [b[j], b[i]]; return b; };
const newId = () => `pacote-${Date.now().toString(36)}`;

function Arrows({ i, n, label, onMove }: { i: number; n: number; label: string; onMove: (d: -1 | 1) => void }) {
  return (<span className="flex gap-1.5">
    <Button type="button" variant="secondary" className="w-11 p-0" disabled={i === 0} onClick={() => onMove(-1)} aria-label={`Subir: ${label}`}><ArrowUp className="h-4 w-4" aria-hidden /></Button>
    <Button type="button" variant="secondary" className="w-11 p-0" disabled={i === n - 1} onClick={() => onMove(1)} aria-label={`Descer: ${label}`}><ArrowDown className="h-4 w-4" aria-hidden /></Button>
  </span>);
}

/** Lista de textos curtos: acrescentar, tirar e reordenar. */
function TextList({ label, items, max, maxLen, onChange, addLabel }: { label: string; items: string[]; max: number; maxLen: number; onChange: (v: string[]) => void; addLabel: string }) {
  return (<div className="grid gap-2">
    <ol className="grid gap-2">{items.map((t, i) => (
      <li key={i} className="flex flex-wrap items-center gap-2">
        <label className="min-w-0 flex-1 basis-52"><span className="sr-only">{label} {i + 1}</span>
          <Input value={t} maxLength={maxLen} onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)))} /></label>
        <Arrows i={i} n={items.length} label={t || `${label} ${i + 1}`} onMove={(d) => onChange(move(items, i, d))} />
        <Button type="button" variant="danger" className="w-11 p-0" onClick={() => onChange(items.filter((_, k) => k !== i))} aria-label={`Tirar: ${t || `${label} ${i + 1}`}`}><Trash2 className="h-4 w-4" aria-hidden /></Button>
      </li>))}</ol>
    {items.length < max && <div><Button type="button" variant="secondary" size="sm" onClick={() => onChange([...items, ""])}><Plus className="h-4 w-4" aria-hidden />{addLabel}</Button></div>}
  </div>);
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="grid gap-1"><span className="text-sm font-medium">{label}</span>{children}{hint && <span className="text-xs text-ad-muted">{hint}</span>}</label>;
}

export function MaintenancePlansForm({ action, initial, version, stepUp }: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>; initial: MaintenancePlansDoc; version: string; stepUp: StepUpView;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useKeepForm(true);
  const [doc, setDoc] = useState<MaintenancePlansDoc>(initial);
  const setPlan = (i: number, p: Partial<MaintenancePlan>) => setDoc((d) => ({ ...d, plans: d.plans.map((x, k) => (k === i ? { ...x, ...p } : x)) }));
  const T = L.text;
  return (<form ref={form} action={formAction} className="grid gap-5">
    <input type="hidden" name="payload" value={JSON.stringify(doc)} />
    <input type="hidden" name="version" value={state.ok && state.id ? state.id : version} />

    <section aria-labelledby="pk-pacotes" className="grid gap-3">
      <h2 id="pk-pacotes" className="text-base font-semibold">Pacotes</h2>
      {doc.plans.map((p, i) => (<Card key={p.id} as="section" className="grid gap-4 p-4 sm:p-5" aria-label={`Pacote ${i + 1}: ${p.name}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">Pacote {i + 1}{p.name ? ` — ${p.name}` : ""}{!p.active && <span className="ml-2 rounded-full bg-ad-neutral-bg px-2 py-0.5 text-xs font-medium text-ad-neutral">fora da loja</span>}</p>
          <span className="flex flex-wrap gap-1.5">
            <Arrows i={i} n={doc.plans.length} label={p.name || `Pacote ${i + 1}`} onMove={(d) => setDoc((x) => ({ ...x, plans: move(x.plans, i, d) }))} />
            {doc.plans.length > L.plans.min && <Button type="button" variant="danger" size="md"
              onClick={() => { if (window.confirm(`Tirar o pacote “${p.name || i + 1}”? Ele só sai da loja quando você salvar.`)) setDoc((x) => ({ ...x, plans: x.plans.filter((_, k) => k !== i) })); }}>
              <Trash2 className="h-4 w-4" aria-hidden />Tirar pacote</Button>}
          </span>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Nome"><Input value={p.name} maxLength={T.name} onChange={(e) => setPlan(i, { name: e.target.value })} required /></Field>
          <Field label="Frequência da revisão" hint="Ex.: Revisão todo mês"><Input value={p.frequency} maxLength={T.frequency} onChange={(e) => setPlan(i, { frequency: e.target.value })} required /></Field>
          <Field label="Para quem é"><Textarea rows={2} value={p.audience} maxLength={T.audience} onChange={(e) => setPlan(i, { audience: e.target.value })} required /></Field>
          <div className="grid content-start gap-3">
            <Field label="Selo (opcional)" hint="Ex.: Recomendado. Vazio = sem selo."><Input value={p.badge} maxLength={T.badge} onChange={(e) => setPlan(i, { badge: e.target.value })} /></Field>
            <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" checked={p.active} onChange={(e) => setPlan(i, { active: e.target.checked })} className="h-5 w-5 accent-[var(--ad-accent)]" />Mostrar na loja</label>
          </div>
        </div>
        <div className="grid gap-2"><p className="text-sm font-medium">O que este pacote tem a mais <span className="font-normal text-ad-muted">(além do que todos incluem)</span></p>
          <TextList label="Item" items={p.items} max={L.items.max} maxLen={T.item} addLabel="Acrescentar item" onChange={(items) => setPlan(i, { items })} /></div>
      </Card>))}
      {doc.plans.length < L.plans.max && <div><Button type="button" variant="secondary"
        onClick={() => setDoc((d) => ({ ...d, plans: [...d.plans, { id: newId(), name: "", audience: "", frequency: "", items: [], badge: "", active: true }] }))}>
        <Plus className="h-4 w-4" aria-hidden />Acrescentar pacote</Button></div>}
    </section>

    <Card as="section" className="grid gap-3 p-4 sm:p-5" aria-labelledby="pk-todos">
      <h2 id="pk-todos" className="text-base font-semibold">Todos os pacotes incluem</h2>
      <TextList label="Item comum" items={doc.includes} max={L.includes.max} maxLen={T.include} addLabel="Acrescentar item" onChange={(includes) => setDoc((d) => ({ ...d, includes }))} />
    </Card>
    <Card as="section" className="grid gap-3 p-4 sm:p-5" aria-labelledby="pk-nao">
      <h2 id="pk-nao" className="text-base font-semibold">Não inclui</h2>
      <label><span className="sr-only">Não inclui</span><Textarea rows={2} value={doc.excludes} maxLength={T.excludes} onChange={(e) => setDoc((d) => ({ ...d, excludes: e.target.value }))} required /></label>
    </Card>
    <Card as="section" className="grid gap-3 p-4 sm:p-5" aria-labelledby="pk-formas">
      <h2 id="pk-formas" className="text-base font-semibold">Formas de atendimento</h2>
      {doc.ways.map((w, i) => (<div key={i} className="grid gap-3 rounded-xl border border-ad-line p-3 md:grid-cols-[14rem_minmax(0,1fr)_auto] md:items-end">
        <Field label={`Forma ${i + 1} — título`}><Input value={w.title} maxLength={T.wayTitle} onChange={(e) => setDoc((d) => ({ ...d, ways: d.ways.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)) }))} required /></Field>
        <Field label="Texto"><Input value={w.text} maxLength={T.wayText} onChange={(e) => setDoc((d) => ({ ...d, ways: d.ways.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)) }))} required /></Field>
        {doc.ways.length > L.ways.min && <Button type="button" variant="danger" className="w-11 p-0" aria-label={`Tirar: ${w.title || `forma ${i + 1}`}`}
          onClick={() => setDoc((d) => ({ ...d, ways: d.ways.filter((_, k) => k !== i) }))}><Trash2 className="h-4 w-4" aria-hidden /></Button>}
      </div>))}
      {doc.ways.length < L.ways.max && <div><Button type="button" variant="secondary" size="sm" onClick={() => setDoc((d) => ({ ...d, ways: [...d.ways, { title: "", text: "" }] }))}>
        <Plus className="h-4 w-4" aria-hidden />Acrescentar forma</Button></div>}
    </Card>

    <div className="grid gap-3">
      <p className="text-xs text-ad-muted">Só texto simples (sem os sinais &lt; e &gt;). O preço fica sempre &ldquo;sob consulta&rdquo;.</p>
      <StepUpField stepUp={stepUp} id="su-pacotes" />
      {state.error && <Feedback kind="error">{state.error}</Feedback>}
      {state.ok && <Feedback kind="success">Pacotes salvos: a página de Manutenção já mostra a nova versão.</Feedback>}
      <div><Button type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar e publicar"}</Button></div>
    </div>
  </form>);
}

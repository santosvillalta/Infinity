"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import type { ActionState } from "@/lib/admin-action";
import type { StepUpView } from "@/modules/auth/step-up";
import type { GuideTexts } from "@config/guides";
import { StepUpField } from "../step-up-field";
import { SuccessToast } from "../toast";
import { useKeepForm } from "../../use-keep-form";
import { Button, Card, Feedback, PageHeader, Select } from "../ui";
import { Field, TextField, offline, riskyWords, useUnsavedGuard } from "./shared";

type TextKey = Exclude<keyof GuideTexts, "categoryLines">;
type Spec = { key: TextKey; label: string; max: number; rows?: number };
const SECTIONS: { title: string; note?: string; fields: Spec[] }[] = [
  { title: "Página com a lista de guias (/guias)", fields: [
    { key: "listEyebrow", label: "Chapéu (palavra acima do título)", max: 40 }, { key: "listTitle", label: "Título", max: 90 }, { key: "listIntro", label: "Abertura", max: 400, rows: 3 },
    { key: "listSeoTitle", label: "Título no Google", max: 60 }, { key: "listSeoDescription", label: "Descrição no Google", max: 155, rows: 3 },
    { key: "ctaTitle", label: "Chamada no fim: título", max: 120 }, { key: "ctaText", label: "Texto", max: 300, rows: 3 }, { key: "ctaButton", label: "Botão (leva para Manutenção)", max: 60 }] },
  { title: "Página de Manutenção", note: "Bloco antes das perguntas. Quais guias entram se marca em cada guia.", fields: [{ key: "maintenanceTitle", label: "Título do bloco", max: 90 }] },
  { title: "Rodapé e nomes fixos", fields: [
    { key: "footerLabel", label: "Nome do link no rodapé", max: 30 }, { key: "answerLabel", label: "Quadro do topo de cada guia", max: 30 },
    { key: "readLabel", label: "Link do cartão", max: 30 }, { key: "othersTitle", label: "Lista no fim de cada guia", max: 60 }] },
];

export function GuideTextsForm({ action, initial, version, stepUp, breadcrumbs, guides, categories, impact }: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>; initial: GuideTexts; version: string; stepUp: StepUpView;
  breadcrumbs: { label: string; href?: string }[]; guides: { id: string; name: string; live: boolean }[]; categories: { id: string; slug: string; name: string }[]; impact: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(offline(action), {});
  const form = useKeepForm(true);
  const [texts, setTexts] = useState<GuideTexts>(initial);
  const [current, setCurrent] = useState(version);
  const [saved, setSaved] = useState(() => JSON.stringify(initial));
  const sent = useRef(saved);
  useEffect(() => { if (state.ok && state.id) { setCurrent(state.id); setSaved(sent.current); } }, [state]);
  useUnsavedGuard(JSON.stringify(texts) !== saved);
  useEffect(() => { if (state.field === "stepUpCode") document.getElementById("su-textos")?.focus(); }, [state]);
  const set = (k: TextKey, v: string) => setTexts((t) => ({ ...t, [k]: v }));
  const setLine = (i: number, p: Partial<GuideTexts["categoryLines"][number]>) => setTexts((t) => ({ ...t, categoryLines: t.categoryLines.map((l, k) => (k === i ? { ...l, ...p } : l)) }));
  const names = (refs: string[]) => refs.map((r) => categories.find((c) => c.id === r || c.slug === r)?.name).filter(Boolean).join(" e ") || "Categorias que não existem mais";
  const risky = riskyWords(texts);
  const save = <Button type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar na loja"}</Button>;
  const section = (s: (typeof SECTIONS)[number]) => (<Card key={s.title} as="section" className="grid gap-3 p-4 sm:p-5" aria-label={s.title}>
    <div><h2 className="text-base font-semibold">{s.title}</h2>{s.note && <p className="text-xs text-ad-muted">{s.note}</p>}</div>
    {s.fields.map((f) => <TextField key={f.key} label={f.label} value={texts[f.key]} max={f.max} rows={f.rows} onChange={(v) => set(f.key, v)} />)}
  </Card>);

  return (<form ref={form} action={formAction} onSubmit={() => { sent.current = JSON.stringify(texts); }} className="grid gap-5" noValidate>
    <input type="hidden" name="payload" value={JSON.stringify(texts)} />
    <input type="hidden" name="version" value={current} />
    {state.ok && <SuccessToast key={state.id} text="Textos salvos na loja." />}
    <div className="-mb-5"><PageHeader title="Textos que levam aos guias" breadcrumbs={breadcrumbs} description="Só aparecem na loja quando existe pelo menos um guia publicado." actions={save} /></div>
    {state.error && <Feedback kind="error" className="mb-0">{state.error}</Feedback>}
    {risky.length > 0 && <Feedback kind="warning" className="mb-0">Os textos falam em {risky.join(", ")}. Enquanto o Google analisa a loja, é melhor não falar de preço, estoque nem frete.</Feedback>}
    {section(SECTIONS[0]!)}
    {section(SECTIONS[1]!)}
    <Card as="section" className="grid gap-3 p-4 sm:p-5" aria-label="Categorias">
      <div><h2 className="text-base font-semibold">Categorias</h2><p className="text-xs text-ad-muted">Uma linha abaixo dos produtos.</p></div>
      {texts.categoryLines.map((l, i) => (<fieldset key={i} className="grid gap-3 rounded-xl border border-ad-line p-3">
        <legend className="px-1 text-sm font-semibold">{names(l.categories)}</legend>
        <TextField label="Frase" value={l.lead} max={120} onChange={(lead) => setLine(i, { lead })} />
        <TextField label="Texto do link" value={l.link} max={120} onChange={(link) => setLine(i, { link })} />
        <Field label="Leva para o guia"><Select value={l.guideId} onChange={(e) => setLine(i, { guideId: e.target.value })}>
          {!guides.some((g) => g.id === l.guideId) && <option value={l.guideId}>— escolha o guia —</option>}
          {guides.map((g) => <option key={g.id} value={g.id}>{g.name}{g.live ? "" : " (não está no ar)"}</option>)}
        </Select></Field>
      </fieldset>))}
    </Card>
    {section(SECTIONS[2]!)}
    <div className="grid gap-3">
      <StepUpField stepUp={stepUp} id="su-textos" />
      {state.error && <Feedback kind="error" className="mb-0">{state.error}</Feedback>}
      <div>{save}</div>
      {impact}
    </div>
  </form>);
}

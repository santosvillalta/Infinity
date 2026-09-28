"use client";
import { useActionState } from "react";
import type { ActionState } from "@/lib/admin-action";
import { Field, input, btn, Alert } from "./ui";

type Opt = { id: string; name: string };
type Values = Partial<Record<string, string | number | boolean | null>>;

export function ProductForm({ action, values = {}, categories, brands, mode }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; values?: Values; categories: Opt[]; brands: Opt[]; mode: "create" | "edit" }) {
  const [state, act, pending] = useActionState<ActionState, FormData>(action, {});
  const v = (k: string) => (values[k] == null ? "" : String(values[k]));
  const chk = (k: string) => Boolean(values[k]);
  return (
    <form action={act} className="grid gap-4 md:grid-cols-2">
      {values.id && <input type="hidden" name="$id" value={String(values.id)} />}
      {state.error && <div className="md:col-span-2"><Alert kind="error">{state.error}</Alert></div>}
      {state.ok && <div className="md:col-span-2"><Alert kind="ok">Salvo.</Alert></div>}
      {mode === "create" ? (
        <>
          <Field label="SKU canônico (imutável)" hint="Maiúsculas, números e hífen. Ex.: PCB-P39"><input name="sku" required className={`${input} font-mono`} pattern="[A-Z0-9][A-Z0-9-]*" /></Field>
          <Field label="Tipo"><select name="kind" className={input} defaultValue="simple"><option value="simple">Peça (simple)</option><option value="bundle">Kit / bundle</option></select></Field>
        </>
      ) : <div className="md:col-span-2 text-sm">SKU: <span className="font-mono">{v("sku")}</span> · tipo: {v("kind")}</div>}
      <Field label="Nome"><input name="name" required defaultValue={v("name")} className={input} /></Field>
      <Field label="Slug (URL)" hint="Vazio = gerado do nome"><input name="slug" defaultValue={v("slug")} className={input} pattern="[a-z0-9-]+" /></Field>
      <Field label="Categoria"><select name="categoryId" defaultValue={v("categoryId")} className={input}><option value="">—</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Marca"><select name="brandId" defaultValue={v("brandId")} className={input}><option value="">—</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
      <Field label="GTIN / EAN"><input name="gtin" defaultValue={v("gtin")} className={input} pattern="\d{8,14}" /></Field>
      <Field label="Modo de venda"><select name="saleMode" defaultValue={v("saleMode") || "both"} className={input}><option value="direct">Compra direta</option><option value="quote">Só orçamento</option><option value="both">Ambos</option></select></Field>
      <div className="md:col-span-2"><Field label="Descrição curta"><input name="shortDescription" defaultValue={v("shortDescription")} className={input} /></Field></div>
      <div className="md:col-span-2"><Field label="Descrição (HTML simples)"><textarea name="descriptionHtml" defaultValue={v("descriptionHtml")} rows={5} className={input} /></Field></div>
      <div className="md:col-span-2"><Field label="Especificações técnicas (HTML simples)"><textarea name="technicalHtml" defaultValue={v("technicalHtml")} rows={4} className={input} /></Field></div>
      <Field label="Peso (g) por unidade base"><input name="weightGrams" type="number" min={1} defaultValue={v("weightGrams")} className={input} /></Field>
      <Field label="Unidade base"><select name="baseUnit" defaultValue={v("baseUnit") || "un"} className={input}>{["un", "kit", "m", "kg"].map((u) => <option key={u} value={u}>{u}</option>)}</select></Field>
      <Field label="Altura (mm)"><input name="heightMm" type="number" min={1} defaultValue={v("heightMm")} className={input} /></Field>
      <Field label="Largura (mm)"><input name="widthMm" type="number" min={1} defaultValue={v("widthMm")} className={input} /></Field>
      <Field label="Comprimento (mm)"><input name="lengthMm" type="number" min={1} defaultValue={v("lengthMm")} className={input} /></Field>
      <Field label="Prazo de despacho (dias)" hint="Vazio = padrão da loja"><input name="leadTimeDays" type="number" min={1} defaultValue={v("leadTimeDays")} className={input} /></Field>
      <Field label="Estoque mínimo (alerta)"><input name="stockMin" type="number" min={0} defaultValue={v("stockMin") || "0"} className={input} /></Field>
      <Field label="Origem"><input name="origin" defaultValue={v("origin")} className={input} /></Field>
      <div className="md:col-span-2"><Field label="Garantia (vazio = texto global)"><input name="warrantyText" defaultValue={v("warrantyText")} className={input} /></Field></div>
      <Field label="SEO title"><input name="seoTitle" defaultValue={v("seoTitle")} className={input} /></Field>
      <Field label="SEO description"><input name="seoDescription" defaultValue={v("seoDescription")} className={input} /></Field>
      <Field label="Palavras-chave"><input name="seoKeywords" defaultValue={v("seoKeywords")} className={input} /></Field>
      {mode === "edit" && <Field label="Estoque do bundle"><select name="bundleStockMode" defaultValue={v("bundleStockMode") || "from_components"} className={input}><option value="from_components">Derivado dos componentes</option><option value="own">Próprio</option></select></Field>}
      <div className="flex flex-wrap gap-4 text-sm md:col-span-2">
        <label><input type="checkbox" name="allowBackorder" defaultChecked={chk("allowBackorder")} /> permitir venda sem estoque</label>
        <label><input type="checkbox" name="isFeatured" defaultChecked={chk("isFeatured")} /> destaque na home</label>
        <label><input type="checkbox" name="needsReview" defaultChecked={chk("needsReview")} /> precisa de revisão (bloqueia ativação)</label>
      </div>
      <div className="md:col-span-2"><button disabled={pending} className={btn}>{pending ? "Salvando…" : mode === "create" ? "Criar produto (rascunho)" : "Salvar"}</button></div>
    </form>
  );
}

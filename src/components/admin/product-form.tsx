"use client";
import { useActionState, useCallback, useEffect, useRef } from "react";
import { ChevronDown } from "lucide-react";
import type { ActionState } from "@/lib/admin-action";
import { FieldLabel, inputClass, Button, Alert } from "./ui";
import { DEFAULT_WARRANTY_TEXT } from "@config/warranty";
import { useKeepForm } from "../use-keep-form";
import { offlineAction } from "@/lib/offline-action";
import { FormDraftGuard } from "./draft-guard";

type Opt = { id: string; name: string };
type Values = Partial<Record<string, string | number | boolean | null>>;

/** Grupo recolhível (prévia UI/UX): o avançado fica atrás de um título claro (docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md §2 — "mais opções"). */
function Group({ title, hint, children, open = false }: { title: string; hint: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group rounded-xl border border-ad-line bg-ad-raised md:col-span-2">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-ad-muted">{hint}</span></span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-ad-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-4 border-t border-ad-line px-4 pb-4 pt-4 md:grid-cols-2">{children}</div>
    </details>
  );
}

/**
 * Cadastro de produto. Prévia UI/UX: 6 campos essenciais à vista; descrição, frete/estoque e opções avançadas em grupos
 * recolhíveis; rótulos agora envolvem o campo (antes não ficavam associados). MESMOS campos (`name`) e validações de
 * antes — só a apresentação mudou; o servidor revalida tudo.
 */
export function ProductForm({ action, values = {}, categories, brands, mode }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; values?: Values; categories: Opt[]; brands: Opt[]; mode: "create" | "edit" }) {
  const [state, act, pending] = useActionState<ActionState, FormData>(offlineAction(action, "produto"), {});
  const keep = useKeepForm(!!state.error);
  const v = (k: string) => (values[k] == null ? "" : String(values[k]));
  const chk = (k: string) => Boolean(values[k]);
  const check = "h-4 w-4 accent-[var(--ad-accent)]";
  // campo inválido dentro de um grupo FECHADO: o navegador não consegue mostrar o erro e o envio parece travado.
  // `invalid` não borbulha, mas passa pela fase de captura do formulário: abre o grupo antes do aviso do navegador.
  const formRef = useRef<HTMLFormElement>(null);
  const setForm = useCallback((el: HTMLFormElement | null) => { formRef.current = el; return keep(el); }, [keep]);
  useEffect(() => {
    const form = formRef.current; if (!form) return;
    const open = (e: Event) => { (e.target as HTMLElement).closest("details")?.setAttribute("open", ""); };
    form.addEventListener("invalid", open, true);
    return () => form.removeEventListener("invalid", open, true);
  }, []);
  return (
    <form ref={setForm} action={act} className="grid gap-4 md:grid-cols-2">
      <FormDraftGuard name="produto" result={state} />
      {values.id && <input type="hidden" name="$id" value={String(values.id)} />}
      {state.error && <div className="md:col-span-2"><Alert kind={state.unconfirmed ? "warn" : "error"}>{state.error}</Alert></div>}
      {state.ok && <div className="md:col-span-2"><Alert kind="ok">Salvo.</Alert></div>}

      {/* ===== essenciais ===== */}
      <FieldLabel label="Nome" hint="Como o cliente vê na loja." className="md:col-span-2"><input name="name" required defaultValue={v("name")} className={inputClass} /></FieldLabel>
      {mode === "create" ? (
        <>
          <FieldLabel label="Código (SKU)" hint="Não muda depois de criado. Maiúsculas, números e hífen. Ex.: PCB-P39"><input name="sku" required className={`${inputClass} font-mono`} pattern="[A-Z0-9][A-Z0-9-]*" /></FieldLabel>
          <FieldLabel label="Tipo"><select name="kind" className={inputClass} defaultValue="simple"><option value="simple">Peça avulsa</option><option value="bundle">Kit (várias peças)</option></select></FieldLabel>
        </>
      ) : <div className="text-sm md:col-span-2">Código: <span className="font-mono">{v("sku")}</span> · tipo: {v("kind")}</div>}
      <FieldLabel label="Categoria"><select name="categoryId" defaultValue={v("categoryId")} className={inputClass}><option value="">— escolher —</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FieldLabel>
      <FieldLabel label="Como vender"><select name="saleMode" defaultValue={v("saleMode") || "both"} className={inputClass}><option value="direct">Compra direta</option><option value="quote">Só orçamento</option><option value="both">Compra direta e orçamento</option></select></FieldLabel>
      <FieldLabel label="Resumo" hint="Uma frase que aparece junto do preço." className="md:col-span-2"><input name="shortDescription" defaultValue={v("shortDescription")} className={inputClass} /></FieldLabel>

      {/* ===== recolhíveis ===== */}
      <Group title="Descrição e especificações" hint="Texto completo e ficha técnica da página do produto (HTML simples).">
        <div className="md:col-span-2"><FieldLabel label="Descrição"><textarea name="descriptionHtml" defaultValue={v("descriptionHtml")} rows={5} className={`${inputClass} h-auto py-2`} /></FieldLabel></div>
        <div className="md:col-span-2"><FieldLabel label="Especificações técnicas"><textarea name="technicalHtml" defaultValue={v("technicalHtml")} rows={4} className={`${inputClass} h-auto py-2`} /></FieldLabel></div>
      </Group>

      <Group title="Frete e estoque" hint="Peso e medidas para o cálculo do frete, prazo de despacho e alerta de estoque.">
        <FieldLabel label="Peso (g) por unidade base"><input name="weightGrams" type="number" min={1} defaultValue={v("weightGrams")} className={inputClass} /></FieldLabel>
        <FieldLabel label="Unidade base"><select name="baseUnit" defaultValue={v("baseUnit") || "un"} className={inputClass}>{["un", "kit", "m", "kg"].map((u) => <option key={u} value={u}>{u}</option>)}</select></FieldLabel>
        <FieldLabel label="Altura (mm)"><input name="heightMm" type="number" min={1} defaultValue={v("heightMm")} className={inputClass} /></FieldLabel>
        <FieldLabel label="Largura (mm)"><input name="widthMm" type="number" min={1} defaultValue={v("widthMm")} className={inputClass} /></FieldLabel>
        <FieldLabel label="Comprimento (mm)"><input name="lengthMm" type="number" min={1} defaultValue={v("lengthMm")} className={inputClass} /></FieldLabel>
        <FieldLabel label="Prazo de despacho (dias)" hint="Vazio = padrão da loja"><input name="leadTimeDays" type="number" min={1} defaultValue={v("leadTimeDays")} className={inputClass} /></FieldLabel>
        <FieldLabel label="Estoque mínimo (alerta)"><input name="stockMin" type="number" min={0} defaultValue={v("stockMin") || "0"} className={inputClass} /></FieldLabel>
        {mode === "edit" && <FieldLabel label="Estoque do kit"><select name="bundleStockMode" defaultValue={v("bundleStockMode") || "from_components"} className={inputClass}><option value="from_components">Derivado dos componentes</option><option value="own">Próprio</option></select></FieldLabel>}
        <label className="flex min-h-10 items-center gap-2 text-sm md:col-span-2"><input type="checkbox" name="allowBackorder" defaultChecked={chk("allowBackorder")} className={check} />Permitir venda sem estoque</label>
      </Group>

      <Group title="Mais opções" hint="Marca, código de barras, endereço da página, garantia, busca (SEO) e destaque.">
        <FieldLabel label="Marca"><select name="brandId" defaultValue={v("brandId")} className={inputClass}><option value="">— sem marca —</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></FieldLabel>
        <FieldLabel label="Código de barras (GTIN / EAN)"><input name="gtin" defaultValue={v("gtin")} className={inputClass} pattern="\d{8,14}" /></FieldLabel>
        <FieldLabel label="Endereço da página (slug)" hint="Vazio = gerado do nome"><input name="slug" defaultValue={v("slug")} className={inputClass} pattern="[a-z0-9-]+" /></FieldLabel>
        <FieldLabel label="Origem"><input name="origin" defaultValue={v("origin")} className={inputClass} /></FieldLabel>
        <div className="md:col-span-2"><FieldLabel label="Garantia" hint={`Vazio = texto padrão da loja: ${DEFAULT_WARRANTY_TEXT}.`}><input name="warrantyText" defaultValue={v("warrantyText")} className={inputClass} /></FieldLabel></div>
        <FieldLabel label="Título para buscadores (SEO)"><input name="seoTitle" defaultValue={v("seoTitle")} className={inputClass} /></FieldLabel>
        <FieldLabel label="Descrição para buscadores (SEO)"><input name="seoDescription" defaultValue={v("seoDescription")} className={inputClass} /></FieldLabel>
        <FieldLabel label="Palavras-chave" className="md:col-span-2"><input name="seoKeywords" defaultValue={v("seoKeywords")} className={inputClass} /></FieldLabel>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm md:col-span-2">
          <label className="flex min-h-10 items-center gap-2"><input type="checkbox" name="isFeatured" defaultChecked={chk("isFeatured")} className={check} />Destaque na Home</label>
          <label className="flex min-h-10 items-center gap-2"><input type="checkbox" name="needsReview" defaultChecked={chk("needsReview")} className={check} />Precisa de revisão (bloqueia a publicação)</label>
        </div>
      </Group>

      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Salvando…" : mode === "create" ? "Criar produto (rascunho)" : "Salvar"}</Button>
        {mode === "create" && <p className="text-xs text-ad-muted">Fica como rascunho: fotos, preço e estoque podem vir depois.</p>}
      </div>
    </form>
  );
}

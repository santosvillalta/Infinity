"use client";
import { unstable_rethrow } from "next/navigation";
import { useEffect } from "react";
import type { ActionState } from "@/lib/admin-action";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { STORE_TIMEZONE } from "@/lib/dates";
import type { GuideTarget } from "@/modules/guides/guides.model";
import type { GuideTargets } from "@/modules/guides/guides.service";
import { Button, Input, Select, Textarea } from "../ui";

/** Peças comuns das telas de Guias. */
export const move = <T,>(a: T[], i: number, d: -1 | 1) => {
  const b = [...a]; const j = i + d;
  if (j < 0 || j >= b.length) return a;
  [b[i], b[j]] = [b[j]!, b[i]!];
  return b;
};

export type GuideAction = (s: ActionState, fd: FormData) => Promise<ActionState>;

/** r266 M-1: envio que falha (internet, sessão vencida, painel atualizado) não pode virar tela de erro e levar o que foi digitado. Redirecionamento e "não achado" do Next passam. */
export const offline = (action: GuideAction): GuideAction => async (s, fd) => {
  try { return await action(s, fd); }
  catch (e) { unstable_rethrow(e); return { error: "Não deu para enviar. O que você digitou continua aqui. Confira a internet e tente de novo. Se continuar, entre no painel em outra aba e tente outra vez; se ainda falhar, copie o seu texto e recarregue esta página." }; }
};

const UNSAVED = "Há mudanças que não foram salvas. Sair assim mesmo?";
/** Sair com mudança não salva: o navegador avisa; os links do painel perguntam. */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const before = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]");
      if (a && a.getAttribute("target") !== "_blank" && !window.confirm(UNSAVED)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("beforeunload", before); document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", before); document.removeEventListener("click", click, true); };
  }, [dirty]);
}

/** "22/12 às 15:40", no fuso da loja (igual no servidor e no navegador). */
export function when(value: Date | string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("pt-BR", { timeZone: STORE_TIMEZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(value)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} às ${p.hour}:${p.minute}`;
}

/** O texto fala em preço, estoque ou frete grátis? (Merchant Center em análise: o editor avisa, não bloqueia.) */
export const riskyWords = (value: unknown): string[] => {
  const text = JSON.stringify(value);
  return [[/R\$/i, "“R$”"], [/estoque/i, "“estoque”"], [/frete\s+gr[aá]tis/i, "“frete grátis”"]].flatMap(([re, name]) => ((re as RegExp).test(text) ? [name as string] : []));
};

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return <label className="grid min-w-0 gap-1"><span className="text-sm font-medium">{label}</span>{children}{hint && <span className="text-xs text-ad-muted">{hint}</span>}</label>;
}
export function TextField({ label, value, max, onChange, hint, rows }: { label: string; value: string; max: number; onChange: (v: string) => void; hint?: React.ReactNode; rows?: number }) {
  return (<Field label={label} hint={hint ?? `${value.length}/${max} caracteres.`}>
    {rows ? <Textarea rows={rows} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
      : <Input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />}
  </Field>);
}

export function Arrows({ i, n, label, onMove, onRemove }: { i: number; n: number; label: string; onMove: (d: -1 | 1) => void; onRemove?: () => void }) {
  return (<span className="flex shrink-0 gap-1.5">
    <Button type="button" variant="secondary" className="w-11 p-0" disabled={i === 0} onClick={() => onMove(-1)} aria-label={`Subir: ${label}`}><ArrowUp className="h-4 w-4" aria-hidden /></Button>
    <Button type="button" variant="secondary" className="w-11 p-0" disabled={i === n - 1} onClick={() => onMove(1)} aria-label={`Descer: ${label}`}><ArrowDown className="h-4 w-4" aria-hidden /></Button>
    {onRemove && <Remove label={label} onClick={onRemove} />}
  </span>);
}
export function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return <Button type="button" variant="secondary" className="w-11 shrink-0 p-0" onClick={onClick} aria-label={`Tirar: ${label}`}><X className="h-4 w-4" aria-hidden /></Button>;
}

export function Segmented<T extends string>({ label, options, value, onChange, className = "" }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (<div role="group" aria-label={label} className={`flex overflow-hidden rounded-lg border border-ad-line-strong ${className}`}>
    {options.map(([id, text]) => (<button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
      className={`min-h-11 flex-1 whitespace-nowrap px-2.5 text-sm lg:min-h-9 ${value === id ? "bg-ad-ink font-semibold text-ad-base" : "bg-ad-raised text-ad-ink-2"}`}>{text}</button>))}
  </div>);
}

// ------------------------------------------------------------------ destino de botão e link (não há campo de endereço livre)
export const targetValue = (t: GuideTarget) => (t.type === "maintenance" || t.type === "whatsapp" ? t.type : `${t.type}:${t.id}`);
const targetFrom = (v: string): GuideTarget => {
  if (v === "maintenance" || v === "whatsapp") return { type: v };
  const [type, id = ""] = v.split(":");
  return { type: type as "category" | "product" | "guide", id };
};
export function targetHref(targets: GuideTargets, t: GuideTarget): string | null {
  if (t.type === "maintenance") return "/manutencao";
  if (t.type === "whatsapp") return targets.whatsappUrl;
  const list = t.type === "category" ? targets.categories : t.type === "product" ? targets.products : targets.guides;
  return list.find((x) => x.id === t.id)?.href ?? null;
}

export function TargetSelect({ label, targets, value, self, onChange }: { label: string; targets: GuideTargets; value: GuideTarget; self: string; onChange: (t: GuideTarget) => void }) {
  const current = targetValue(value);
  const known = current === "maintenance" || current === "whatsapp"
    || (value.type === "category" ? targets.categories : value.type === "product" ? targets.products : targets.guides).some((x) => "id" in value && x.id === value.id);
  const off = !targetHref(targets, value);
  return (<div className="grid min-w-0 gap-1">
    <Select aria-label={label} value={known ? current : ""} onChange={(e) => e.target.value && onChange(targetFrom(e.target.value))}>
      {!known && <option value="">— escolha o destino —</option>}
      <optgroup label="Páginas">
        <option value="maintenance">Página de Manutenção</option>
        <option value="whatsapp">WhatsApp da loja</option>
      </optgroup>
      <optgroup label="Categorias">{targets.categories.map((c) => <option key={c.id} value={`category:${c.id}`}>Categoria: {c.name}{c.href ? "" : " (fora da loja)"}</option>)}</optgroup>
      <optgroup label="Guias">{targets.guides.filter((g) => g.id !== self).map((g) => <option key={g.id} value={`guide:${g.id}`}>Guia: {g.name}{g.href ? "" : " (não está no ar)"}</option>)}</optgroup>
      <optgroup label="Produtos">{targets.products.map((p) => <option key={p.id} value={`product:${p.id}`}>Produto: {p.name}{p.href ? "" : " (fora da loja)"}</option>)}</optgroup>
    </Select>
    {off && <p className="text-xs text-ad-warning">{known ? "Este destino não está no ar agora: o link não aparece na loja." : "Sem destino: o link não aparece na loja."}</p>}
  </div>);
}

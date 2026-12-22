"use client";
import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/admin-action";
import type { StepUpView } from "@/modules/auth/step-up";
import { couponsConfig as C } from "@config/coupons";
import { Button, Feedback, Field, Input } from "./ui";
import { cn } from "./ui/cn";
import { StepUpField } from "./step-up-field";
import { useKeepForm } from "../use-keep-form";

export type CouponFormValues = { code: string; type: "percent" | "fixed" | "free_shipping"; value: string; minSubtotal: string;
  maxUses: string; maxUsesPerCustomer: string; startsAt: string; endsAt: string };
const TYPES = [
  { v: "percent", label: "Porcentagem", hint: "Ex.: 10% nos produtos" },
  { v: "fixed", label: "Valor fixo", hint: "Ex.: R$ 20,00 nos produtos" },
  { v: "free_shipping", label: "Frete grátis", hint: "Zera o frete do pedido" },
] as const;
const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });

/**
 * Formulário de cupom (criar e editar — docs/03-funcionalidades/CUPONS_PAINEL.md). Cada campo explica o efeito em linguagem simples;
 * o SERVIDOR confere tudo de novo (tetos de `config/coupons.ts`, datas, código único) e pede o código do aplicativo. Sem hover.
 * Editar: o código não muda; o tipo trava quando o cupom já foi usado (`typeLocked`); `fingerprint` = a "foto" que a tela mostrou.
 */
export function CouponForm({ action, stepUp, initial, id, fingerprint, typeLocked = false }: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>; stepUp: StepUpView; initial?: CouponFormValues;
  id?: string; fingerprint?: string; typeLocked?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const form = useKeepForm(!!state.error);
  const [v, setV] = useState<CouponFormValues>(initial ?? { code: "", type: "percent", value: "", minSubtotal: "", maxUses: "", maxUsesPerCustomer: "", startsAt: "", endsAt: "" });
  const set = (k: keyof CouponFormValues) => (e: React.ChangeEvent<HTMLInputElement>) => setV((o) => ({ ...o, [k]: e.target.value }));
  const err = (f: string) => (state.field === f ? state.error : undefined);
  const editing = !!id;
  const p = editing ? "cpe" : "cpn";
  return (<form ref={form} action={formAction} className="grid gap-5" id={editing ? "coupon-edit" : "coupon-new"} noValidate>
    {id && <input type="hidden" name="id" value={id} />}
    {fingerprint && <input type="hidden" name="fingerprint" value={fingerprint} />}
    {state.error && (!state.field || !["code", "type", "value", "minSubtotal", "maxUses", "maxUsesPerCustomer", "startsAt", "endsAt"].includes(state.field)) && <Feedback kind="error">{state.error}</Feedback>}

    <Field label="Código do cupom" htmlFor={`${p}-code`} error={err("code")}
      hint={editing ? "O código não muda: clientes e pedidos já o conhecem. Para outro código, crie um cupom novo." : "O que o cliente digita no carrinho. Só letras, números e hífen, sem espaço (ex.: VOLTEI10). Maiúscula ou minúscula tanto faz."}>
      <Input id={`${p}-code`} name="code" value={v.code} onChange={(e) => setV((o) => ({ ...o, code: e.target.value.toUpperCase() }))} readOnly={editing}
        maxLength={30} autoComplete="off" spellCheck={false} autoCapitalize="characters" className={cn("font-mono uppercase tracking-wide", editing && "bg-ad-subtle")} />
    </Field>

    <fieldset className="grid gap-1">
      <legend className="mb-1 text-sm font-medium">Tipo de desconto</legend>
      <div className="grid gap-2 sm:grid-cols-3">{TYPES.map((t) => {
        const on = v.type === t.v; const disabled = typeLocked && !on;
        return (<label key={t.v} className={cn("flex min-h-14 flex-col justify-center rounded-lg border px-3 py-2 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ad-focus has-[:focus-visible]:ring-offset-2",
          on ? "border-2 border-ad-ink bg-ad-subtle" : "border-ad-line-strong", disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer")}>
          <input type="radio" name="type" value={t.v} checked={on} disabled={disabled} onChange={() => setV((o) => ({ ...o, type: t.v }))} className="sr-only" />
          <span className="font-medium">{t.label}</span><span className="text-xs text-ad-muted">{t.hint}</span>
        </label>);
      })}</div>
      {typeLocked && <p className="text-xs text-ad-muted">Este cupom já foi usado em pedidos: o tipo não muda. Para outro tipo, pause este e crie um novo.</p>}
      {err("type") && <p className="text-xs text-ad-danger">{err("type")}</p>}
    </fieldset>

    <div className="grid gap-4 md:grid-cols-2">
      {v.type !== "free_shipping" ? (
        <Field label={v.type === "percent" ? "Desconto (%)" : "Desconto (R$)"} htmlFor={`${p}-value`} error={err("value")}
          hint={v.type === "percent" ? `De 1% a ${C.maxPercent}%, sobre o valor dos produtos (o frete não entra).` : `De R$ ${reais(C.minFixedCents)} a R$ ${reais(C.maxFixedCents)}, sobre o valor dos produtos.`}>
          <Input id={`${p}-value`} name="value" value={v.value} onChange={set("value")} inputMode={v.type === "percent" ? "numeric" : "decimal"} autoComplete="off" placeholder={v.type === "percent" ? "10" : "20,00"} />
        </Field>
      ) : <p className="self-center rounded-lg border border-ad-line bg-ad-subtle p-3 text-sm">Frete grátis: o cliente não paga o frete; a loja paga o envio. Os produtos ficam com o preço normal.</p>}
      <Field label="Compra mínima (R$)" htmlFor={`${p}-min`} error={err("minSubtotal")}
        hint={v.type === "fixed" ? "Obrigatória no valor fixo e MAIOR que o desconto. Conta o valor dos produtos, antes do frete." : "Valor dos produtos no carrinho, antes do frete. Vazio = qualquer valor."}>
        <Input id={`${p}-min`} name="minSubtotal" value={v.minSubtotal} onChange={set("minSubtotal")} inputMode="decimal" autoComplete="off" placeholder="vazio" />
      </Field>
      <Field label="Usos por cliente" htmlFor={`${p}-per`} error={err("maxUsesPerCustomer")}
        hint="Ex.: 1 = cada cliente usa uma vez. Preenchido, o cupom só vale para quem ENTRA NA CONTA (sem conta, o site não sabe quem é). Vazio = sem limite por cliente.">
        <Input id={`${p}-per`} name="maxUsesPerCustomer" value={v.maxUsesPerCustomer} onChange={set("maxUsesPerCustomer")} inputMode="numeric" autoComplete="off" placeholder="vazio" />
      </Field>
      <Field label="Limite total de usos" htmlFor={`${p}-max`} error={err("maxUses")}
        hint="Quantos pedidos, somando todos os clientes. Vazio = sem limite (recomendado para cupom de cartão). Pedido não pago só ocupa a vaga enquanto segura o estoque.">
        <Input id={`${p}-max`} name="maxUses" value={v.maxUses} onChange={set("maxUses")} inputMode="numeric" autoComplete="off" placeholder="vazio" />
      </Field>
      <Field label="Começa em" htmlFor={`${p}-start`} error={err("startsAt")} hint="Horário de Brasília. Vazio = vale a partir de agora.">
        <Input id={`${p}-start`} name="startsAt" type="datetime-local" value={v.startsAt} onChange={set("startsAt")} />
      </Field>
      <Field label="Termina em" htmlFor={`${p}-end`} error={err("endsAt")} hint="Horário de Brasília. Vale até este minuto. Vazio = não vence (ex.: 28/02/2027 às 23:59).">
        <Input id={`${p}-end`} name="endsAt" type="datetime-local" value={v.endsAt} onChange={set("endsAt")} />
      </Field>
    </div>

    {!editing && <label className="flex min-h-11 items-start gap-3 rounded-xl border border-ad-line-strong p-3 text-sm">
      <input type="checkbox" name="isActive" defaultChecked className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ad-accent)]" />
      <span><strong>Ativo</strong>: o cupom vale no carrinho assim que for criado (dentro das datas). Desmarcado, nasce pausado.</span>
    </label>}
    {editing && <p className="text-xs text-ad-muted">Pedidos já feitos com este cupom mantêm o desconto que tiveram; a mudança vale para os próximos.</p>}

    <StepUpField stepUp={stepUp} id={`${p}-stepup`} />
    <div><Button type="submit" disabled={pending}>{pending ? "Salvando…" : editing ? "Salvar cupom" : "Criar cupom"}</Button></div>
  </form>);
}

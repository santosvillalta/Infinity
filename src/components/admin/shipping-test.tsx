"use client";
import { startTransition, useActionState } from "react";
import { plural } from "@/lib/pt-format";
import { Button, Input, Select, FieldLabel, Feedback } from "./ui";
import type { QuoteTestState } from "@/app/(admin)/admin/frete/actions";

/**
 * Simula a cotação do checkout. Resultado vem do servidor (mesmo cotador); nada é calculado aqui.
 * Envio pelo `onSubmit` (não `<form action>`): o React 19 RESETA os campos após uma form action, e o admin perdia
 * produto/quantidade/pacote a cada teste — trocar só o CEP respondia "Escolha um produto…". Os campos ficam como estão.
 */
export function ShippingTest({ action, offers }: { action: (s: QuoteTestState, fd: FormData) => Promise<QuoteTestState>; offers: { id: string; label: string }[] }) {
  const [s, formAction, pending] = useActionState(action, {});
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  };
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <FieldLabel label="CEP de destino"><Input name="destinationZip" required inputMode="numeric" placeholder="04567-000" /></FieldLabel>
        <FieldLabel label="Produto" hint="Usa as medidas cadastradas do produto." className="lg:col-span-2"><Select name="offerId" defaultValue=""><option value="">— informar pacote manualmente —</option>{offers.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></FieldLabel>
        <FieldLabel label="Quantidade"><Input name="quantity" type="number" min={1} defaultValue={1} /></FieldLabel>
        <FieldLabel label="Valor do pedido (R$)" hint="Para testar frete grátis. Exemplo: 350,00."><Input name="subtotal" inputMode="decimal" placeholder="350,00" /></FieldLabel>
      </div>
      <details className="text-sm"><summary className="cursor-pointer">Ou informe o pacote manualmente</summary>
        <p className="mt-2 text-xs text-ad-muted">Exemplo: uma caixa de 500 g, com 10 cm de altura, 15 de largura e 20 de comprimento.</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-4">
          <FieldLabel label="Peso (g)" hint="Em gramas, número inteiro. Ex.: 250 para 250 g (1 kg = 1000)"><Input name="weightG" inputMode="numeric" autoComplete="off" placeholder="500" /></FieldLabel>
          <FieldLabel label="Altura (cm)"><Input name="heightCm" inputMode="decimal" placeholder="10" /></FieldLabel>
          <FieldLabel label="Largura (cm)"><Input name="widthCm" inputMode="decimal" placeholder="15" /></FieldLabel>
          <FieldLabel label="Comprimento (cm)"><Input name="lengthCm" inputMode="decimal" placeholder="20" /></FieldLabel>
        </div></details>
      <Button type="submit" disabled={pending}>{pending ? "Consultando…" : "Testar frete"}</Button>
      {/* resultado anterior fica visível até o novo chegar, marcado como desatualizado */}
      <div aria-live="polite" aria-busy={pending} className={pending ? "opacity-60" : undefined}>
        {pending && (s.error || s.options) && <p className="mb-1 text-xs text-ad-muted">Atualizando…</p>}
        {s.error && <Feedback kind="error">{s.error}</Feedback>}
        {s.options && s.zip && <p className="mb-1 text-xs text-ad-muted">Resultado para o CEP {s.zip}</p>}
        {s.options && s.options.length === 0 && <Feedback kind="warning">{s.unavailable ?? "Nenhuma opção de entrega disponível para este CEP."}</Feedback>}
        {s.options && s.options.length > 0 && (
          <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
            {s.options.map((o) => <li key={`${o.providerId}:${o.serviceCode}`} className="flex flex-wrap justify-between gap-2 p-2"><span>{o.displayName}{o.etaDays != null && <span className="text-slate-500"> · até {plural(o.etaDays, "dia útil", "dias úteis")}</span>}</span><b>{o.priceLabel}</b></li>)}
          </ul>)}
      </div>
    </form>
  );
}

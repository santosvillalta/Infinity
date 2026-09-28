"use client";
import { useActionState } from "react";
import { Button, Input, Select, FieldLabel, Feedback } from "./ui";
import type { QuoteTestState } from "@/app/(admin)/admin/frete/actions";

/** Simula a cotação do checkout. Resultado vem do servidor (mesmo cotador); nada é calculado aqui. */
export function ShippingTest({ action, offers }: { action: (s: QuoteTestState, fd: FormData) => Promise<QuoteTestState>; offers: { id: string; label: string }[] }) {
  const [s, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FieldLabel label="CEP de destino"><Input name="destinationZip" required inputMode="numeric" placeholder="00000-000" /></FieldLabel>
        <FieldLabel label="Produto" hint="Usa as medidas cadastradas do produto."><Select name="offerId" defaultValue=""><option value="">— informar pacote manualmente —</option>{offers.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></FieldLabel>
        <FieldLabel label="Quantidade"><Input name="quantity" type="number" min={1} defaultValue={1} /></FieldLabel>
        <FieldLabel label="Valor do pedido (R$)" hint="Para testar frete grátis."><Input name="subtotal" inputMode="decimal" placeholder="0,00" /></FieldLabel>
      </div>
      <details className="text-sm"><summary className="cursor-pointer">Ou informe o pacote manualmente</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-4">
          <FieldLabel label="Peso (kg)"><Input name="weightKg" inputMode="decimal" /></FieldLabel>
          <FieldLabel label="Altura (cm)"><Input name="heightCm" inputMode="decimal" /></FieldLabel>
          <FieldLabel label="Largura (cm)"><Input name="widthCm" inputMode="decimal" /></FieldLabel>
          <FieldLabel label="Comprimento (cm)"><Input name="lengthCm" inputMode="decimal" /></FieldLabel>
        </div></details>
      <Button type="submit" disabled={pending}>{pending ? "Consultando…" : "Testar frete"}</Button>
      <div aria-live="polite">
        {s.error && <Feedback kind="error">{s.error}</Feedback>}
        {s.options && s.options.length === 0 && <Feedback kind="warning">{s.unavailable ?? "Nenhuma opção de entrega disponível para este CEP."}</Feedback>}
        {s.options && s.options.length > 0 && (
          <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
            {s.options.map((o) => <li key={`${o.providerId}:${o.serviceCode}`} className="flex flex-wrap justify-between gap-2 p-2"><span>{o.displayName}{o.etaDays != null && <span className="text-slate-500"> · até {o.etaDays} dia(s) úteis</span>}</span><b>{o.priceLabel}</b></li>)}
          </ul>)}
      </div>
    </form>
  );
}

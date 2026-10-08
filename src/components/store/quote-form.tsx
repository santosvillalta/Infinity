"use client";
import { useActionState, useState } from "react";
import { requestQuoteAction, type QuoteState } from "@/app/(storefront)/orcamento/actions";

const input = "mt-1 w-full rounded border border-black/20 bg-transparent px-3 py-2 text-sm dark:border-white/20";

/** `maintenance` só troca rótulo e exemplo do campo de descrição — o envio e o service são os mesmos. */
export function QuoteRequestForm({ offerId, offerLabel, maintenance = false }: { offerId: string | null; offerLabel: string | null; maintenance?: boolean }) {
  const [state, action, pending] = useActionState<QuoteState, FormData>(requestQuoteAction, {});
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  if (state.quoteNumber) return (<p className="rounded bg-green-50 px-3 py-3 text-sm text-green-900 dark:bg-green-950 dark:text-green-200">
    Recebemos seu pedido de orçamento: <b>#{state.quoteNumber}</b>. Retornamos com os valores por e-mail. Para acompanhar, use o mesmo e-mail em “Acompanhar orçamentos”.</p>);

  return (<form action={action} className="grid gap-3">
    <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
    {offerId && <input type="hidden" name="offerId" value={offerId} />}
    {state.error && <p role="alert" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{state.error}</p>}
    {offerLabel ? <p className="text-sm">Produto: <b>{offerLabel}</b></p>
      : <label className="text-sm">{maintenance ? "O que está acontecendo com o painel" : "O que você precisa"}<input name="description" required minLength={3}
        placeholder={maintenance ? "Ex.: uma faixa do painel apagou no canto direito" : "Ex.: módulo P3.9 outdoor, 20 peças"} className={input} /></label>}
    <label className="text-sm">Quantidade<input name="quantity" type="number" min={1} defaultValue={1} required className={input} /></label>
    <label className="text-sm">Nome<input name="name" required minLength={3} className={input} /></label>
    <label className="text-sm">Empresa (opcional)<input name="company" className={input} /></label>
    <label className="text-sm">E-mail<input name="email" type="email" required className={input} /></label>
    <label className="text-sm">Telefone / WhatsApp<input name="phone" required minLength={10} className={input} /></label>
    <label className="text-sm">CEP de entrega (opcional)<input name="zip" inputMode="numeric" className={input} /></label>
    <label className="text-sm">Observações<textarea name="message" rows={3} className={input} /></label>
    <div><button disabled={pending} className="rounded bg-blue-700 px-5 py-2.5 text-white disabled:opacity-60">{pending ? "Enviando…" : "Pedir orçamento"}</button></div>
  </form>);
}

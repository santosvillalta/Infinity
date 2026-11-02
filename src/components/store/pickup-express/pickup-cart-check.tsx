"use client";
import { useState, useTransition } from "react";
import { Loader2, Zap } from "lucide-react";
import { checkoutShippingAction } from "@/app/(storefront)/checkout/actions";
import { formatZipInput } from "@/components/store/product/purchase-model";
import { isPickupExpressOptionId } from "@config/pickup-express";

/** Carrinho (plano §2.2, desenho 1c): confere o CEP com a mesma cotação do checkout, que é quem decide. Se um item é o motivo, diz qual. */
export function PickupCartCheck() {
  const [zip, setZip] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const check = () => start(async () => {
    const r = await checkoutShippingAction(zip);
    if (!r.ok) { setResult(r.message); return; }
    const express = r.options.find((o) => isPickupExpressOptionId(o.id));
    if (express) setResult(`Dá para retirar. ${express.note ?? ""} Marque "Retirada expressa" na entrega do checkout.`);
    else setResult(r.pickupNotice ?? "A retirada expressa vale só para São Paulo (capital). As outras entregas continuam no checkout.");
  });
  return (<section aria-labelledby="precisa-hoje" className="mt-4 rounded-2xl border border-amber-300 bg-amber-50/60 p-4 text-sm dark:border-amber-700 dark:bg-amber-950/30" data-testid="carrinho-retirada">
    <h3 id="precisa-hoje" className="flex items-center gap-2 font-semibold"><Zap className="h-4 w-4 text-amber-600" aria-hidden />Precisa hoje?</h3>
    <p className="mt-1 text-st-muted">Retirada expressa em São Paulo (capital). Digite o CEP para conferir.</p>
    <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); check(); }}>
      <label className="sr-only" htmlFor="cep-retirada">CEP</label>
      <input id="cep-retirada" value={zip} onChange={(e) => setZip(formatZipInput(e.target.value))} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" className="h-11 min-w-0 flex-1 rounded-xl border border-st-line bg-st-surface px-3 outline-none focus:border-st-ink" />
      <button type="submit" disabled={busy} className="st-btn st-btn-secondary min-h-11">{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Conferindo" /> : "Verificar"}</button>
    </form>
    <p aria-live="polite" className="mt-2 empty:hidden">{result}</p>
  </section>);
}

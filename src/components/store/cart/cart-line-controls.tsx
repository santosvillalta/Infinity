"use client";
import { useId, useState, useTransition } from "react";
import { Loader2, Minus, Plus, Trash2 } from "lucide-react";
import { removeCartLineAction, updateCartQuantityAction } from "@/app/(storefront)/carrinho/actions";
import { quantityNoun, snapQuantity, stepQuantity } from "@/components/store/product/purchase-model";

type Props = {
  offerId: string; productName: string; quantity: number; minQty: number; qtyStep: number; packQty: number;
  baseUnit: { one: string; many: string }; suggestedQuantity: number | null;
};

/**
 * Quantidade de UMA linha: −/+ andam um passo e gravam na hora; digitar grava ao sair do campo/Enter.
 * O servidor revalida tudo (oferta, mínimo, passo, estoque, preço) e a página é recalculada por ele —
 * o valor aqui é só o pedido do cliente. Erro fica na própria linha, sem apagar nada.
 */
export function CartLineControls({ offerId, productName, quantity, minQty, qtyStep, packQty, baseUnit, suggestedQuantity }: Props) {
  const [text, setText] = useState(String(quantity));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ids = { qty: useId(), msg: useId() };
  const pack = packQty > 1;

  const save = (q: number) => {
    const valid = snapQuantity(q, minQty, qtyStep);
    setText(String(valid));
    if (valid === quantity) { setError(null); return; }
    start(async () => {
      const r = await updateCartQuantityAction(offerId, valid);
      if (r.error) { setError(r.error); setText(String(quantity)); } else setError(null);
    });
  };
  const remove = () => start(async () => { const r = await removeCartLineAction(offerId); if (r.error) setError(r.error); });

  return (<div className="grid gap-2">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div>
        <label htmlFor={ids.qty} className="sr-only">{pack ? `Quantidade de pacotes de ${productName}` : `Quantidade de ${productName}`}</label>
        <div className="inline-flex items-center rounded-full border border-st-line-strong bg-st-surface" aria-busy={pending || undefined}>
          <button type="button" aria-label={`Diminuir quantidade de ${productName}`} disabled={pending || quantity <= minQty} onClick={() => save(stepQuantity(quantity, -1, minQty, qtyStep))}
            className="st-icon-btn h-11 w-11 disabled:cursor-not-allowed disabled:opacity-35"><Minus className="h-4 w-4" aria-hidden /></button>
          <span className="flex h-11 items-center gap-1.5 px-0.5">
            <input id={ids.qty} inputMode="numeric" pattern="[0-9]*" value={text} disabled={pending} aria-describedby={error ? ids.msg : undefined}
              onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 6))}
              onBlur={() => save(Number(text))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(Number(text)); } }}
              style={{ width: `${Math.max(2, text.length) + 0.5}ch` }}
              className="h-full bg-transparent text-right text-base font-semibold tabular-nums outline-none disabled:opacity-60" />
            <span aria-hidden className="text-sm text-st-muted">{quantityNoun(Number(text) || quantity, packQty, baseUnit)}</span>
          </span>
          <button type="button" aria-label={`Aumentar quantidade de ${productName}`} disabled={pending} onClick={() => save(stepQuantity(quantity, 1, minQty, qtyStep))}
            className="st-icon-btn h-11 w-11 disabled:opacity-35"><Plus className="h-4 w-4" aria-hidden /></button>
        </div>
      </div>
      <button type="button" onClick={remove} disabled={pending} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm text-st-muted hover:text-st-ink disabled:opacity-50">
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}Remover<span className="sr-only"> {productName}</span></button>
    </div>
    {(minQty > 1 || qtyStep > 1) && <p className="text-xs text-st-muted">{minQty > 1 ? `Mínimo de ${minQty} ${quantityNoun(minQty, packQty, baseUnit)}` : ""}{qtyStep > 1 ? `${minQty > 1 ? ", " : ""}de ${qtyStep} em ${qtyStep}` : ""}</p>}
    <div aria-live="polite">
      {error && <p id={ids.msg} role="alert" className="text-sm text-amber-700 dark:text-amber-300">{error}</p>}
      {suggestedQuantity != null && suggestedQuantity !== quantity && !pending && <button type="button" onClick={() => save(suggestedQuantity)} className="st-btn st-btn-secondary mt-1 min-h-10 px-3.5 text-sm">
        Ajustar para {suggestedQuantity.toLocaleString("pt-BR")} {quantityNoun(suggestedQuantity, packQty, baseUnit)}</button>}
    </div>
  </div>);
}

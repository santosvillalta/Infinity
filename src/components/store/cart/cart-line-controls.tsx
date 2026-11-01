"use client";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Loader2, Minus, Plus, Trash2 } from "lucide-react";
import { removeCartLineAction, updateCartQuantityAction } from "@/app/(storefront)/carrinho/actions";
import { stockLabel, quantityNoun, snapQuantity, stepQuantity } from "@/components/store/product/purchase-model";
import { stockAdjustment } from "./cart-model";

type Props = {
  offerId: string; productName: string; quantity: number; minQty: number; qtyStep: number; packQty: number;
  baseUnit: { one: string; many: string }; suggestedQuantity: number | null;
  /** teto do seletor: o estoque disponível (mesma conta do servidor); null = sem teto (encomenda) */
  maxQuantity: number | null;
  /** estoque acima do teto de exibição: a linha diz só "Em estoque" (o número real não vem ao navegador) */
  plentyInStock?: boolean;
};

/**
 * Quantidade de UMA linha: −/+ andam um passo e gravam na hora; digitar grava ao sair do campo/Enter.
 * O servidor revalida tudo (oferta, mínimo, passo, estoque, preço) e a página é recalculada por ele —
 * o valor aqui é só o pedido do cliente. Erro fica na própria linha, sem apagar nada.
 */
export function CartLineControls({ offerId, productName, quantity, minQty, qtyStep, packQty, baseUnit, suggestedQuantity, maxQuantity, plentyInStock = false }: Props) {
  const [text, setText] = useState(String(quantity));
  const [error, setError] = useState<string | null>(null);
  /** aviso fixo (não some sozinho): o estoque diminuiu e ajustamos, ou o cliente tentou acima do estoque. A linha é remontada quando a
   *  quantidade muda (`key` da página), então o aviso também fica no `sessionStorage` do item por alguns minutos (sem ele, falha em silêncio). */
  const [notice, setNoticeState] = useState<string | null>(null);
  const storeKey = `infinity:aviso-carrinho:${offerId}`;
  const setNotice = (msg: string | null) => {
    setNoticeState(msg);
    try { if (msg) sessionStorage.setItem(storeKey, JSON.stringify({ msg, at: Date.now() })); else sessionStorage.removeItem(storeKey); } catch { /* sem armazenamento: o aviso vale só nesta tela */ }
  };
  useEffect(() => {
    try { const raw = sessionStorage.getItem(storeKey); if (!raw) return; const v = JSON.parse(raw) as { msg?: string; at?: number };
      if (typeof v.msg === "string" && typeof v.at === "number" && Date.now() - v.at < 10 * 60_000) setNoticeState(v.msg); else sessionStorage.removeItem(storeKey); } catch { /* idem */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [pending, start] = useTransition();
  const ids = { qty: useId(), msg: useId(), avail: useId() };
  const pack = packQty > 1;
  const availText = stockLabel({ maxQuantity, plenty: plentyInStock }, packQty, baseUnit);   // "3 pacotes disponíveis" / "Em estoque" (null onde não há compra)
  const only = (n: number) => `${n.toLocaleString("pt-BR")} ${quantityNoun(n, packQty, baseUnit)}`;

  // o estoque caiu com o item já no carrinho: ajusta para o máximo e avisa (uma vez por valor; o servidor revalida na mesma chamada)
  const target = stockAdjustment({ quantity, maxQuantity, minQty });
  const tried = useRef<number | null>(null);
  useEffect(() => {
    if (target == null || tried.current === target) return;
    tried.current = target;
    const msg = `O estoque diminuiu: ajustamos ${productName} para ${only(target)} (você tinha ${only(quantity)}).`;
    setText(String(target));
    // o aviso só vale depois que o servidor CONFIRMOU o ajuste (se recusar, fica só a mensagem de erro e nada é lembrado)
    start(async () => { const r = await updateCartQuantityAction(offerId, target); if (r.error) { setError(r.error); setText(String(quantity)); setNotice(null); } else setNotice(msg); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const save = (q: number) => {
    const valid = snapQuantity(q, minQty, qtyStep, maxQuantity);
    // "ajustamos" só quando o cliente pediu mais do que há E há o que comprar (com 0 em estoque a linha já diz "sem estoque")
    const msg = maxQuantity != null && maxQuantity >= Math.max(1, minQty) && q > maxQuantity ? `Só temos ${only(maxQuantity)} em estoque; ajustamos a quantidade.` : null;
    setText(String(valid));
    if (valid === quantity) { setError(null); setNotice(msg); return; }
    start(async () => {
      const r = await updateCartQuantityAction(offerId, valid);
      if (r.error) { setError(r.error); setText(String(quantity)); setNotice(null); } else { setError(null); setNotice(msg); }
    });
  };
  const remove = () => start(async () => { const r = await removeCartLineAction(offerId); if (r.error) setError(r.error); else setNotice(null); });

  return (<div className="grid gap-2">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div>
        <label htmlFor={ids.qty} className="sr-only">{pack ? `Quantidade de pacotes de ${productName}` : `Quantidade de ${productName}`}</label>
        <div className="inline-flex items-center rounded-full border border-st-line-strong bg-st-surface" aria-busy={pending || undefined}>
          <button type="button" aria-label={`Diminuir quantidade de ${productName}`} disabled={pending || quantity <= minQty} onClick={() => save(stepQuantity(quantity, -1, minQty, qtyStep))}
            className="st-icon-btn h-11 w-11 disabled:cursor-not-allowed disabled:opacity-35"><Minus className="h-4 w-4" aria-hidden /></button>
          <span className="flex h-11 items-center gap-1.5 px-0.5">
            <input id={ids.qty} inputMode="numeric" pattern="[0-9]*" value={text} disabled={pending} aria-describedby={[availText ? ids.avail : null, error ? ids.msg : null].filter(Boolean).join(" ") || undefined}
              onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 6))}
              onBlur={() => save(Number(text))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(Number(text)); } }}
              style={{ width: `${Math.max(2, text.length) + 0.5}ch` }}
              className="h-full bg-transparent text-right text-base font-semibold tabular-nums outline-none disabled:opacity-60" />
            <span aria-hidden className="text-sm text-st-muted">{quantityNoun(Number(text) || quantity, packQty, baseUnit)}</span>
          </span>
          <button type="button" aria-label={`Aumentar quantidade de ${productName}`} disabled={pending || (maxQuantity != null && quantity >= maxQuantity)} aria-describedby={availText ? ids.avail : undefined} onClick={() => save(stepQuantity(quantity, 1, minQty, qtyStep, maxQuantity))}
            className="st-icon-btn h-11 w-11 disabled:cursor-not-allowed disabled:opacity-35"><Plus className="h-4 w-4" aria-hidden /></button>
        </div>
      </div>
      <button type="button" onClick={remove} disabled={pending} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm text-st-muted hover:text-st-ink disabled:opacity-50">
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}Remover<span className="sr-only"> {productName}</span></button>
    </div>
    {availText && <p id={ids.avail} className="text-sm font-medium" data-testid="estoque-disponivel">{availText}</p>}
    {(minQty > 1 || qtyStep > 1) && <p className="text-xs text-st-muted">{minQty > 1 ? `Mínimo de ${minQty} ${quantityNoun(minQty, packQty, baseUnit)}` : ""}{qtyStep > 1 ? `${minQty > 1 ? ", " : ""}de ${qtyStep} em ${qtyStep}` : ""}</p>}
    <div aria-live="polite">
      {notice && <p role="status" className="mb-1 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{notice}</p>}
      {error && <p id={ids.msg} role="alert" className="text-sm text-amber-700 dark:text-amber-300">{error}</p>}
      {suggestedQuantity != null && suggestedQuantity !== quantity && !pending && <button type="button" onClick={() => save(suggestedQuantity)} className="st-btn st-btn-secondary mt-1 min-h-10 px-3.5 text-sm">
        Ajustar para {suggestedQuantity.toLocaleString("pt-BR")} {quantityNoun(suggestedQuantity, packQty, baseUnit)}</button>}
    </div>
  </div>);
}

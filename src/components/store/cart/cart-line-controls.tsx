"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Minus, Plus, Trash2 } from "lucide-react";
import { stockLabel, quantityNoun, snapQuantity, stepQuantity } from "@/components/store/product/purchase-model";
import { useCartSync, WhileSyncing } from "./cart-sync";
import { takeKeptError } from "./kept-notices";

type Props = {
  offerId: string; productName: string; quantity: number; minQty: number; qtyStep: number; packQty: number;
  baseUnit: { one: string; many: string }; suggestedQuantity: number | null;
  /** teto do seletor: o estoque disponível (mesma conta do servidor); null = sem teto (encomenda) */
  maxQuantity: number | null;
  /** estoque acima do teto de exibição: a linha diz só "Em estoque" (o número real não vem ao navegador) */
  plentyInStock?: boolean;
};

/**
 * Quantidade de UMA linha (R-243): −/+ mudam o número na hora e a loja grava uma vez, depois do último clique; digitar grava ao sair do
 * campo/Enter. O servidor revalida tudo (oferta, mínimo, passo, estoque, preço) e a página é recalculada por ele — o valor aqui é só o
 * pedido do cliente. Erro fica na própria linha, e o número volta ao confirmado.
 */
export function CartLineControls({ offerId, productName, quantity, minQty, qtyStep, packQty, baseUnit, suggestedQuantity, maxQuantity, plentyInStock = false }: Props) {
  const { store, feedback, syncing, showing } = useCartSync();
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  /** aviso fixo (não some sozinho): o estoque diminuiu e ajustamos, ou o cliente tentou acima do estoque. Fica também no `sessionStorage`
   *  do item por alguns minutos (sem ele, falha em silêncio). */
  const [notice, setNoticeState] = useState<string | null>(null);
  const storeKey = `infinity:aviso-carrinho:${offerId}`;
  const setNotice = (msg: string | null) => {
    setNoticeState(msg);
    try { if (msg) sessionStorage.setItem(storeKey, JSON.stringify({ msg, at: Date.now() })); else sessionStorage.removeItem(storeKey); } catch { /* sem armazenamento: o aviso vale só nesta tela */ }
  };
  useEffect(() => {
    const kept = takeKeptError(offerId);
    if (kept) setError(kept);
    try { const raw = sessionStorage.getItem(storeKey); if (!raw) return; const v = JSON.parse(raw) as { msg?: string; at?: number };
      if (typeof v.msg === "string" && typeof v.at === "number" && Date.now() - v.at < 10 * 60_000) setNoticeState(v.msg); else sessionStorage.removeItem(storeKey); } catch { /* idem */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { showing(offerId, error); return () => showing(offerId, null); }, [showing, offerId, error]);

  const removing = store.removing(offerId);
  const ids = { qty: useId(), msg: useId(), avail: useId() };
  const pack = packQty > 1;
  const availText = stockLabel({ maxQuantity, plenty: plentyInStock }, packQty, baseUnit);   // "3 pacotes disponíveis" / "Em estoque" (null onde não há compra)
  const only = (n: number) => `${n.toLocaleString("pt-BR")} ${quantityNoun(n, packQty, baseUnit)}`;

  const shown = store.value(offerId) ?? quantity;
  const saving = store.pending(offerId);
  const text = typed ?? String(shown);
  useEffect(() => { store.seen(offerId); }, [store, offerId, quantity]);

  /** aviso a mostrar quando o servidor confirmar o número pedido */
  const asked = useRef<string | null>(null);
  const answer = feedback[offerId];
  useEffect(() => {
    if (!answer) return;
    if (answer.error) { asked.current = null; setError(answer.error); setNotice(null); }
    else if (answer.notice) { setError(null); setNotice(answer.notice); }
    else if (answer.saved !== undefined) { setError(null); setNotice(asked.current); setAnnounce(`${productName}: ${only(answer.saved)}`); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer?.n]);

  const save = (q: number, now = false) => {
    const valid = snapQuantity(q, minQty, qtyStep, maxQuantity);
    // "ajustamos" só quando o cliente pediu mais do que há E há o que comprar (com 0 em estoque a linha já diz "sem estoque")
    const msg = maxQuantity != null && maxQuantity >= Math.max(1, minQty) && q > maxQuantity ? `Só temos ${only(maxQuantity)} em estoque; ajustamos a quantidade.` : null;
    setTyped(null); setError(null);
    if (valid !== shown) { asked.current = msg; setNotice(null); setAnnounce(""); store.request(offerId, valid, quantity); }
    if (!store.pending(offerId)) setNotice(msg);
    else if (now) store.flush(offerId);
  };
  // entra na mesma fila: o que ainda não foi gravado desta linha não vai mais, e sem resposta o botão volta em 10 s, com aviso
  const remove = () => { setError(null); setNotice(null); store.remove(offerId); };

  const atMin = shown <= minQty;
  const atMax = maxQuantity != null && shown >= maxQuantity;
  const button = "st-icon-btn h-11 w-11 disabled:cursor-not-allowed disabled:opacity-35 aria-disabled:cursor-not-allowed aria-disabled:opacity-35";
  return (<div className="grid gap-2">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div>
        <label htmlFor={ids.qty} className="sr-only">{pack ? `Quantidade de pacotes de ${productName}` : `Quantidade de ${productName}`}</label>
        <WhileSyncing align="start"><div className="inline-flex items-center rounded-full border border-st-line-strong bg-st-surface" aria-busy={saving || removing || undefined}>
          {/* no limite o botão fica `aria-disabled`, não `disabled`: desligar de vez jogaria o foco do teclado para o topo */}
          <button type="button" aria-label={`Diminuir quantidade de ${productName}`} disabled={removing} aria-disabled={atMin || undefined}
            onClick={() => { if (!atMin) save(stepQuantity(shown, -1, minQty, qtyStep)); }} className={button}><Minus className="h-4 w-4" aria-hidden /></button>
          <span className="flex h-11 items-center gap-1.5 px-0.5">
            <input id={ids.qty} inputMode="numeric" pattern="[0-9]*" value={text} disabled={removing} aria-describedby={[availText ? ids.avail : null, error ? ids.msg : null].filter(Boolean).join(" ") || undefined}
              onChange={(e) => setTyped(e.target.value.replace(/\D/g, "").slice(0, 6))}
              onBlur={() => { if (typed !== null) save(Number(typed)); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (typed !== null) save(Number(typed), true); else store.flush(offerId); } }}
              style={{ width: `${Math.max(2, text.length) + 0.5}ch` }}
              className="h-full bg-transparent text-right text-base font-semibold tabular-nums outline-none disabled:opacity-60" />
            <span aria-hidden className="text-sm text-st-muted">{quantityNoun(Number(text) || shown, packQty, baseUnit)}</span>
          </span>
          <button type="button" aria-label={`Aumentar quantidade de ${productName}`} disabled={removing} aria-disabled={atMax || undefined} aria-describedby={availText ? ids.avail : undefined}
            onClick={() => { if (!atMax) save(stepQuantity(shown, 1, minQty, qtyStep, maxQuantity)); }} className={button}><Plus className="h-4 w-4" aria-hidden /></button>
        </div></WhileSyncing>
      </div>
      <button type="button" onClick={remove} disabled={removing || syncing} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm text-st-muted hover:text-st-ink disabled:opacity-50">
        {removing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}Remover<span className="sr-only"> {productName}</span></button>
    </div>
    {availText && <p id={ids.avail} className="text-sm font-medium" data-testid="estoque-disponivel">{availText}</p>}
    {(minQty > 1 || qtyStep > 1) && <p className="text-xs text-st-muted">{minQty > 1 ? `Mínimo de ${minQty} ${quantityNoun(minQty, packQty, baseUnit)}` : ""}{qtyStep > 1 ? `${minQty > 1 ? ", " : ""}de ${qtyStep} em ${qtyStep}` : ""}</p>}
    {/* o leitor de tela ouve só o número CONFIRMADO pelo servidor, nunca cada clique */}
    <span className="sr-only" aria-live="polite">{announce}</span>
    <div aria-live="polite">
      {notice && <p role="status" className="mb-1 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{notice}</p>}
      {error && <p id={ids.msg} role="alert" className="text-sm text-amber-700 dark:text-amber-300">{error}</p>}
      {suggestedQuantity != null && suggestedQuantity !== shown && !saving && !syncing && <button type="button" onClick={() => save(suggestedQuantity, true)} className="st-btn st-btn-secondary mt-1 min-h-10 px-3.5 text-sm">
        Ajustar para {suggestedQuantity.toLocaleString("pt-BR")} {quantityNoun(suggestedQuantity, packQty, baseUnit)}</button>}
    </div>
  </div>);
}

"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { Check, Loader2, ShoppingBag } from "lucide-react";

/**
 * Versão COMPACTA da caixa de compra (Arq 46, opção B escolhida pelo dono em 07/12/2026). Aparece só quando a caixa inteira não cabe na tela
 * E os botões dela já saíram por cima (ver `sticky-box.tsx`): cola logo abaixo do cabeçalho e mostra o necessário para comprar — nome em 1 linha, preço,
 * a escolha atual (pacote × quantidade; "Alterar" leva de volta à caixa inteira) e os dois botões. Quem desenha é o PurchasePanel, por portal,
 * com o MESMO estado: os botões são `type="submit" form="form-carrinho"` (o mesmo formulário da caixa inteira e da barra do celular), então o
 * preço, a quantidade e a revalidação do servidor são exatamente os de sempre. Sem `id`, sem `data-testid` e sem rótulo repetidos da caixa
 * inteira: ela só existe no DOM enquanto está à mostra.
 */
export type CompactBuyBarProps = {
  name: string; choiceText: string;
  /** o preço (texto) ou, com a parceria, o preço cortado; `note`: o selo da parceria (Arq 49) */
  priceText: React.ReactNode; note?: React.ReactNode;
  buying: boolean; adding: boolean; busy: boolean;
  /** ação do "Comprar agora" (a mesma da caixa inteira) */
  buyAction: (formData: FormData) => void;
  onBuyClick: () => void; onAddClick: () => void;
  /** volta à caixa inteira, no pack/quantidade */
  onChange: () => void;
  addedOk: boolean; error?: string;
  /** altura real da compacta (px), a cada mudança: com "Adicionado"/erro ela cresce */
  onHeight?: (px: number) => void;
};

export function CompactBuyBar({ name, priceText, note, choiceText, buying, adding, busy, buyAction, onBuyClick, onAddClick, onChange, addedOk, error, onHeight }: CompactBuyBarProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const n = ref.current; if (!n || !onHeight) return;
    const ro = new ResizeObserver(() => onHeight(Math.ceil(n.getBoundingClientRect().height))); ro.observe(n); onHeight(Math.ceil(n.getBoundingClientRect().height));
    return () => ro.disconnect();
  }, [onHeight]);
  return (<section ref={ref} aria-label="Resumo da compra" data-testid="caixa-compacta"
    className="pointer-events-auto grid gap-2.5 rounded-2xl border border-st-line bg-st-surface p-3.5 shadow-[var(--st-shadow)]">
    <p className="truncate text-sm font-semibold" title={name}>{name}</p>
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[1.4rem] font-semibold leading-tight tabular-nums">{priceText}</p>
        {note}
        <p className="truncate text-xs text-st-muted">{choiceText}</p>
      </div>
      <button type="button" onClick={onChange} className="st-link inline-flex min-h-11 shrink-0 items-center px-1 text-sm font-medium">Alterar</button>
    </div>
    <div className="grid grid-cols-2 gap-2">
      <button type="submit" form="form-carrinho" formAction={buyAction} onClick={onBuyClick} disabled={busy} data-testid="comprar-agora-compacta"
        className="st-btn st-btn-primary min-h-11 px-2 text-sm disabled:opacity-60">{buying ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Indo…</> : "Comprar agora"}</button>
      <button type="submit" form="form-carrinho" onClick={onAddClick} disabled={busy} data-testid="adicionar-carrinho-compacta"
        className="st-btn st-btn-secondary min-h-11 px-2 text-sm disabled:opacity-60"><ShoppingBag className="h-4 w-4" aria-hidden />{adding ? "Adicionando…" : "Adicionar"}</button>
    </div>
    {/* só visual: quem ANUNCIA (região ao vivo e alerta) é a caixa inteira, sempre montada — senão o leitor de tela leria duas vezes */}
    <div>
      {addedOk && <p className="flex flex-wrap items-center gap-x-2 text-sm"><Check className="h-4 w-4" aria-hidden />Adicionado. <Link href="/carrinho" className="ui-link">Ver carrinho</Link></p>}
      {error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{error}</p>}
    </div>
  </section>);
}

"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { Button, Card, Feedback, Input, Select } from "@/components/admin/ui";
import { createSharedCartAction, previewSharedCartAction } from "@/app/(admin)/admin/carrinhos/actions";
import { sharedCartConfig } from "@config/shared-cart";
import { notCopiedText } from "@/components/store/shared-cart/left-out-model";
import { formatBRL } from "@/lib/money";

export type OfferOption = { offerId: string; productName: string; sku: string; offerLabel: string; packQty: number; minQty: number; qtyStep: number };
type Item = { offerId: string; quantity: number };
type Preview = NonNullable<Awaited<ReturnType<typeof previewSharedCartAction>>["preview"]>;

/** sem acento e em minúsculas: "lampada" acha "Lâmpada" */
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function SharedCartBuilder({ offers, initialName, initialItems }: { offers: OfferOption[]; initialName: string; initialItems: Item[] }) {
  const byId = new Map(offers.map((o) => [o.offerId, o]));
  const [name, setName] = useState(initialName);
  const [days, setDays] = useState<number>(sharedCartConfig.defaultValidityDays);
  const [items, setItems] = useState<Item[]>(initialItems.filter((i) => byId.has(i.offerId)));
  const [notCopied] = useState(() => initialItems.filter((i) => !byId.has(i.offerId)).length);   // "Duplicar" avisa o que ficou para trás
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const asked = useRef(0);

  // total e avisos vêm do servidor (mesmas regras da loja); só a resposta do pedido mais novo vale
  useEffect(() => {
    const n = ++asked.current;
    if (!items.length) { setPreview(null); return; }
    const t = setTimeout(async () => {
      const r = await previewSharedCartAction(items);
      if (n === asked.current) { setPreview(r.preview); if (r.error) setError(r.error); }
    }, 250);
    return () => clearTimeout(t);
  }, [items]);

  const found = query.trim().length < 2 ? [] : offers.filter((o) => !items.some((i) => i.offerId === o.offerId) && plain(`${o.productName} ${o.sku} ${o.offerLabel}`).includes(plain(query.trim()))).slice(0, 12);
  const change = (offerId: string, quantity: number) => { setError(null); setItems((l) => l.map((i) => (i.offerId === offerId ? { ...i, quantity } : i))); };
  const unitsOf = (o: OfferOption) => (o.packQty > 1 ? `pacote ${o.offerLabel}` : o.offerLabel);

  return (<div className="grid max-w-2xl gap-4 pb-4">
    {notCopied > 0 && <Feedback kind="warning">{notCopiedText(notCopied)}</Feedback>}
    <label className="grid gap-1 text-sm font-medium">Nome para você reconhecer
      <Input value={name} maxLength={sharedCartConfig.nameMaxLength} onChange={(e) => setName(e.target.value)} />
      <span className="text-xs font-normal text-ad-muted">O cliente não vê. Não escreva dados pessoais.</span></label>

    <label className="grid gap-1 text-sm font-medium">Buscar por nome ou código
      <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" /></label>
    {query.trim().length >= 2 && (found.length === 0
      ? <p className="text-sm text-ad-muted">Nenhum produto publicado com esse nome ou código.</p>
      : <ul className="grid gap-2">{found.map((o) => (
          <li key={o.offerId}><button type="button" className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-ad-line bg-ad-raised px-3 py-2 text-left text-sm"
            onClick={() => { setError(null); setItems((l) => [...l, { offerId: o.offerId, quantity: o.minQty }]); setQuery(""); }}>
            <span><span className="block font-medium">{o.productName}</span><span className="block text-xs text-ad-muted">{o.sku} · {unitsOf(o)}</span></span>
            <Plus className="h-4 w-4 shrink-0" aria-hidden /></button></li>))}</ul>)}

    {items.map((i) => {
      const o = byId.get(i.offerId)!;
      const line = preview?.items.find((l) => l.offerId === i.offerId);
      return (<Card key={i.offerId} className="grid gap-2 p-4">
        <div><p className="font-medium">{o.productName}</p><p className="text-xs text-ad-muted">{o.sku} · {unitsOf(o)}</p></div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button type="button" variant="secondary" size="sm" aria-label={`Diminuir ${o.productName}`} disabled={i.quantity - o.qtyStep < o.minQty} onClick={() => change(i.offerId, i.quantity - o.qtyStep)}><Minus className="h-4 w-4" aria-hidden /></Button>
            <Input aria-label={`Quantidade de ${o.productName}`} inputMode="numeric" className="w-20 text-center" value={String(i.quantity)}
              onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "")); if (n > 0) change(i.offerId, n); }} />
            <Button type="button" variant="secondary" size="sm" aria-label={`Aumentar ${o.productName}`} onClick={() => change(i.offerId, i.quantity + o.qtyStep)}><Plus className="h-4 w-4" aria-hidden /></Button>
          </div>
          <span className="font-semibold tabular-nums">{line && !line.unavailable ? formatBRL(line.lineTotalCents) : "—"}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setItems((l) => l.filter((x) => x.offerId !== i.offerId))}><Trash2 className="h-4 w-4" aria-hidden />Remover</Button>
        </div>
        {line?.unavailable && <Feedback kind="warning">{line.unavailable}</Feedback>}
      </Card>);
    })}

    <p className="flex items-baseline justify-between text-lg"><span>Total hoje, sem frete</span><strong className="tabular-nums">{preview ? formatBRL(preview.totalCents) : "—"}</strong></p>
    <label className="grid gap-1 text-sm font-medium">Link vale por
      <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>{sharedCartConfig.validityDays.map((d) => <option key={d} value={d}>{d === 1 ? "1 dia" : `${d} dias`}</option>)}</Select></label>
    {error && <Feedback kind="error">{error}</Feedback>}
    <Button type="button" disabled={saving || !items.length} onClick={() => start(async () => {
      setError(null);
      const r = await createSharedCartAction({ name, validityDays: days, items });
      if (r?.error) setError(r.error);
    })}>{saving ? "Gerando…" : "Gerar link"}</Button>
  </div>);
}

"use client";
import { useState } from "react";
import { btn, btnGhost, Select } from "@/components/admin/ui";
import { linkAction } from "../actions";

export type LinkableProduct = { id: string; name: string; offers: { id: string; label: string; packQty: number; isActive: boolean }[] };

/** Produto → opção de venda → Confirmar. Nada é escolhido pelo título; só vem preenchido o que o vínculo já guardava. */
export function LinkForm({ importId, code, products, productId, offerId, strong }: { importId: string; code: string; products: LinkableProduct[]; productId: string | null; offerId: string | null; strong: boolean }) {
  const [product, setProduct] = useState(productId ?? "");
  const [offer, setOffer] = useState(offerId ?? "");
  const offers = products.find((p) => p.id === product)?.offers ?? [];
  const pick = (id: string) => { setProduct(id); const o = products.find((p) => p.id === id)?.offers ?? []; setOffer(o.length === 1 ? o[0].id : ""); };
  return (<form action={linkAction} className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
    <input type="hidden" name="importId" value={importId} /><input type="hidden" name="code" value={code} />
    <div className="grid min-w-0 gap-2">
      <Select name="productId" required aria-label={`Produto para ${code}`} value={product} onChange={(e) => pick(e.target.value)}>
        <option value="">Escolha o produto</option>
        {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
      {offers.length > 0 && <Select name="offerId" required aria-label={`Opção de venda para ${code}`} value={offer} onChange={(e) => setOffer(e.target.value)}>
        <option value="">Escolha a opção de venda</option>
        {offers.map((o) => <option key={o.id} value={o.id}>{o.label}{o.packQty > 1 ? ` — ${o.packQty.toLocaleString("pt-BR")} unidades` : " — 1 unidade"}{o.isActive ? "" : " (fora da loja)"}</option>)}
      </Select>}
    </div>
    <button className={`${strong ? btn : btnGhost} min-h-11 w-full md:w-auto`}>Confirmar</button>
  </form>);
}

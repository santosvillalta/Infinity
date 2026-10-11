"use client";
import { SafeImg } from "@/components/store/safe-img";
import { ProductArt } from "@/components/store/product-tile";
import { artForCategory } from "@/components/store/tile-model";
import type { OrderPreview, ProductThumb as Thumb } from "@/modules/orders/order-thumbs";
import { cn } from "./ui/cn";

const SIZE = { sm: "h-9 w-9", md: "h-12 w-12" } as const;

/** Foto principal ATUAL do produto num item de pedido. Sem foto, ou se a foto falhar: a ilustração da peça (a mesma da loja). */
export function ProductThumb({ thumb, size = "md", className }: { thumb: Thumb | undefined; size?: keyof typeof SIZE; className?: string }) {
  const art = <ProductArt kind={artForCategory(thumb?.categoryName ?? null)} className="h-full w-full p-1" />;
  return (<span className={cn("inline-grid shrink-0 place-items-center overflow-hidden rounded-lg border border-ad-line bg-ad-subtle dark:bg-[#2c2f36]", SIZE[size], className)}>
    {thumb?.url
      ? <SafeImg src={thumb.url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" fallback={art} />
      : art}
  </span>);
}

/** Lista de pedidos: até 3 fotos sobrepostas, "+N" quando há mais itens, e o nome do item principal (maior valor). */
export function OrderProducts({ preview }: { preview: OrderPreview | undefined }) {
  if (!preview || preview.total === 0) return <span className="text-ad-muted">—</span>;
  const main = preview.shown[0];
  return (<span className="flex min-w-0 items-center gap-2.5">
    <span className="flex shrink-0 -space-x-3" aria-hidden="true">
      {preview.shown.map((s, i) => <ProductThumb key={`${s.productId}-${i}`} thumb={s.thumb} size="sm" className="ring-2 ring-ad-raised" />)}
      {preview.extra > 0 && <span className="relative grid h-9 w-9 place-items-center rounded-lg border border-ad-line bg-ad-raised text-xs font-semibold tabular-nums ring-2 ring-ad-raised">+{preview.extra}</span>}
    </span>
    <span className="min-w-0 leading-snug">
      <span className="line-clamp-2">{main.quantity > 1 ? `${main.quantity}× ` : ""}{main.name}</span>
      {preview.total > 1 && <span className="block text-xs text-ad-muted">{preview.total} produtos no pedido</span>}
    </span>
  </span>);
}

import { SafeImg } from "@/components/store/safe-img";
import { ProductArt } from "@/components/store/product-tile";
import { artForCategory } from "@/components/store/tile-model";
import type { ProductThumb } from "@/modules/orders/order-thumbs";

const SIZE = { sm: "h-12 w-12", md: "h-16 w-16" } as const;

/**
 * Foto do produto num item de pedido da ÁREA DO CLIENTE (mesma regra do painel: foto principal ATUAL; sem foto, ou se ela
 * falhar, a ilustração da peça pela categoria, como na loja). Decorativa: o nome do item vem ao lado, em texto.
 */
export function ItemThumb({ thumb, size = "sm" }: { thumb: ProductThumb; size?: keyof typeof SIZE }) {
  const art = <ProductArt kind={artForCategory(thumb.categoryName)} className="h-full w-full p-1" />;
  return (<span aria-hidden="true" className={`inline-grid shrink-0 place-items-center overflow-hidden rounded-xl border border-st-line bg-st-soft ${SIZE[size]}`}>
    {thumb.url ? <SafeImg src={thumb.url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" fallback={art} /> : art}
  </span>);
}

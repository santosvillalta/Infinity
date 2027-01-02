import { storeDefaults } from "@config/store";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { ImageOff } from "lucide-react";
import { openSharedPage } from "@/modules/shared-cart/public-access";
import { CARD_HEIGHT, CARD_TYPE, CARD_WIDTH } from "@/modules/shared-cart/share-card";
import { storedCardVersion } from "@/modules/shared-cart/card-store";
import { CARD_LAYOUT } from "@/modules/shared-cart/share-card";
import { AddSharedCartButton } from "@/components/store/shared-cart/add-button";
import { offerText } from "@/components/store/cart/cart-model";
import { storeContact } from "@/modules/settings/store-contact";
import { absoluteUrl } from "@/modules/seo/seo.service";
import { trustedRequestIp } from "@/lib/request-ip";
import { formatBRL } from "@/lib/money";

/** R-232 (docs/03-funcionalidades/R-232_CARRINHO_POR_LINK.md): o carrinho que a loja montou. Abrir NÃO grava nada. */
export const dynamic = "force-dynamic";

const load = cache(async (codigo: string) => openSharedPage(codigo, await trustedRequestIp()));

export async function generateMetadata({ params }: { params: Promise<{ codigo: string }> }): Promise<Metadata> {
  const { codigo } = await params;
  const link = await load(codigo);
  const title = `Seu carrinho na ${storeDefaults.name}`, description = "Confira os itens e coloque no carrinho.";
  // o endereço muda quando a imagem muda (o WhatsApp guarda a prévia por endereço)
  const version = link.kind === "ok" ? (await storedCardVersion(link.view.id)) ?? `${CARD_LAYOUT}0` : `${CARD_LAYOUT}loja`;
  const image = absoluteUrl(`/separado/${encodeURIComponent(codigo)}/imagem/${version}`);
  return {
    title: { absolute: title }, description,
    robots: { index: false, follow: false },
    referrer: "no-referrer",                       // o endereço com o código não segue para outro site
    openGraph: { title, description, type: "website", images: [{ url: image, width: CARD_WIDTH, height: CARD_HEIGHT, type: CARD_TYPE }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function SharedCartPage({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  const [link, { whatsappUrl }] = await Promise.all([load(codigo), storeContact()]);
  const doubt = whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary min-h-12 w-full">Tirar uma dúvida</a>;
  const products = <Link href="/c" className="st-btn st-btn-primary min-h-12 w-full">Ver produtos</Link>;

  if (link.kind !== "ok") {
    return (
      <div className="mx-auto max-w-lg px-4 py-14 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{link.kind === "busy" ? "Muitos acessos seguidos" : "Este link não está mais disponível"}</h1>
        <p className="mt-3 text-st-muted">{link.kind === "busy" ? "Aguarde um instante e atualize a página." : "Fale com a gente para receber um novo, ou veja os produtos da loja."}</p>
        <div className="mt-6 grid gap-3">{products}{doubt}</div>
      </div>
    );
  }

  const { items, totalCents, unavailableCount, code } = link.view;
  const none = unavailableCount === items.length;
  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Separamos estes produtos para você</h1>
      <p className="mt-2 text-st-muted">Confira os itens e coloque no carrinho.</p>
      <ul className="mt-6 grid gap-3">
        {items.map((i) => (
          <li key={i.offerId} className="flex gap-4 rounded-2xl border border-st-line bg-st-surface p-4">
            <div className={`flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-st-soft ${i.unavailable ? "opacity-50" : ""}`}>
              {i.imageUrl ? <img src={i.imageUrl} alt="" className="h-full w-full object-contain" /> : <ImageOff className="h-6 w-6 text-st-muted" aria-hidden />}
            </div>
            <div className="min-w-0 flex-1">
              <p className={`font-medium ${i.unavailable ? "text-st-muted" : ""}`}>{i.productName}</p>
              <p className="text-sm text-st-muted">{offerText(i)}</p>
              {i.unavailable
                ? <p className="mt-1 text-sm font-semibold text-amber-800 dark:text-amber-300">{i.unavailable}</p>
                : <p className="mt-1 font-semibold tabular-nums">{formatBRL(i.lineTotalCents)}</p>}
            </div>
          </li>
        ))}
      </ul>
      {!none && <p className="mt-5 flex items-baseline justify-between text-lg"><span>Total</span><strong className="tabular-nums">{formatBRL(totalCents)}</strong></p>}
      <p className="mt-1 text-sm text-st-muted">Frete calculado no carrinho. Preço e estoque confirmados na compra.</p>
      {none
        ? <p role="status" className="mt-5 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">Nenhum destes produtos está disponível agora.</p>
        : unavailableCount > 0 && <p role="status" className="mt-5 text-sm text-amber-700 dark:text-amber-300">
            {unavailableCount === 1 ? "1 produto está indisponível e não vai para o carrinho." : `${unavailableCount} produtos estão indisponíveis e não vão para o carrinho.`}
          </p>}
      <div className="mt-4 grid gap-3">
        {none ? products : <AddSharedCartButton code={code} />}
        {doubt}
      </div>
    </div>
  );
}

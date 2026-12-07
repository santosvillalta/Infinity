import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireCustomer } from "@/lib/customer-session";
import { listMyReviews, reviewableProducts, reviewDisplayName } from "@/modules/product-feedback/reviews.service";
import { ItemThumb } from "@/components/store/account/item-thumb";
import { ReviewForm } from "@/components/store/account/review-form";
import { productReviews as cfg, RATING_LABELS } from "@config/product-feedback";

export const dynamic = "force-dynamic";
export const metadata = { title: "Avaliar produto", robots: { index: false } };

/**
 * Avaliar (`?produto=<slug>`, só entre os que a pessoa pode avaliar) ou editar (`?editar=<número>`, só a própria). Fora disso: volta para a
 * lista, sem erro. O servidor confere tudo de novo ao salvar.
 */
export default async function ReviewFormPage({ searchParams }: { searchParams: Promise<{ produto?: string; editar?: string }> }) {
  const me = await requireCustomer("/minha-conta/avaliacoes");
  const sp = await searchParams;
  const nameExample = reviewDisplayName(me.name, false);
  const back = <Link href="/minha-conta/avaliacoes" className="-mb-2 inline-flex min-h-10 w-fit items-center gap-1 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Avaliações</Link>;
  const editing = sp.editar ? (await listMyReviews(me.id)).find((r) => r.number === sp.editar) : null;
  const target = editing ? null : (await reviewableProducts(me.id)).find((p) => p.productSlug === sp.produto);
  if (!editing && !target) return (<div className="grid grid-cols-[minmax(0,1fr)] max-w-3xl gap-6">{back}
    <p className="rounded-2xl border border-dashed border-st-line-strong p-5 text-sm">Este produto não está na sua lista para avaliar. Veja os produtos recebidos em &quot;Avaliações&quot;.</p></div>);
  const card = editing ? { name: editing.productName, sub: "Editando a sua avaliação", thumb: editing.thumb } : { name: target!.productName, sub: `Pedido nº ${target!.orderNumber} · recebido em ${new Date(target!.deliveredAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`, thumb: target!.thumb };
  return (<div className="grid grid-cols-[minmax(0,1fr)] max-w-3xl gap-6">{back}
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{editing ? "Editar avaliação" : "Avaliar produto"}</h1>
    <section className="grid gap-5 rounded-2xl border border-st-line bg-st-surface p-4 sm:p-6">
      <div className="flex items-center gap-3.5 rounded-2xl border border-st-line bg-st-bg p-3"><ItemThumb thumb={card.thumb} size="md" />
        <div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{card.name}</p><p className="text-sm text-st-muted">{card.sub}</p></div></div>
      {editing?.hiddenReason && <p role="note" className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
        O texto está oculto na loja (motivo: {editing.hiddenReason}). Se você mudar o texto, a equipe confere antes de mostrar de novo. A nota vale na hora.</p>}
      <ReviewForm productSlug={editing ? editing.productSlug ?? "" : target!.productSlug} number={editing?.number} version={editing?.version}
        initial={editing ? { rating: editing.rating, body: editing.body ?? "", anonymous: editing.anonymous } : undefined}
        labels={RATING_LABELS} nameExample={nameExample} max={cfg.bodyMax} />
    </section>
  </div>);
}

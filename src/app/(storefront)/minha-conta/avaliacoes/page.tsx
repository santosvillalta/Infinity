import Link from "next/link";
import { requireCustomer } from "@/lib/customer-session";
import { listMyReviews, productReviewsEnabled, reviewableProducts } from "@/modules/product-feedback/reviews.service";
import { ItemThumb } from "@/components/store/account/item-thumb";
import { Stars } from "@/components/store/product/stars";
import { removeReviewAction } from "./actions";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Avaliações", robots: { index: false } };

const dateBR = (d: Date) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const MSG: Record<string, string> = { publicada: "Avaliação publicada. Obrigado! Ela já aparece na página do produto.", editada: "Avaliação atualizada.",
  apagada: "Avaliação apagada. Ela saiu da página do produto e da média.", erro: "Não foi possível apagar agora. Tente de novo em instantes." };

/** "Avaliações" na conta (PR 3 — desenho §2.1): produtos recebidos para avaliar e as minhas (editar e apagar). Só da conta da sessão. */
export default async function MyReviewsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const me = await requireCustomer("/minha-conta/avaliacoes");
  const sp = await searchParams;
  const [on, todo, mine] = await Promise.all([productReviewsEnabled(), reviewableProducts(me.id), listMyReviews(me.id)]);
  return (<div className="grid grid-cols-[minmax(0,1fr)] max-w-3xl gap-6">
    <header><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Avaliações</h1>
      <p className="mt-1 text-st-muted">Produtos que você comprou pela sua conta e recebeu. Sua avaliação ajuda outros clientes.</p></header>
    {sp.msg && MSG[sp.msg] && <p role="status" className="rounded-2xl bg-st-soft p-4 text-sm">{MSG[sp.msg]}</p>}
    {!on && <p className="rounded-2xl border border-dashed border-st-line-strong p-4 text-sm text-st-muted">As avaliações ainda não estão abertas na loja.</p>}
    {on && <section aria-labelledby="para-avaliar" className="grid gap-3">
      <h2 id="para-avaliar" className="text-lg font-semibold">Para avaliar</h2>
      {todo.length === 0 ? <p className="text-sm text-st-muted">Nenhum produto esperando avaliação. Quando uma compra feita pela sua conta for entregue, ela aparece aqui.</p>
        : <ul className="grid gap-2.5">{todo.map((p) => (<li key={p.productSlug} className="grid grid-cols-[auto_1fr] items-center gap-3.5 rounded-2xl border border-st-line bg-st-surface p-3 sm:grid-cols-[auto_1fr_auto]">
          <ItemThumb thumb={p.thumb} size="md" />
          <div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{p.productName}</p><p className="text-sm text-st-muted">Pedido nº {p.orderNumber} · recebido em {dateBR(p.deliveredAt)}</p></div>
          <Link href={`/minha-conta/avaliacoes/avaliar?produto=${p.productSlug}`} className="st-btn st-btn-primary col-span-2 min-h-11 sm:col-span-1">Avaliar</Link></li>))}</ul>}
    </section>}
    <section aria-labelledby="minhas" className="grid gap-3">
      <h2 id="minhas" className="text-lg font-semibold">Minhas avaliações</h2>
      {mine.length === 0 ? <p className="text-sm text-st-muted">Você ainda não avaliou nenhum produto.</p>
        : <ul className="grid gap-2.5">{mine.map((r) => (<li key={r.number} className="grid gap-2.5 rounded-2xl border border-st-line bg-st-surface p-4">
          <div className="flex items-center gap-3.5"><ItemThumb thumb={r.thumb} />
            <div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{r.productSlug ? <Link href={`/p/${r.productSlug}#avaliacoes`} className="ui-link">{r.productName}</Link> : r.productName}</p>
              <p className="flex flex-wrap items-center gap-2 text-sm text-st-muted"><Stars value={r.rating} size="sm" /> Publicada em {dateBR(r.createdAt)}{r.anonymous ? ` · como Cliente ${brand.of}` : ""}{r.reply ? ` · com resposta ${brand.of}` : ""}</p></div></div>
          {r.body && <p className="whitespace-pre-line text-[0.95rem] [overflow-wrap:anywhere]">{r.body}</p>}
          {r.hiddenReason && <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">O texto está oculto na loja. Motivo: {r.hiddenReason}. A nota continua valendo; se quiser, edite o texto — a equipe confere o texto novo antes de mostrar de novo.</p>}
          <div className="flex flex-wrap gap-2">
            <Link href={`/minha-conta/avaliacoes/avaliar?editar=${r.number}`} className="st-btn st-btn-secondary min-h-11">Editar</Link>
            <details className="w-full sm:w-auto"><summary className="inline-flex min-h-11 cursor-pointer items-center px-2 text-sm font-medium text-st-muted">Apagar…</summary>
              <form action={removeReviewAction} className="mt-2 grid gap-2 rounded-xl bg-st-soft p-3 text-sm"><input type="hidden" name="numero" value={r.number} />
                <p>A avaliação sai da loja e da média, e o texto é apagado de verdade. Depois, você pode avaliar de novo.</p>
                <div><button type="submit" className="st-btn st-btn-secondary min-h-11">Apagar avaliação</button></div></form></details>
          </div></li>))}</ul>}
    </section>
  </div>);
}

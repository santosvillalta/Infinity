import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import type { PublicReview, ReviewSummary } from "@/modules/product-feedback/product-feedback.public-repo";
import { productReviews as cfg } from "@config/product-feedback";
import { ratingText, Stars } from "./stars";

const dateBR = (d: Date | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

/**
 * "Avaliações" (PR 3 — desenho §2.1). Só com o interruptor ligado. Resumo (média, total, barras), filtro por nota por LINK (sem hover;
 * as notas baixas são fáceis de achar), lista e o "Como funcionam". Sem avaliação: estado vazio honesto, NENHUMA estrela.
 */
export function ProductReviews({ slug, summary, items, total, stars, all, page }: { slug: string; summary: ReviewSummary; items: PublicReview[]; total: number; stars: number | null; all: boolean; page: number }) {
  const href = (q: string) => `/p/${slug}${q}#avaliacoes`;
  const pages = Math.max(1, Math.ceil(total / cfg.pageSize));
  return (<section id="avaliacoes" aria-labelledby="avaliacoes-titulo" className="scroll-mt-28">
    <div className="mb-6"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">Quem comprou e recebeu</p>
      <h2 id="avaliacoes-titulo" className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-[1.7rem]">Avaliações</h2></div>
    {summary.count === 0 || summary.average === null
      ? <div className="grid max-w-2xl gap-1.5 rounded-[1.25rem] border border-dashed border-st-line-strong p-5"><p className="font-semibold">Ainda sem avaliações</p>
          <p className="text-sm text-st-muted">Quem comprar e receber este produto na Infinity poderá avaliar. Não mostramos nota antes disso.</p></div>
      : <div className="grid gap-8 @3xl:grid-cols-[20rem_minmax(0,1fr)] @3xl:gap-12">
        <aside className="h-fit rounded-[1.25rem] border border-st-line bg-st-surface p-5 @3xl:sticky @3xl:top-28">
          <div className="flex items-center gap-3.5"><span className="text-[2.8rem] font-bold leading-none tracking-tight">{ratingText(summary.average)}</span>
            <div><Stars value={summary.average} size="lg" /><p className="mt-1 text-sm text-st-muted">{plural(summary.count, "avaliação", "avaliações")}</p></div></div>
          <ul className="mt-4 grid gap-1" aria-label="Quantas avaliações por nota">{([5, 4, 3, 2, 1] as const).map((n) => {
            const c = summary.distribution[n]; const pct = summary.count ? Math.round((c / summary.count) * 100) : 0;
            return (<li key={n}><Link href={c ? href(`?nota=${n}`) : "#avaliacoes"} aria-current={stars === n ? "true" : undefined} aria-disabled={!c || undefined}
              className={`grid min-h-10 grid-cols-[4.6rem_1fr_2rem] items-center gap-2.5 rounded-lg px-1.5 text-sm ${stars === n ? "bg-st-soft font-semibold text-st-ink" : "text-st-muted"} ${c ? "hover:bg-st-soft" : "pointer-events-none"}`}>
              <span>{n === 1 ? "1 estrela" : `${n} estrelas`}</span>
              <span aria-hidden className="h-2 overflow-hidden rounded-full bg-st-soft"><span className="block h-full rounded-full bg-amber-500 dark:bg-amber-400" style={{ width: `${pct}%` }} /></span>
              <span className="text-right tabular-nums">{c}</span></Link></li>);
          })}</ul>
          <p className="mt-4 border-t border-st-line pt-4 text-[13px] leading-relaxed text-st-muted"><b className="text-st-ink">Como funcionam as avaliações:</b> só avalia quem comprou e
            recebeu este produto na Infinity. Avaliação negativa não é apagada. Se um texto tiver ofensa ou dado pessoal, só o texto fica oculto — a nota continua contando.</p>
        </aside>
        <div className="min-w-0">
          <nav aria-label="Filtrar por nota" className="mb-2 flex flex-wrap gap-2">
            <Link href={href("")} aria-current={!stars ? "true" : undefined} className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm ${!stars ? "border-transparent bg-st-ink font-semibold text-st-bg" : "border-st-line bg-st-surface"}`}>Todas ({summary.count})</Link>
            {([5, 4, 3, 2, 1] as const).filter((n) => summary.distribution[n] > 0).map((n) => (
              <Link key={n} href={href(`?nota=${n}`)} aria-current={stars === n ? "true" : undefined} className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm ${stars === n ? "border-transparent bg-st-ink font-semibold text-st-bg" : "border-st-line bg-st-surface"}`}>
                {n} {n === 1 ? "estrela" : "estrelas"} ({summary.distribution[n]})</Link>))}
          </nav>
          <ol className="divide-y divide-st-line" aria-label="Avaliações">{items.map((r, i) => (
            <li key={i} className="py-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><Stars value={r.rating} />
                <span className="font-semibold [overflow-wrap:anywhere]">{r.displayName}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--st-g)_14%,transparent)] px-2.5 py-0.5 text-[12.5px] font-semibold"><BadgeCheck className="h-3.5 w-3.5" aria-hidden />Compra verificada</span>
                <span className="text-[13px] text-st-muted">{dateBR(r.createdAt)}{r.edited ? " · editada depois da resposta" : ""}</span></div>
              {r.body ? <p className="mt-2.5 max-w-3xl whitespace-pre-line leading-relaxed [overflow-wrap:anywhere]">{r.body}</p>
                : r.hiddenReason ? <p className="mt-2.5 text-sm italic text-st-muted">O texto desta avaliação foi ocultado porque tinha {r.hiddenReason}. A nota continua valendo.</p> : null}
              {r.reply && <div className="mt-3 max-w-3xl rounded-r-xl border-l-4 border-st-line-strong bg-st-soft px-4 py-3 text-[14.5px] leading-relaxed"><p className="text-xs font-semibold">Resposta da Infinity · {dateBR(r.replyAt)}</p>
                <p className="mt-0.5 whitespace-pre-line [overflow-wrap:anywhere]">{r.reply}</p></div>}
            </li>))}</ol>
          {items.length === 0 && <p className="py-5 text-sm text-st-muted">Nenhuma avaliação com esta nota.</p>}
          {!all && total > items.length && <Link href={href(`?avaliacoes=todas${stars ? `&nota=${stars}` : ""}`)} className="st-btn st-btn-secondary mt-3 min-h-12">Ver mais avaliações ({total})</Link>}
          {all && pages > 1 && <nav aria-label="Páginas das avaliações" className="mt-4 flex flex-wrap gap-2">{Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
            <Link key={n} href={href(`?avaliacoes=todas&pagina_av=${n}${stars ? `&nota=${stars}` : ""}`)} aria-current={n === page ? "page" : undefined}
              className={`st-btn min-h-11 min-w-11 px-3 ${n === page ? "st-btn-primary" : "st-btn-secondary"}`}>{n}</Link>))}</nav>}
        </div>
      </div>}
  </section>);
}

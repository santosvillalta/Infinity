import Link from "next/link";
import type { PublicQuestion } from "@/modules/product-feedback/product-feedback.public-repo";
import { productQuestions as cfg } from "@config/product-feedback";
import { AskQuestionForm } from "./ask-question-form";

const dateBR = (d: Date | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

/**
 * "Perguntas e respostas" (PR 2 — desenho §2.1). Só existe com o interruptor ligado. Lista SÓ o que a equipe respondeu (sem nome de
 * quem perguntou); texto sempre como texto (React escapa). "Ver todas" pagina no servidor (`?perguntas=todas&pagina=N`).
 */
export function ProductQuestions({ slug, items, total, all, page, loggedIn }: { slug: string; items: PublicQuestion[]; total: number; all: boolean; page: number; loggedIn: boolean }) {
  const pages = Math.max(1, Math.ceil(total / cfg.pageSize));
  return (<section id="perguntas" aria-labelledby="perguntas-titulo" className="scroll-mt-28">
    <div className="mb-6"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">Perguntas públicas</p>
      <h2 id="perguntas-titulo" className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-[1.7rem]">Perguntas e respostas</h2>
      <p className="mt-1.5 max-w-2xl text-st-muted">Perguntas de outros clientes, respondidas pela equipe Infinity. Uma pergunta só aparece aqui depois de respondida.</p></div>
    <div className="grid gap-8 @3xl:grid-cols-[minmax(0,1fr)_22rem] @3xl:gap-12">
      <div className="min-w-0 @3xl:order-1">
        {items.length === 0
          ? <div className="grid gap-1.5 rounded-[1.25rem] border border-dashed border-st-line-strong p-5"><p className="font-semibold">Ainda não há perguntas respondidas</p>
              <p className="text-sm text-st-muted">Seja o primeiro a perguntar. Para falar em particular, use &quot;Tire sua dúvida sobre este produto&quot;.</p></div>
          : <ol className="divide-y divide-st-line" aria-label="Perguntas respondidas">{items.map((q, i) => (
            <li key={i} className="py-4 first:pt-0">
              <p className="flex gap-2.5 font-semibold leading-relaxed"><span aria-hidden className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-st-soft text-xs font-extrabold">P</span>
                <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]"><span className="sr-only">Pergunta: </span>{q.question}</span></p>
              <p className="mt-2 flex gap-2.5 leading-relaxed text-st-muted"><span aria-hidden className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-st-ink text-xs font-extrabold text-st-bg">R</span>
                <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]"><span className="sr-only">Resposta da Infinity: </span>{q.answer}</span></p>
              <p className="ml-[2.125rem] mt-1.5 text-xs text-st-muted">Resposta da Infinity em {dateBR(q.answeredAt)}</p>
            </li>))}</ol>}
        {!all && total > items.length && <Link href={`/p/${slug}?perguntas=todas#perguntas`} className="st-btn st-btn-secondary mt-4 min-h-12 w-full">Ver todas as perguntas ({total})</Link>}
        {all && pages > 1 && <nav aria-label="Páginas das perguntas" className="mt-4 flex flex-wrap gap-2">{Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
          <Link key={n} href={`/p/${slug}?perguntas=todas&pagina=${n}#perguntas`} aria-current={n === page ? "page" : undefined}
            className={`st-btn min-h-11 min-w-11 px-3 ${n === page ? "st-btn-primary" : "st-btn-secondary"}`}>{n}</Link>))}</nav>}
      </div>
      <div className="@3xl:order-2 @3xl:sticky @3xl:top-28 @3xl:self-start"><AskQuestionForm productSlug={slug} loggedIn={loggedIn} min={cfg.bodyMin} max={cfg.bodyMax} /></div>
    </div>
  </section>);
}

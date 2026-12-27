import Link from "next/link";
import type { GuideDoc } from "@/modules/guides/guides.model";
import type { ResolvedBlock, ResolvedLink } from "@/modules/guides/guides.public-repo";
import { GuideBlocks, GuideLinkList, Inline } from "./guide-blocks";

/** Miolo da página de um guia: o mesmo na loja e na prévia do painel. */
export function GuideArticle({ doc: d, blocks, answerLabel, othersTitle, others }: {
  doc: Pick<GuideDoc, "kind" | "crumb" | "title" | "answer">; blocks: ResolvedBlock[]; answerLabel: string; othersTitle: string; others: ResolvedLink[];
}) {
  return (<>
    <nav aria-label="Trilha de navegação" className="mb-4 text-sm text-st-muted">
      <ol className="flex flex-wrap items-center gap-1.5"><li><Link href="/" className="ui-link">Início</Link></li><li aria-hidden>›</li>
        <li><Link href="/guias" className="ui-link">Guias</Link></li><li aria-hidden>›</li><li aria-current="page">{d.crumb}</li></ol>
    </nav>
    <header className="mb-5">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">{d.kind === "defeito" ? "Guia de defeito" : "Guia de peça"}</p>
      <h1 className="mt-2 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{d.title}</h1>
    </header>
    <div className="rounded-2xl border border-l-4 border-st-line border-l-st-ink bg-st-surface px-5 py-4 leading-relaxed">
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">{answerLabel}</p>
      <p><Inline text={d.answer} /></p>
    </div>
    <GuideBlocks blocks={blocks} />
    <GuideLinkList title={othersTitle} items={others} />
  </>);
}

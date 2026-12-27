import Link from "next/link";

/** Cartão de um guia na lista `/guias`: o mesmo na loja e na prévia do painel. */
export function GuideCard({ href, kind, title, summary, readLabel }: { href: string; kind: "defeito" | "peca"; title: string; summary: string; readLabel: string }) {
  return (<Link href={href} className="grid gap-1.5 rounded-[1.25rem] border border-st-line bg-st-surface p-5 hover:border-st-line-strong">
    <span className="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-st-muted">{kind === "defeito" ? "Defeito" : "Peça"}</span>
    <span className="text-lg font-semibold">{title}</span>
    <span className="text-sm text-st-muted">{summary}</span>
    <span className="ui-link justify-self-start text-sm">{readLabel} →</span>
  </Link>);
}

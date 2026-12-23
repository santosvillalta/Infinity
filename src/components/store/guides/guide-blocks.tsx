import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { inlineParts } from "@/modules/guides/guides.model";
import type { ResolvedBlock, ResolvedLink } from "@/modules/guides/guides.public-repo";

/** Desenho dos blocos de um guia: o mesmo na loja e (PR B) na prévia do painel. Todo texto sai como texto. */
export function Inline({ text }: { text: string }) {
  return <>{inlineParts(text).map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : p.code ? <code key={i}>{p.text}</code> : <span key={i}>{p.text}</span>))}</>;
}

/** Link da loja ou, para fora (WhatsApp), em nova aba. */
export function GuideLink({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  return href.startsWith("/")
    ? <Link href={href} className={className}>{children}</Link>
    : <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
}

const H2 = "mt-8 mb-3 text-xl font-semibold tracking-tight";
const BOX = "rounded-[1.25rem] border border-st-line p-5";

export function GuideLinkList({ title, items }: { title: string; items: ResolvedLink[] }) {
  if (!items.length) return null;
  return (<section>
    <h2 className={H2}>{title}</h2>
    <ul className="grid gap-2">{items.map((l, i) => (<li key={i}>
      <GuideLink href={l.href} className="flex min-h-12 items-center justify-between gap-4 rounded-2xl border border-st-line bg-st-surface px-4 py-2.5 hover:border-st-line-strong">
        <span>{l.label}</span><ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
      </GuideLink></li>))}</ul>
  </section>);
}

function List({ items, ordered }: { items: string[]; ordered: boolean }) {
  const Tag = ordered ? "ol" : "ul";
  return <Tag className={`grid gap-2 pl-5 leading-relaxed ${ordered ? "list-decimal" : "list-disc"}`}>{items.map((t, i) => <li key={i}><Inline text={t} /></li>)}</Tag>;
}

/** No celular cada linha vira um cartão (o rótulo da coluna acompanha a célula): sem rolagem lateral. */
function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (<div className="overflow-hidden rounded-2xl border border-st-line bg-st-surface">
    <table className="w-full border-collapse text-left text-[0.925rem] leading-normal max-sm:block">
      <thead className="bg-st-soft text-xs uppercase tracking-[0.08em] text-st-muted max-sm:sr-only"><tr>{head.map((h, i) => <th key={i} scope="col" className="px-4 py-3 align-top">{h}</th>)}</tr></thead>
      <tbody className="max-sm:block">{rows.map((r, i) => (<tr key={i} className="border-t border-st-line first:border-t-0 max-sm:block max-sm:px-4 max-sm:py-3">
        {r.map((c, j) => (j === 0
          ? <th key={j} scope="row" className="px-4 py-3 align-top font-semibold max-sm:block max-sm:p-0"><Inline text={c} /></th>
          : <td key={j} data-label={head[j]} className="px-4 py-3 align-top max-sm:block max-sm:p-0 max-sm:before:text-st-muted max-sm:before:content-[attr(data-label)':_']"><Inline text={c} /></td>))}
      </tr>))}</tbody>
    </table>
  </div>);
}

function Dots({ label, spacing }: { label: string; spacing: "close" | "wide" }) {
  const step = spacing === "close" ? 9.6 : 16;
  const at: number[] = [];
  for (let v = step / 2; v < 96; v += step) at.push(v);
  return (<figure className="grid justify-items-center gap-1.5 text-sm font-semibold">
    <svg viewBox="0 0 96 96" role="img" aria-label={`${label}: pontos ${spacing === "close" ? "mais juntos" : "mais afastados"}`} fill="currentColor" className="h-28 w-28 rounded-xl border border-st-line bg-st-surface p-1.5">
      {at.flatMap((y) => at.map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3" />))}
    </svg>
    <figcaption>{label}</figcaption>
  </figure>);
}

function Block({ b }: { b: ResolvedBlock }) {
  switch (b.type) {
    case "heading": return <h2 className={H2}>{b.text}</h2>;
    case "paragraph": return <p className={b.muted ? "mt-3 text-sm text-st-muted" : "mt-3 leading-relaxed"}><Inline text={b.text} /></p>;
    case "list": return <div className="mt-3"><List items={b.items} ordered={b.ordered} /></div>;
    case "table": return <div className="mt-3"><Table head={b.head} rows={b.rows} /></div>;
    case "dots": return (<div className="mt-5">
      <div className="flex justify-center gap-8">{b.figures.map((f, i) => <Dots key={i} {...f} />)}</div>
      <p className="mt-2 text-center text-xs text-st-muted">{b.caption}</p>
    </div>);
    case "notice": return (<div className={`mt-7 ${BOX} ${b.tone === "warn" ? "bg-st-soft" : "bg-st-surface"}`}>
      <h2 className="mb-2 text-lg font-semibold">{b.title}</h2>
      {b.text && <p className="text-sm text-st-muted"><Inline text={b.text} /></p>}
      {b.items?.length ? <List items={b.items} ordered={false} /> : null}
      {b.button && <GuideLink href={b.button.href} className="st-btn st-btn-secondary mt-4">{b.button.label}</GuideLink>}
    </div>);
    case "cta": return (<aside className={`mt-8 flex flex-col gap-4 bg-st-soft sm:flex-row sm:items-center sm:justify-between sm:p-6 ${BOX}`}>
      <div><p className="font-semibold">{b.title}</p><p className="mt-1 text-sm text-st-muted"><Inline text={b.text} /></p></div>
      {b.button && <GuideLink href={b.button.href} className="st-btn st-btn-primary shrink-0 whitespace-normal text-center">{b.button.label}</GuideLink>}
    </aside>);
    case "links": return <GuideLinkList title={b.title} items={b.items} />;
  }
}

export function GuideBlocks({ blocks }: { blocks: ResolvedBlock[] }) {
  return <>{blocks.map((b, i) => <Block key={i} b={b} />)}</>;
}

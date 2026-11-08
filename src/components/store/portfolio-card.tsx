import Link from "next/link";
import { ArrowRight, Play } from "lucide-react";
import { LedPanelArt } from "./led-panel-art";
import { SafeImg } from "./safe-img";
import type { PortfolioCase, PortfolioMediaView } from "./home-content";
import { kindText } from "@config/portfolio";

/** Cor do selo dos tipos iniciais (texto ≥ 4,5:1 no claro e no escuro); tipo criado pelo dono = selo neutro. */
const KIND_TONE: Record<string, string> = {
  preventive: "bg-[#19c37d]/15 text-[#0f7a4f] dark:text-[#5fe0a5]",
  installation: "bg-[#3b82f6]/15 text-[#1d4ed8] dark:text-[#93c5fd]",
};

/** Um lado do card: a foto (ou a capa do vídeo, com ▶ e a duração). Sem foto, ou se ela não carregar: a ilustração (marcada no card). */
export function PortfolioSide({ id, media, label, diagnostic, eager = false }: { id: string; media: PortfolioMediaView | null | undefined; label: string; diagnostic: boolean;
  /** foto do topo da página (herói): carrega já, com prioridade — as outras esperam a rolagem */ eager?: boolean }) {
  const art = <LedPanelArt id={id} compact diagnostic={diagnostic} label={false} className="st-zoom h-full w-full" />;
  const src = media ? (media.video ? media.poster : media.src) : null;
  return (<div className="relative aspect-[4/3] bg-st-soft dark:bg-[#2c2f36]">
    {src ? <SafeImg src={src} alt={media!.alt} width={media!.width} height={media!.height} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : "auto"} decoding="async" className="st-zoom h-full w-full object-cover" fallback={art} /> : art}
    {media?.video && <span aria-hidden className="absolute inset-0 m-auto grid h-11 w-11 place-items-center rounded-full bg-white/90 text-[#111]"><Play className="ml-0.5 h-5 w-5 fill-current" /></span>}
    {media?.video && media.durationMs && <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[0.7rem] font-semibold text-white">{Math.round(media.durationMs / 1000)} s</span>}
    <span className="absolute bottom-2 left-2 rounded-full bg-st-surface/90 px-2 py-0.5 text-[0.7rem] font-medium">{label}</span>
  </div>);
}

/** Card de trabalho (manutenção, instalação ou outro serviço): antes/depois + tipo de serviço, tipo de painel e os dois textos com os nomes
 *  do tipo (problema/solução ou necessidade/o que foi feito — config/portfolio.ts); leva à página do trabalho.
 *  Sem foto real, mostra ILUSTRAÇÃO (marcada como tal) — nunca uma imagem apresentada como trabalho realizado. */
export function PortfolioCard({ item }: { item: PortfolioCase }) {
  const kt = kindText(item.kind);
  const body = (<>
    <div className="relative grid grid-cols-2 gap-px overflow-hidden rounded-t-[inherit] bg-st-line">
      <PortfolioSide id={`${item.key}-antes`} media={item.before} label="Antes" diagnostic />
      <PortfolioSide id={`${item.key}-depois`} media={item.after} label="Depois" diagnostic={false} />
      {item.demo && <span className="absolute left-2 top-2 rounded-full border border-dashed border-st-line-strong bg-st-surface/90 px-2 py-0.5 text-[0.7rem] font-medium text-st-muted">Ilustração · exemplo</span>}
    </div>
    <div className="flex flex-1 flex-col p-5">
      <p className="flex flex-wrap items-center gap-2">
        {item.kind && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${KIND_TONE[item.kind.code] ?? "bg-st-soft"}`}>{item.kind.name}</span>}
        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{item.panelType}</span>
      </p>
      <dl className="mt-3 grid gap-2 text-[0.93rem]">
        <div><dt className="inline font-medium">{kt.problemShort}: </dt><dd className="inline text-st-muted">{item.problem}</dd></div>
        <div><dt className="inline font-medium">{kt.solutionShort}: </dt><dd className="inline text-st-muted">{item.solution}</dd></div>
      </dl>
      {item.more && <p className="mt-3 text-sm text-st-muted">{item.more}</p>}
      <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold">
        {item.href ? <>Ver o trabalho<ArrowRight className="st-shift h-4 w-4" aria-hidden /></> : <span className="text-st-muted">Detalhes em breve</span>}
      </span>
    </div>
  </>);
  return item.href
    ? <Link href={item.href} className="st-product">{body}</Link>
    : <article className="flex h-full flex-col rounded-2xl border border-st-line bg-st-surface">{body}</article>;
}

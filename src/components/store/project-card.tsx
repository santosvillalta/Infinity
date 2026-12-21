import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LedPanelArt } from "./led-panel-art";
import { SafeImg } from "./safe-img";
import { ScrollVideo } from "./scroll-video";
import type { PortfolioCase, PortfolioMediaView } from "./home-content";
import { kindText } from "@config/portfolio";

const KIND_TONE: Record<string, string> = {
  preventive: "bg-[#19c37d]/15 text-[#0f7a4f] dark:text-[#5fe0a5]",
  installation: "bg-[#3b82f6]/15 text-[#1d4ed8] dark:text-[#93c5fd]",
};

/** Capa vertical do projeto: vídeo (depois, senão antes) > foto do depois > foto do antes. Nunca inventa imagem: sem mídia, a ilustração marcada. */
export const projectCover = (item: Pick<PortfolioCase, "before" | "after">): PortfolioMediaView | null =>
  [item.after, item.before].find((m): m is PortfolioMediaView => !!m?.video) ?? item.after ?? item.before ?? null;

/**
 * Card da página Projetos (desenho aprovado: capa vertical 4:5, tipo, nome, o que o cliente precisava/o que foi feito, "Ver o projeto").
 * Capa em vídeo TOCA SOZINHA ao rolar (`ScrollVideo`); como o botão do vídeo não pode ficar dentro de um link, o nome e o "Ver o projeto" são os links.
 */
export function ProjectCard({ item }: { item: PortfolioCase }) {
  const kt = kindText(item.kind);
  const cover = projectCover(item);
  const art = <LedPanelArt id={`${item.key}-capa`} compact diagnostic={false} label={false} className="st-zoom h-full w-full" />;
  const photo = cover && !cover.video
    ? <SafeImg src={cover.src} alt={cover.alt} width={cover.width} height={cover.height} loading="lazy" decoding="async" className="st-zoom h-full w-full object-cover" fallback={art} />
    : art;
  return (<article className="flex h-full flex-col overflow-hidden rounded-2xl border border-st-line bg-st-surface">
    <div className="relative aspect-[4/5] bg-st-soft dark:bg-[#2c2f36]">
      {cover?.video
        ? <ScrollVideo src={cover.src} poster={cover.poster} alt={cover.alt} width={cover.width} height={cover.height} durationMs={cover.durationMs} fit="cover" className="h-full w-full" />
        : item.href ? <Link href={item.href} aria-hidden="true" tabIndex={-1} className="block h-full w-full">{photo}</Link> : photo}
      {item.demo && <span className="absolute left-2 top-2 rounded-full border border-dashed border-st-line-strong bg-st-surface/90 px-2 py-0.5 text-[0.7rem] font-medium text-st-muted">Ilustração · exemplo</span>}
    </div>
    <div className="flex flex-1 flex-col p-5">
      {item.kind && <p><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${KIND_TONE[item.kind.code] ?? "bg-st-soft"}`}>{item.kind.name}</span></p>}
      <h3 className="mt-2 text-lg font-semibold leading-snug">{item.href ? <Link href={item.href} className="ui-link">{item.panelType}</Link> : item.panelType}</h3>
      <dl className="mt-2 grid gap-1.5 text-[0.93rem]">
        <div className="line-clamp-2"><dt className="inline font-medium">{kt.problemShort}: </dt><dd className="inline text-st-muted">{item.problem}</dd></div>
        <div className="line-clamp-2"><dt className="inline font-medium">{kt.solutionShort}: </dt><dd className="inline text-st-muted">{item.solution}</dd></div>
      </dl>
      {item.more && <p className="mt-2 text-sm text-st-muted">{item.more}</p>}
      <span className="mt-auto pt-3">
        {item.href ? <Link href={item.href} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold">Ver o projeto<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
          : <span className="inline-flex min-h-11 items-center text-sm text-st-muted">Detalhes em breve</span>}
      </span>
    </div>
  </article>);
}

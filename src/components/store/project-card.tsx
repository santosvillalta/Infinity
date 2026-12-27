import Link from "next/link";
import { Play } from "lucide-react";
import { LedPanelArt } from "./led-panel-art";
import { SafeImg } from "./safe-img";
import type { PortfolioCase, PortfolioMediaView } from "./home-content";

/** A única mídia do cartão: o "depois"; sem ele, o "antes". Nunca inventa imagem: sem mídia, a ilustração. */
export const projectCover = (item: Pick<PortfolioCase, "before" | "after">): PortfolioMediaView | null => item.after ?? item.before ?? null;

/**
 * Cartão compacto da página Projetos (desenho aprovado em 27/12/2026, R-226): capa vertical 4:5, tipo e nome; o cartão inteiro é UM link.
 * Vídeo aparece só como CAPA com ▶: nada é baixado nem toca na lista (ele toca na página do projeto, onde também ficam antes/depois e textos).
 * `heading`: nível do título do cartão (h2 na lista de Projetos; h3 quando o cartão está dentro de uma seção que já tem h2, como em Manutenção, R-228).
 */
export function ProjectCard({ item, position, heading = "h2" }: { item: PortfolioCase; /** lugar na lista (0 = primeiro): decide quais capas carregam já */ position: number; heading?: "h2" | "h3" }) {
  const cover = projectCover(item);
  const src = cover ? (cover.video ? cover.poster : cover.src) : null;
  const H = heading;
  const art = <LedPanelArt id={`${item.key}-capa`} compact diagnostic={false} label={false} className="st-zoom h-full w-full" />;
  const body = (<>
    <div className="relative aspect-[4/5] overflow-hidden bg-st-soft dark:bg-[#2c2f36]">
      {src ? <SafeImg src={src} alt={cover!.alt} width={cover!.width} height={cover!.height} loading={position < 4 ? "eager" : "lazy"} fetchPriority={position < 2 ? "high" : "auto"} decoding="async" className="st-zoom h-full w-full object-cover" fallback={art} /> : art}
      {cover?.video && <span aria-hidden className="absolute inset-0 m-auto grid h-10 w-10 place-items-center rounded-full bg-white/90 text-[#111]"><Play className="ml-0.5 h-4 w-4 fill-current" /></span>}
    </div>
    <div className="px-3 pb-3 pt-2.5">
      {item.kind && <span className="block text-xs text-st-muted">{item.kind.name}</span>}
      <H className="mt-0.5 line-clamp-2 break-words text-sm font-semibold leading-snug">{item.panelType}</H>
    </div>
  </>);
  return (<article className="h-full">
    {item.href ? <Link href={item.href} className="st-product overflow-hidden">{body}</Link>
      : <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-st-line bg-st-surface">{body}</div>}
  </article>);
}

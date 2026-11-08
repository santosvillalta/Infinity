import { Play } from "lucide-react";
import { cn } from "./ui/cn";

/** Endereço da foto/vídeo/capa no PAINEL (rota protegida: `portfolio.write`, `no-store`; rascunho também). A chave do arquivo nunca vem à tela. */
/** `rev` (só na capa) = versão da capa: trocar a capa muda o endereço e a tela mostra a nova na hora. */
export const adminMediaUrl = (id: string, poster = false, rev?: string | null) => `/admin/trabalhos/midia/${id}${poster ? `?v=capa${rev ? `&c=${rev}` : ""}` : ""}`;

type Cover = { id: string; video: boolean } | null;

/** Miniatura de um lado (antes ou depois): foto, ou a capa do vídeo com ▶. Sem arquivo: "sem foto". */
export function PortfolioThumb({ item, className }: { item: Cover; className?: string }) {
  return (<span className={cn("relative block aspect-square overflow-hidden bg-[#0c0d10]", className)}>
    {item
      ? <>{/* eslint-disable-next-line @next/next/no-img-element -- arquivo PRIVADO servido pela rota protegida do painel */}
        <img src={adminMediaUrl(item.id, item.video)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        {item.video && <span className="absolute bottom-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-white text-[#111]"><Play className="h-3 w-3 fill-current" aria-hidden /></span>}</>
      : <span className="grid h-full w-full place-items-center text-[11px] text-[#9a9a9a]">sem foto</span>}
  </span>);
}

/** Antes | depois lado a lado (lista do painel). */
export function PortfolioThumbs({ cover }: { cover: { before: Cover; after: Cover } }) {
  return (<span className="grid w-full grid-cols-2 gap-0.5 overflow-hidden rounded-lg md:w-32" aria-hidden>
    <PortfolioThumb item={cover.before} /><PortfolioThumb item={cover.after} />
  </span>);
}

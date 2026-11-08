/**
 * Regras de composição da Home (Etapa 24A.2) — sem JSX, testável.
 * Regra central: DADO REAL SEMPRE VENCE. Demonstração só preenche seção vazia e só quando habilitada (dev).
 * Nada aqui consulta banco: recebe o que `catalog.service` já devolveu.
 */
import type { PortfolioKindView } from "@config/portfolio";
/** tipo de serviço como o card usa: nome (selo) e se é manutenção (textos do card) */
export type PortfolioCardKind = Pick<PortfolioKindView, "code" | "name" | "maintenance">;
export { artForCategory, tileFromCard, type TileArt, type TileItem } from "./tile-model";

/** Foto ou capa de vídeo de um lado do card (antes/depois). Endereço da rota pública, nunca chave de arquivo. */
export type PortfolioMediaView = { src: string; poster: string | null; video: boolean; alt: string; width: number; height: number; durationMs: number | null };
/** Caso de portfólio/manutenção: os Trabalhos PUBLICADOS no painel (sem eles, exemplos só em desenvolvimento). */
export type PortfolioCase = {
  key: string; panelType: string; problem: string; solution: string; href: string | null; demo?: boolean;
  kind?: PortfolioCardKind; before?: PortfolioMediaView | null; after?: PortfolioMediaView | null; more?: string | null;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Trabalho publicado → card. "+3 fotos · 1 vídeo" = o que existe além das duas capas mostradas no card. */
export function portfolioCaseView(c: { id: string; slug: string; panelType: string; problem: string; solution: string; kind: PortfolioCardKind;
  before: PortfolioMediaView | null; after: PortfolioMediaView | null; photos: number; videos: number }): PortfolioCase {
  const shown = [c.before, c.after].filter((m): m is PortfolioMediaView => !!m);
  const photos = c.photos - shown.filter((m) => !m.video).length; const videos = c.videos - shown.filter((m) => m.video).length;
  const more = [photos > 0 && `+${plural(photos, "foto", "fotos")}`, videos > 0 && `${photos > 0 ? "" : "+"}${plural(videos, "vídeo", "vídeos")}`].filter(Boolean).join(" · ");
  return { key: c.id, panelType: c.panelType, problem: c.problem, solution: c.solution, href: `/manutencao/trabalhos/${c.slug}`, kind: c.kind,
    before: c.before, after: c.after, more: more || null };
}

export type Section<T> = { items: T[]; demo: boolean } | null;

/** Real se houver; senão exemplo (só com demonstração habilitada); senão a seção não aparece. */
export function pickSection<T>(real: T[], demo: T[], demoEnabled: boolean): Section<T> {
  if (real.length > 0) return { items: real, demo: false };
  if (demoEnabled && demo.length > 0) return { items: demo, demo: true };
  return null;
}

export type HomeCategory = { name: string; slug: string; hasProducts: boolean };
export type HomeCategoryView = { items: (HomeCategory & { href: string })[]; preview: boolean } | null;

/** Categorias com produto publicado → só elas. Nenhuma com produto → em desenvolvimento mostra as categorias
 *  reais como prévia (a rota `/c/<slug>` existe e mostra "nenhum produto"); em produção, nada.
 *  Usada pela Home e pela navegação de categorias do catálogo. */
export function homeCategoryView(cats: HomeCategory[], demoEnabled: boolean): HomeCategoryView {
  const withHref = (c: HomeCategory) => ({ ...c, href: `/c/${c.slug}` });
  const published = cats.filter((c) => c.hasProducts);
  if (published.length > 0) return { items: published.map(withHref), preview: false };
  if (demoEnabled && cats.length > 0) return { items: cats.map(withHref), preview: true };
  return null;
}

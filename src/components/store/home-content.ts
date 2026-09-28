/**
 * Regras de composição da Home (Etapa 24A.2) — sem JSX, testável.
 * Regra central: DADO REAL SEMPRE VENCE. Demonstração só preenche seção vazia e só quando habilitada (dev).
 * Nada aqui consulta banco: recebe o que `catalog.service` já devolveu.
 */
export { artForCategory, tileFromCard, type TileArt, type TileItem } from "./tile-model";

/** Caso de portfólio/manutenção. Ainda sem fonte real no sistema: só exemplos em desenvolvimento. */
export type PortfolioCase = { key: string; panelType: string; problem: string; solution: string; href: string | null; demo?: boolean };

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

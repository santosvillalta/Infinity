/**
 * Qual item do menu do topo está ativo (revisão r262 B-1). O cabeçalho só vê o endereço; a página de UM trabalho
 * (`/manutencao/trabalhos/<slug>`) sabe o tipo e manda a dica (`nav-section.ts`): reparo → "Manutenção"; o resto → "Projetos".
 * Sem a dica (HTML do servidor, antes do JavaScript) essa página não destaca nenhum item — melhor neutro que errado.
 */
export type NavSection = "manutencao" | "projetos";

export const NAV_ITEMS = [
  { href: "/c", label: "Produtos" },
  { href: "/manutencao", label: "Manutenção" },
  { href: "/trabalhos", label: "Projetos" },
  { href: "/orcamento", label: "Orçamento" },
] as const;

export function navItemActive(href: string, path: string, hint: NavSection | null): boolean {
  const p = path.split(/[?#]/)[0] ?? "";
  const work = p.startsWith("/manutencao/trabalhos");
  switch (href) {
    case "/c": return p === "/c" || p.startsWith("/c/") || p.startsWith("/p/") || p.startsWith("/buscar");
    case "/manutencao": return work ? hint === "manutencao" : p.startsWith("/manutencao");
    case "/trabalhos": return p.startsWith("/trabalhos") || p.startsWith("/projetos") || (work && hint === "projetos");
    case "/orcamento": return p.startsWith("/orcamento");
    default: return false;
  }
}

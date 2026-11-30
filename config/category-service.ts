/**
 * Categorias ligadas à manutenção (docs/03-funcionalidades/SEO.md §15). O painel ainda não edita o texto de categoria, então o padrão
 * mora aqui: `description` vira a descrição no Google quando o banco não tem `description`/`seoDescription` (o banco sempre vence), e
 * `note` aparece ABAIXO dos produtos, com o link para o serviço. Sem preço, sem estoque e sem modelo específico: o texto não pode
 * envelhecer quando o catálogo muda.
 */
export type CategoryServiceText = { description: string; note: string };

const CATEGORY_SERVICE: Record<string, CategoryServiceText> = {
  "insumos-manutencao": {
    description: "Insumos para conserto de painel de LED, como folha de manutenção (PCB) e CI driver. Precisa do serviço? Também fazemos a manutenção.",
    note: "Insumos para quem conserta painel de LED. Prefere não consertar você mesmo? A Infinity também faz o serviço, com base em São Paulo.",
  },
  "kits-manutencao": {
    description: "Kits para manutenção de painel de LED, com peças para reparo de módulos. Precisa do serviço? Também fazemos a manutenção do seu painel.",
    note: "Kits para quem faz o próprio reparo no painel de LED. Prefere não consertar você mesmo? A Infinity também faz o serviço, com base em São Paulo.",
  },
};

export const categoryServiceText = (slug: string): CategoryServiceText | null => (Object.hasOwn(CATEGORY_SERVICE, slug) ? CATEGORY_SERVICE[slug] : null);

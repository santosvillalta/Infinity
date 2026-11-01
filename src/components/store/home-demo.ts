/**
 * CONTEÚDO DE DEMONSTRAÇÃO DA LOJA — Etapas 24A.1–24A.3B (temporário, fixture visual).
 *
 * Existe só para avaliar a composição enquanto não há produto publicado nem portfólio cadastrado.
 * - Só no frontend: nada é gravado no banco; nada passa por catalog/pricing/estoque. NÃO é fonte de verdade.
 * - Só em desenvolvimento (`next dev`): Home/catálogo mostram exemplos só com a seção real vazia; a página
 *   `/p/exemplo/<chave>` responde 404 em qualquer outro ambiente.
 * - Sem preço, estoque, cliente ou avaliação: "Exemplo", "Preço a definir", compra e frete desativados.
 * - Para remover: apague este arquivo, `app/(storefront)/p/exemplo/` e os usos de `DEMO_*`.
 */
import type { PortfolioCase, TileItem } from "./home-content";
import type { ProductPageView, PublicOffer } from "@/modules/catalog/catalog.service";
import { offerAvailability, offerPurchasable } from "@/modules/catalog/offer-availability";

export const DEMO_ENABLED = process.env.NODE_ENV === "development";

const SUMMARY = "Descrição curta de exemplo — o texto real virá do cadastro do produto.";

/** `compat` → "Compatibilidade e aplicação"; `specs` → "Especificações técnicas" (mesma divisão do DTO real). */
/** `stockBaseUnits`: estoque ILUSTRATIVO em unidade base, só para derivar o estado de cada pack com a MESMA regra do
 *  servidor (`offerAvailability`) — nunca exibido. Sem ele, todos os packs aparecem disponíveis. */
type DemoDetail = { offers: [string, number][]; compat: [string, string][]; specs: [string, string][]; brand?: string; stockBaseUnits?: number };
type DemoEntry = { key: string; name: string; category: { name: string; slug: string }; application: string; art: TileItem["art"]; detail: DemoDetail };

/** Tipos de peça coerentes com o catálogo real (seed); nomes genéricos, sem preço. Specs só o que o nome já diz. */
const ENTRIES: DemoEntry[] = [
  { key: "pcb-p39", name: "PCB / módulo LED P3.9 outdoor", category: { name: "Módulos / PCB", slug: "modulos-pcb" }, application: "Painéis P3.9 · outdoor", art: "module",
    detail: { offers: [["Unidade", 1]], compat: [["Pitch", "3,9 mm"], ["Ambiente", "Outdoor"]], specs: [] } },
  { key: "pixel-p39", name: "Pixel P3.9 Indoor", category: { name: "Pixels / Lâmpadas LED", slug: "pixels-lampadas" }, application: "Reposição em módulos P3.9 · indoor", art: "pixel",
    detail: { offers: [["100 unidades", 100], ["200 unidades", 200], ["500 unidades", 500], ["1.000 unidades", 1000], ["10.000 unidades", 10000]],
      compat: [["Pitch", "3,9 mm"], ["Ambiente", "Indoor"]], specs: [], stockBaseUnits: 700 } },   // cobre o pack de 500, não o de 1.000
  { key: "rcv-mrv208", name: "Placa receptora Novastar MRV208", category: { name: "Placas receptoras", slug: "placas-receptoras" }, application: "Sistemas Novastar", art: "card",
    detail: { offers: [["Unidade", 1]], compat: [], specs: [], brand: "Novastar" } },
  { key: "fonte-5v", name: "Fonte 5V para painel de LED", category: { name: "Fontes", slug: "fontes" }, application: "Alimentação de módulos", art: "psu",
    detail: { offers: [["Unidade", 1]], compat: [], specs: [["Tensão", "5 V"]] } },
  { key: "rcv-dh7508", name: "Placa receptora DH7508", category: { name: "Placas receptoras", slug: "placas-receptoras" }, application: "Sistemas DH", art: "card",
    detail: { offers: [["Unidade", 1]], compat: [], specs: [] } },
  { key: "pcb-p29", name: "PCB / módulo LED P2.9", category: { name: "Módulos / PCB", slug: "modulos-pcb" }, application: "Painéis P2.9", art: "module",
    detail: { offers: [["Unidade", 1]], compat: [["Pitch", "2,9 mm"]], specs: [] } },
  { key: "cabo-flat", name: "Cabo flat para módulo LED", category: { name: "Cabos", slug: "cabos" }, application: "Ligação entre módulos", art: "cable",
    detail: { offers: [["Unidade", 1], ["10 unidades", 10]], compat: [], specs: [] } },
  { key: "kit-p39", name: "Kit de manutenção P3.9", category: { name: "Kits de manutenção", slug: "kits-manutencao" }, application: "Manutenção de painéis P3.9", art: "kit",
    detail: { offers: [["Kit", 1]], compat: [["Pitch", "3,9 mm"]], specs: [] } },
];

export const DEMO_PRODUCTS: TileItem[] = ENTRIES.map((e) => ({
  key: `demo-${e.key}`, href: `/p/exemplo/${e.key}`, name: e.name, categoryName: e.category.name, application: e.application,
  priceCents: null, regularCents: null, onSale: false, availabilityLabel: "Disponibilidade a definir", purchasable: false,
  imageUrl: null, imageAlt: null, art: e.art, summary: SUMMARY, demo: true,
}));

/** Mesma entrada, vista como página de produto (DTO público). Ofertas sem preço; ids não são UUID (nada chega ao servidor). */
export function demoProductPage(key: string): { view: ProductPageView; related: TileItem[] } | null {
  const e = ENTRIES.find((x) => x.key === key);
  if (!DEMO_ENABLED || !e) return null;
  const offers: PublicOffer[] = e.detail.offers.map(([label, packQty], i) => {
    // mesma regra do servidor; "hasPrice" verdadeiro só para ilustrar o estado de estoque (a compra segue desativada no exemplo)
    const availability = offerAvailability({ availableBaseUnits: e.detail.stockBaseUnits ?? Number.MAX_SAFE_INTEGER, saleMode: "both", allowBackorder: false,
      offer: { packQty, minQty: 1, isActive: true }, hasPrice: true });
    return { id: `exemplo-${e.key}-${i}`, label, packQty, minQty: 1, qtyStep: 1, isDefault: i === 0, price: null, availability, purchasable: offerPurchasable(availability), maxQuantity: null, plentyInStock: false };
  });
  const baseUnit = e.art === "kit" ? { one: "kit", many: "kits" } : { one: "unidade", many: "unidades" };
  const pairs = (xs: [string, string][]) => xs.map(([name, value]) => ({ name, value }));
  return {
    view: {
      slug: `exemplo/${e.key}`, name: e.name, sku: `EXEMPLO-${e.key.toUpperCase()}`, category: e.category, brandName: e.detail.brand ?? null,
      images: [], shortDescription: SUMMARY, description: ["Texto de exemplo. Aqui entra a descrição pública do cadastro: o que é a peça, para que serve e cuidados na instalação. Sem descrição cadastrada, esta seção não aparece."],
      technical: [], compat: pairs(e.detail.compat), offers, baseUnit,
      // mesmas linhas derivadas do DTO real (embalagens e unidade de estoque)
      specs: [...pairs(e.detail.specs), { name: "Embalagens", value: offers.map((o) => o.label).join(" · ") }, { name: "Unidade de estoque", value: baseUnit.one }],
      availability: "quote_only", availabilityLabel: "Disponibilidade a definir", purchasable: false, quoteOnly: true,
      leadTimeDays: null, warrantyText: null, returnPolicyText: null, demo: true,
    },
    related: DEMO_PRODUCTS.filter((t) => t.categoryName === e.category.name && t.key !== `demo-${e.key}`).slice(0, 4),
  };
}

/** Estrutura de caso de manutenção — SEM cliente, local, data ou resultado real. */
export const DEMO_CASES: PortfolioCase[] = [
  { key: "demo-caso-1", panelType: "Exemplo · painel outdoor", problem: "faixa de módulos apagada.", solution: "diagnóstico da ligação e troca da peça com defeito.", href: null, demo: true },
  { key: "demo-caso-2", panelType: "Exemplo · painel indoor", problem: "cores incorretas em parte da tela.", solution: "substituição de módulo e revisão da configuração.", href: null, demo: true },
  { key: "demo-caso-3", panelType: "Exemplo · painel de fachada", problem: "imagem piscando.", solution: "revisão da alimentação e das conexões.", href: null, demo: true },
];

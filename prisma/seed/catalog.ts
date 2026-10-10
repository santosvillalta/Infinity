/**
 * Catálogo canônico inicial — proposta do docs/01-negocio-e-dados/01-ANALISE-DADOS.md §3, validada em docs/01-negocio-e-dados/00-RECONCILIACAO.md (R1).
 * TUDO entra como `draft`. Nada aqui é inventado: campos desconhecidos ficam NULL ou com placeholder [CONFIRMAR_*].
 * Preços/estoques dos anúncios são DADOS EXTERNOS (marketplace_listings) e nunca viram preço/estoque interno.
 */

export const PLACEHOLDER = {
  description: "[CONFIGURAR_DESCRICAO]",
  brandDH: "[CONFIRMAR_MARCA_DH]",
  titleIncomplete: "[TITULO_INCOMPLETO]",
} as const;

export type SeedProduct = {
  sku: string;
  name: string;
  slug: string;
  kind: "simple" | "bundle";
  category: string;            // slug de categoria
  brand?: string;              // slug de marca
  needsReview?: boolean;
  offers: { label: string; packQty: number; isDefault?: boolean; needsReview?: boolean }[];
  aliases: { alias: string; source: "spreadsheet" | "gtin" | "title" | "legacy_sku"; offerPackQty?: number; status?: "resolved" | "ambiguous" | "pending_confirmation"; note?: string }[];
  /** custo por unidade base em centavos, com origem — só os 4 produtos cobertos por custos-mestre.xlsx */
  cost?: { unitCostCents: number; note: string };
};

export const products: SeedProduct[] = [
  {
    sku: "PIX-P39-OUT", name: "Pixel/lâmpada LED P3.9 outdoor", slug: "pixel-led-p3-9-outdoor", kind: "simple",
    category: "pixels-lampadas",
    offers: [
      { label: "100 unidades", packQty: 100, isDefault: true },
      { label: "500 unidades", packQty: 500, needsReview: true },   // B4: título "500 Un Pixel/Lâmpada P3…" cortado
      { label: "1.000 unidades", packQty: 1000 },
    ],
    aliases: [
      { alias: "8806096037775", source: "gtin", offerPackQty: 100, status: "pending_confirmation", note: "B15: confirmar que o kit de 100 e o kit de 1.000 são o mesmo produto" },
      { alias: "Kit 1.000 Un-pixel P3.9 Outdoor #1921-manutencao 5v", source: "title", offerPackQty: 1000, status: "pending_confirmation", note: "B15" },
      { alias: "PIX-P39-100", source: "legacy_sku", offerPackQty: 100, note: "SKU proposto na v1 dos docs" },
      { alias: "PIX-P39-1000", source: "legacy_sku", offerPackQty: 1000, note: "SKU proposto na v1 dos docs" },
    ],
    cost: { unitCostCents: 10, note: "custos-mestre.xlsx: 8806096037775 = R$ 10,00 / 100 un; Kit 1.000 = R$ 100,00 / 1.000 un → R$ 0,10/un" },
  },
  {
    sku: "PIX-P39-IN", name: "Pixel LED P3.9 indoor", slug: "pixel-led-p3-9-indoor", kind: "simple",
    category: "pixels-lampadas", needsReview: true,   // B3: confirmar se é produto distinto do outdoor
    offers: [{ label: "1.000 unidades", packQty: 1000, isDefault: true }],
    aliases: [],
  },
  {
    sku: "PIX-P29", name: "Pixel/lâmpada LED P2.9", slug: "pixel-led-p2-9", kind: "simple",
    category: "pixels-lampadas",
    offers: [{ label: "100 unidades", packQty: 100, isDefault: true }],
    aliases: [],
  },
  {
    sku: "PIX-P5", name: `${PLACEHOLDER.titleIncomplete} Pixel/lâmpada LED P5`, slug: "pixel-led-p5", kind: "simple",
    category: "pixels-lampadas", needsReview: true,   // B1: título cortado
    offers: [{ label: "500 unidades", packQty: 500, isDefault: true, needsReview: true }],
    aliases: [],
  },
  {
    sku: "PCB-P39", name: "PCB/módulo LED P3.9 indoor/outdoor", slug: "pcb-modulo-led-p3-9", kind: "simple",
    category: "modulos-pcb",
    offers: [{ label: "Unidade", packQty: 1, isDefault: true }],
    aliases: [{ alias: "P3.9", source: "spreadsheet", offerPackQty: 1 }],
    cost: { unitCostCents: 18000, note: "custos-mestre.xlsx: P3.9 = R$ 180,00" },
  },
  {
    sku: "PCB-P29", name: "PCB/módulo LED P2.9 indoor/outdoor", slug: "pcb-modulo-led-p2-9", kind: "simple",
    category: "modulos-pcb",
    offers: [{ label: "Unidade", packQty: 1, isDefault: true }],
    aliases: [],
  },
  {
    sku: "RCV-DH7508", name: "Receiving card DH7508", slug: "receiving-card-dh7508", kind: "simple",
    category: "placas-receptoras", brand: "marca-dh-pendente",
    offers: [{ label: "Unidade", packQty: 1, isDefault: true }],
    aliases: [
      { alias: "DH", source: "spreadsheet", offerPackQty: 1 },
      { alias: "RCV-DH", source: "legacy_sku", offerPackQty: 1, note: "SKU proposto na v1 dos docs" },
    ],
    cost: { unitCostCents: 10000, note: "custos-mestre.xlsx: DH = R$ 100,00" },
  },
  {
    sku: "RCV-DH7512", name: "Receiving card DH7512", slug: "receiving-card-dh7512", kind: "simple",
    category: "placas-receptoras", brand: "marca-dh-pendente",
    offers: [{ label: "Unidade", packQty: 1, isDefault: true }],
    aliases: [],
  },
  {
    sku: "RCV-MRV412", name: "Receiving card Novastar MRV412", slug: "receiving-card-novastar-mrv412", kind: "simple",
    category: "placas-receptoras", brand: "novastar",
    offers: [{ label: "Unidade", packQty: 1, isDefault: true }],
    aliases: [],
  },
  {
    sku: "RCV-MRV208N", name: "Receiving card Novastar MRV208-N", slug: "receiving-card-novastar-mrv208-n", kind: "simple",
    category: "placas-receptoras", brand: "novastar",
    offers: [{ label: "Unidade", packQty: 1, isDefault: true }],
    aliases: [
      { alias: "Receiving/receiver Card Novastar Mrv208-n Para Painel De Led 5v", source: "title", offerPackQty: 1 },
      { alias: "RCV-NOVA-MRV208N", source: "legacy_sku", offerPackQty: 1, note: "SKU proposto na v1 dos docs" },
    ],
    cost: { unitCostCents: 10000, note: "custos-mestre.xlsx: título MRV208-N = R$ 100,00" },
  },
  {
    sku: "CI-PENDENTE", name: "Circuito integrado (part number pendente)", slug: "circuito-integrado-pendente", kind: "simple",
    category: "componentes-eletronicos", needsReview: true,   // B8
    offers: [{ label: "Unidade", packQty: 1, isDefault: true }],
    aliases: [],
  },
  // ---- bundles: composição DESCONHECIDA → sem bundle_items (B5, B6, B7)
  {
    sku: "KIT-MANUT-P39", name: "Kit manutenção P3.9", slug: "kit-manutencao-p3-9", kind: "bundle",
    category: "kits-manutencao", needsReview: true,
    offers: [{ label: "Kit", packQty: 1, isDefault: true }],
    aliases: [],
  },
  {
    sku: "KIT-PCB-P39-PENDENTE", name: `${PLACEHOLDER.titleIncomplete} Kit PCB P3.9 para manutenção + …`, slug: "kit-pcb-p3-9-manutencao", kind: "bundle",
    category: "kits-manutencao", needsReview: true,
    offers: [{ label: "Kit", packQty: 1, isDefault: true }],
    aliases: [],
  },
  {
    sku: "KIT-RCV-10", name: "Kit 10 receiving cards (modelo pendente)", slug: "kit-10-receiving-cards", kind: "bundle",
    category: "placas-receptoras", needsReview: true,
    offers: [{ label: "Kit com 10", packQty: 1, isDefault: true }],
    aliases: [],
  },
];

/** Os 18 anúncios do Mercado Livre exatamente como transcritos dos prints (17/09/2026). Valores em centavos. */
export type SeedListing = {
  title: string; priceCents: number; promoCents: number | null; externalStock: number | null;
  sku: string | null; offerPackQty?: number; externalSku?: string;
  skuMismatch?: boolean; titleIncomplete?: boolean; needsReview?: boolean; note?: string;
};
export const listings: SeedListing[] = [
  { title: "100 Un Pixel/Lâmpada P3.9", priceCents: 4975, promoCents: 4826, externalStock: 65, sku: "PIX-P39-OUT", offerPackQty: 100 },
  { title: "CI/IC Circuito Integrado", priceCents: 3000, promoCents: null, externalStock: 21, sku: "CI-PENDENTE", needsReview: true },
  { title: "Receiving Card Novastar DH7508", priceCents: 19750, promoCents: 19158, externalStock: 76, sku: "RCV-DH7508" },
  { title: "P3.9 Indoor/Outdoor PCB", priceCents: 35000, promoCents: 33250, externalStock: 78, sku: "PCB-P39" },
  { title: "Kit 100 Un Pixel P3.9 Outdoor", priceCents: 5537, promoCents: 5102, externalStock: null, sku: "PIX-P39-OUT", offerPackQty: 100 },
  { title: "P2.9 Indoor/Outdoor PCB", priceCents: 35000, promoCents: 33250, externalStock: 87, sku: "PCB-P29", externalSku: "P3.9", skuMismatch: true, needsReview: true, note: "Anúncio P2.9 exibe SKU P3.9 no ML — não corrigir automaticamente (B11)" },
  { title: "100 Un Pixel/Lâmpada P2.9", priceCents: 4990, promoCents: 4840, externalStock: 91, sku: "PIX-P29", offerPackQty: 100 },
  { title: "PCB P3.9 Indoor/Outdoor", priceCents: 35000, promoCents: null, externalStock: 93, sku: "PCB-P39" },
  { title: "Kit 1.000 Un Pixel P3.9 Outdoor", priceCents: 34935, promoCents: 33887, externalStock: 9995, sku: "PIX-P39-OUT", offerPackQty: 1000 },
  { title: "Pixel P3.9 Indoor 1.000 unidades", priceCents: 34935, promoCents: null, externalStock: 9997, sku: "PIX-P39-IN", offerPackQty: 1000, needsReview: true, note: "B3: indoor × outdoor a confirmar" },
  { title: "Receiving Card Novastar MRV412", priceCents: 27000, promoCents: null, externalStock: null, sku: "RCV-MRV412" },
  { title: "Receiving Card Nova Star DH7512", priceCents: 26370, promoCents: null, externalStock: 99, sku: "RCV-DH7512" },
  { title: "Kit Manutenção P3.9", priceCents: 62783, promoCents: null, externalStock: null, sku: "KIT-MANUT-P39", needsReview: true },
  { title: "Receiving/Receiver Card Novastar", priceCents: 21593, promoCents: null, externalStock: 9999, sku: "RCV-MRV208N" },
  { title: "500 Un Pixel/Lâmpada P5…", priceCents: 18573, promoCents: null, externalStock: 10000, sku: "PIX-P5", offerPackQty: 500, titleIncomplete: true, needsReview: true },
  { title: "Kit PCB P3.9 para Manutenção + …", priceCents: 62968, promoCents: null, externalStock: 78, sku: "KIT-PCB-P39-PENDENTE", titleIncomplete: true, needsReview: true },
  { title: "500 Un Pixel/Lâmpada P3…", priceCents: 18573, promoCents: 16716, externalStock: 10000, sku: "PIX-P39-OUT", offerPackQty: 500, titleIncomplete: true, needsReview: true, note: "B4: provável P3.9, não confirmado" },
  { title: "Kit 10 Un Receiving Card Nova Star", priceCents: 167900, promoCents: null, externalStock: 100, sku: "KIT-RCV-10", needsReview: true },
];

export const categories: { slug: string; name: string; sort: number }[] = [
  { slug: "paineis-led", name: "Painéis LED", sort: 10 },
  { slug: "modulos-pcb", name: "Módulos / PCB", sort: 20 },
  { slug: "pixels-lampadas", name: "Pixels / Lâmpadas LED", sort: 30 },
  { slug: "placas-receptoras", name: "Placas receptoras", sort: 40 },
  { slug: "controladoras", name: "Controladoras", sort: 50 },
  { slug: "processadoras", name: "Processadoras", sort: 60 },
  { slug: "fontes", name: "Fontes", sort: 70 },
  { slug: "cabos", name: "Cabos", sort: 80 },
  { slug: "conectores", name: "Conectores", sort: 90 },
  { slug: "componentes-eletronicos", name: "Componentes eletrônicos", sort: 100 },
  { slug: "kits-manutencao", name: "Kits de manutenção", sort: 110 },
  { slug: "insumos-manutencao", name: "Insumos de manutenção", sort: 120 },
  { slug: "acessorios", name: "Acessórios", sort: 130 },
  { slug: "instalacao", name: "Instalação", sort: 140 },
  { slug: "outros", name: "Outros", sort: 150 },
];

export const brands: { slug: string; name: string; needsReview?: boolean }[] = [
  { slug: "novastar", name: "Novastar" },
  { slug: "marca-dh-pendente", name: PLACEHOLDER.brandDH, needsReview: true },
];

export const attributes: { slug: string; name: string; type: "text" | "number" | "boolean" | "select"; unit?: string }[] = [
  { slug: "pitch", name: "Pitch", type: "number", unit: "mm" },
  { slug: "ambiente", name: "Ambiente", type: "select" },          // indoor / outdoor
  { slug: "tensao", name: "Tensão", type: "number", unit: "V" },
  { slug: "compatibilidade", name: "Compatibilidade", type: "text" },
];

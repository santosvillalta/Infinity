/**
 * Modelo PÚBLICO do card de produto (Home e catálogo) — sem JSX, testável.
 * Recebe o `PublicCard` já filtrado pelo repositório público; nunca entidade interna.
 */
import type { PublicCard } from "@/modules/catalog/catalog.service";
import { publicAvailabilityLabels } from "@config/labels";

/** Ilustração usada quando o produto não tem foto (e nos exemplos). */
export type TileArt = "pixel" | "module" | "card" | "kit" | "chip" | "psu" | "cable";

/** Modelo do card de produto expansivo. Genérico: não sabe de onde veio (catálogo real ou exemplo). */
export type TileItem = {
  key: string; href: string; name: string; categoryName: string | null;
  /** aplicação/compatibilidade curta, sempre visível (ex.: "P3.9 · outdoor"). */
  application: string | null;
  priceCents: number | null; regularCents: number | null; onSale: boolean;
  /** disponibilidade em faixa (nunca número). */
  availabilityLabel: string | null; purchasable: boolean;
  imageUrl: string | null; imageAlt: string | null; art: TileArt;
  /** descrição curta revelada no hover/foco do desktop — nunca essencial. */
  summary: string | null;
  demo?: boolean;
};

export function artForCategory(categoryName: string | null): TileArt {
  const n = (categoryName ?? "").toLowerCase();
  if (/pixel|lâmpada|lampada/.test(n)) return "pixel";
  if (/receptora|receiver|receiving|controladora|processadora/.test(n)) return "card";   // "Receiver Card" é o nome da categoria na loja (dono, 10/11)
  if (/kit/.test(n)) return "kit";
  if (/fonte/.test(n)) return "psu";
  if (/cabo|conector/.test(n)) return "cable";
  if (/componente|\bci\b/.test(n)) return "chip";
  return "module";
}

/** Card público real → tile. Usa só campos do `PublicCard` (já filtrado pelo repositório público). */
export function tileFromCard(p: PublicCard): TileItem {
  return {
    // o card público ainda não tem aplicação/descrição curta: ficam vazias (nada inventado) até o cadastro ter esses campos
    key: p.id, href: `/p/${p.slug}`, name: p.name, categoryName: p.categoryName, application: p.brandName ? `Marca ${p.brandName}` : null,
    priceCents: p.fromPriceCents, regularCents: p.fromRegularCents, onSale: p.onSale,
    availabilityLabel: publicAvailabilityLabels[p.availability] ?? null, purchasable: p.purchasable,
    imageUrl: p.imageUrl, imageAlt: p.imageAlt, art: artForCategory(p.categoryName), summary: null,
  };
}

/**
 * Quantos cartões aparecem em cada tamanho de tela (Arq 42): `mobileLimit` vale abaixo de `lg` (celular/tablet), `desktopLimit` a
 * partir de `lg`. Os excedentes continuam no HTML (mesmo HTML para todo aparelho), só escondidos por estilo. Sem limite = todos.
 */
export function tileVisibilityClass(index: number, mobileLimit?: number, desktopLimit?: number): string | undefined {
  const hideSmall = mobileLimit != null && index >= mobileLimit;
  const hideLarge = desktopLimit != null && index >= desktopLimit;
  if (hideSmall && hideLarge) return "hidden";
  if (hideSmall) return "hidden lg:block";
  if (hideLarge) return "lg:hidden";
  return undefined;
}

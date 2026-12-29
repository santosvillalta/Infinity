import { hasOwnPackage, offerPackage, type OfferPackageInput } from "@/modules/shipping/offer-package";
import { formatGrams } from "@/modules/products/weight-input";

/**
 * Texto "o que o frete usa" de UMA opção (R-235 — PESO_UM_LUGAR.md). Só LÊ `offerPackage` (a regra do frete NÃO é repetida nem alterada aqui):
 * pacote pronto → peso do pacote; senão peso de 1 peça × unidades; sem nenhum dos dois → sem frete (R-209).
 */
export const PESO_ALTO_G = 30_000;   // acima do limite usual das transportadoras: pede conferência

export type OfferFreightText = { grams: number | null; source: "package" | "unit" | null; weight: string; from: string; high: boolean };

export function offerFreightText(o: Omit<OfferPackageInput, "product">, product: OfferPackageInput["product"]): OfferFreightText {
  const v = offerPackage({ ...o, product });
  if (!v) return { grams: null, source: null, weight: "sem peso e medidas", from: "o frete desta opção não é calculado", high: false };
  const cm = (mm: number) => (mm / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const from = v.source === "package"
    ? `pacote pronto, ${cm(v.heightMm)} × ${cm(v.widthMm)} × ${cm(v.lengthMm)} cm`
    : `1 peça (${formatGrams(product.weightGrams ?? 0)}) × ${o.packQty.toLocaleString("pt-BR")}`;
  return { grams: v.weightGrams, source: v.source, weight: formatGrams(v.weightGrams), from, high: v.weightGrams > PESO_ALTO_G };
}

export { hasOwnPackage };

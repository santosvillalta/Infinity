/**
 * Volume de UMA opção de venda para o frete (R-216 — docs/03-funcionalidades/PESO_DO_PACOTE.md). FONTE ÚNICA, usada pelo carrinho e checkout
 * (`packagesForCart`), pela página do produto (`quoteOfferShipping`), pelo "Testar frete" do painel, pela retirada expressa e pelo
 * `g:shipping_weight` do feed do Google:
 *  - pacote preenchido (os quatro campos — o banco não aceita só parte): peso e medidas do PACOTE inteiro, como vai na caixa;
 *  - senão, a regra de sempre: peso da UNIDADE × tamanho do pacote, medidas da unidade;
 *  - sem nenhum dos dois: `null` — quem chama segue o caminho "sem peso e medidas" (R-209: nunca some calado).
 */
export type OfferPackageInput = {
  packQty: number;
  packageWeightGrams: number | null; packageHeightMm: number | null; packageWidthMm: number | null; packageLengthMm: number | null;
  product: { weightGrams: number | null; heightMm: number | null; widthMm: number | null; lengthMm: number | null };
};
export type OfferPackage = { weightGrams: number; heightMm: number; widthMm: number; lengthMm: number; source: "package" | "unit" };

/** Campos que o `select` do Prisma precisa trazer para `offerPackage` (oferta + produto). */
export const OFFER_PACKAGE_FIELDS = { packQty: true, packageWeightGrams: true, packageHeightMm: true, packageWidthMm: true, packageLengthMm: true } as const;
export const PRODUCT_DIMENSION_FIELDS = { weightGrams: true, heightMm: true, widthMm: true, lengthMm: true } as const;

const positive = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

export function hasOwnPackage(o: Pick<OfferPackageInput, "packageWeightGrams" | "packageHeightMm" | "packageWidthMm" | "packageLengthMm">): boolean {
  return positive(o.packageWeightGrams) && positive(o.packageHeightMm) && positive(o.packageWidthMm) && positive(o.packageLengthMm);
}

export function productHasUnitDimensions(p: OfferPackageInput["product"]): boolean {
  return positive(p.weightGrams) && positive(p.heightMm) && positive(p.widthMm) && positive(p.lengthMm);
}

export function offerPackage(o: OfferPackageInput): OfferPackage | null {
  if (hasOwnPackage(o)) return { weightGrams: o.packageWeightGrams!, heightMm: o.packageHeightMm!, widthMm: o.packageWidthMm!, lengthMm: o.packageLengthMm!, source: "package" };
  const p = o.product;
  if (!productHasUnitDimensions(p)) return null;
  return { weightGrams: p.weightGrams! * o.packQty, heightMm: p.heightMm!, widthMm: p.widthMm!, lengthMm: p.lengthMm!, source: "unit" };
}

/**
 * Só o PESO da opção (o `g:shipping_weight` do feed do Google, que nunca exigiu as medidas): o do pacote, senão unidade × pacote, senão nenhum.
 * Mesma precedência de `offerPackage` (o banco garante que pacote com peso tem as quatro medidas).
 */
export function offerShippingWeightGrams(o: { packQty: number; packageWeightGrams: number | null }, unitWeightGrams: number | null): number | null {
  if (positive(o.packageWeightGrams)) return o.packageWeightGrams;
  return positive(unitWeightGrams) ? unitWeightGrams * o.packQty : null;
}

/**
 * "O produto tem peso e medidas para o frete?" (checklist de publicação, prontidão e a lista da tela Frete): sim com as medidas da unidade,
 * ou quando TODA opção à venda tem o próprio pacote. Produto sem opção à venda depende das medidas da unidade.
 */
export function productHasShippingData(p: OfferPackageInput["product"], activeOffers: readonly Pick<OfferPackageInput, "packageWeightGrams" | "packageHeightMm" | "packageWidthMm" | "packageLengthMm">[]): boolean {
  return productHasUnitDimensions(p) || (activeOffers.length > 0 && activeOffers.every(hasOwnPackage));
}

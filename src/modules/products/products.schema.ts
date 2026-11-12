import { z } from "zod";
import { quantityLimits } from "@config/quantity-limits";
import { ProductKind, ProductStatus, SaleMode, BaseUnit, BundleStockMode, AliasSource, AliasStatus } from "@/generated/prisma/enums";

const optionalText = z.string().trim().max(5000).optional().nullable().transform((v) => (v ? v : null));
const optionalInt = z.coerce.number().int().positive().optional().nullable().transform((v) => (v ? v : null));
export const uuid = z.string().uuid();

export const skuSchema = z.string().trim().min(2).max(40).regex(/^[A-Z0-9][A-Z0-9-]*$/, "SKU: só letras maiúsculas, números e hífen");

export const productInputSchema = z.object({
  sku: skuSchema,
  name: z.string().trim().min(3).max(200),
  slug: z.string().trim().min(3).max(120).regex(/^[a-z0-9-]+$/).optional(),
  kind: z.nativeEnum(ProductKind).default(ProductKind.simple),
  gtin: z.string().trim().regex(/^\d{8,14}$/).optional().nullable().transform((v) => (v ? v : null)),
  shortDescription: optionalText,
  descriptionHtml: optionalText,
  technicalHtml: optionalText,
  categoryId: uuid.optional().nullable(),
  brandId: uuid.optional().nullable(),
  baseUnit: z.nativeEnum(BaseUnit).default(BaseUnit.un),
  saleMode: z.nativeEnum(SaleMode).default(SaleMode.both),
  weightGrams: optionalInt, heightMm: optionalInt, widthMm: optionalInt, lengthMm: optionalInt,
  origin: optionalText,
  leadTimeDays: optionalInt,
  warrantyText: optionalText,
  returnPolicyText: optionalText,
  stockMin: z.coerce.number().int().min(0).default(0),
  allowBackorder: z.coerce.boolean().default(false),
  bundleStockMode: z.nativeEnum(BundleStockMode).default(BundleStockMode.from_components),
  isFeatured: z.coerce.boolean().default(false),
  needsReview: z.coerce.boolean().default(false),
  seoTitle: optionalText, seoDescription: optionalText, seoKeywords: optionalText, canonicalUrl: optionalText,
});
export type ProductInput = z.infer<typeof productInputSchema>;

/** SKU é imutável: na edição ele não é aceito. */
export const productUpdateSchema = productInputSchema.omit({ sku: true, kind: true }).partial();
export type ProductUpdate = z.infer<typeof productUpdateSchema>;

export const offerInputSchema = z.object({
  label: z.string().trim().min(1).max(60),
  // RG-5: tetos (config/quantity-limits.ts) — sem eles, pacote × quantidade × preço estoura o inteiro do banco
  packQty: z.coerce.number().int().min(1).max(quantityLimits.maxPackQty, `No máximo ${quantityLimits.maxPackQty.toLocaleString("pt-BR")} unidades por pacote.`),
  minQty: z.coerce.number().int().min(1).max(quantityLimits.maxPerLine, `No máximo ${quantityLimits.maxPerLine.toLocaleString("pt-BR")}.`).default(1),
  qtyStep: z.coerce.number().int().min(1).max(quantityLimits.maxPerLine, `No máximo ${quantityLimits.maxPerLine.toLocaleString("pt-BR")}.`).default(1),
  isDefault: z.coerce.boolean().default(false),
  isActive: z.coerce.boolean().default(true),
  needsReview: z.coerce.boolean().default(false),
  // r223 M-1: sem ordem informada, a opção nova vai para o FIM da lista (`addOfferTx` grava max+1), nunca empata com a de cima
  sortOrder: z.coerce.number().int().optional(),
});
export type OfferInput = z.infer<typeof offerInputSchema>;

export const aliasInputSchema = z.object({
  alias: z.string().trim().min(1).max(200),
  offerId: uuid.optional().nullable(),
  source: z.nativeEnum(AliasSource).default(AliasSource.manual),
  status: z.nativeEnum(AliasStatus).default(AliasStatus.resolved),
  note: optionalText,
});

export const bundleItemInputSchema = z.object({ componentProductId: uuid, quantity: z.coerce.number().int().min(1) });

/** Campo de filtro vindo de formulário GET: "Todas" chega como `status=` (texto vazio) = sem filtro, não erro (digest 4073915450, 10/11). */
const emptyAsAbsent = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const productListFilterSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.preprocess(emptyAsAbsent, z.nativeEnum(ProductStatus).optional()),
  categoryId: z.preprocess(emptyAsAbsent, uuid.optional()),
  needsReview: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ProductListFilter = z.infer<typeof productListFilterSchema>;

export const categoryInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/).optional(),
  parentId: uuid.optional().nullable(),
  description: optionalText,
  imageUrl: optionalText,
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.coerce.boolean().default(true),
  seoTitle: optionalText, seoDescription: optionalText,
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const brandInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/).optional(),
  logoUrl: optionalText,
  isActive: z.coerce.boolean().default(true),
  needsReview: z.coerce.boolean().default(false),
});
export type BrandInput = z.infer<typeof brandInputSchema>;

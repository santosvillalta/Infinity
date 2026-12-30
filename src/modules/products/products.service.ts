import { db, Prisma } from "@/lib/db";
import { slugify } from "@/lib/slug";
import { recordSlugChange } from "@/modules/catalog/slug-redirects";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { findAdminProductById, listAdminProducts, skuExists, slugExists } from "./products.repo";
import { productInputSchema, productUpdateSchema, offerInputSchema, aliasInputSchema, bundleItemInputSchema, productListFilterSchema, type ProductInput, type ProductUpdate, type OfferInput } from "./products.schema";
import { ProductStatus } from "@/generated/prisma/enums";
import { findPlaceholder, isRealText } from "@/lib/text";
import { getStockMany } from "@/modules/inventory/inventory.service";
import { publicOfferPriceMany } from "@/modules/pricing/pricing.service";
import { offerForGoogle } from "@/modules/seo/google-offer";
import { OFFER_ORDER } from "./offer-order";
import { productHasShippingData } from "@/modules/shipping/offer-package";
import { assertProductsAlive } from "./live-product";

type Actor = SessionUser;
const actorCtx = (u: Actor) => ({ actorType: "user" as const, actorId: u.id });

/**
 * Texto provisório ([CONFIRMAR_…], [CONFIGURAR_…], [TITULO_INCOMPLETO]) nos campos que o CLIENTE vê. Regra de publicação:
 * produto com marcador aqui não vai para a loja (`publicationChecklist`) e, se já está nela, não recebe marcador novo
 * (`updateProduct`, `addOffer`/`updateOffer` e, na marca, `updateBrand`). A descrição longa fica de fora de propósito: a loja nunca a exibe com marcador (`toParagraphs`) e o
 * catálogo inicial a preenche com [CONFIGURAR_DESCRICAO] — ela continua como item recomendado do checklist.
 */
type VisibleText = { name?: string | null; shortDescription?: string | null; technicalHtml?: string | null; warrantyText?: string | null;
  seoTitle?: string | null; seoDescription?: string | null; brandName?: string | null; offerLabels?: string[] };
const VISIBLE_FIELDS: [keyof Omit<VisibleText, "offerLabels">, string][] = [["name", "Nome"], ["brandName", "Marca"], ["shortDescription", "Resumo"],
  ["technicalHtml", "Especificações técnicas"], ["warrantyText", "Garantia"], ["seoTitle", "Título para buscadores"], ["seoDescription", "Descrição para buscadores"]];
export function visiblePlaceholders(t: VisibleText): { field: string; text: string }[] {
  const out = VISIBLE_FIELDS.flatMap(([k, field]) => { const text = findPlaceholder(t[k]); return text ? [{ field, text }] : []; });
  for (const l of t.offerLabels ?? []) { const text = findPlaceholder(l); if (text) out.push({ field: "Opção de venda", text }); }
  return out;
}
/** "Marca “[CONFIRMAR_MARCA_DH]”, Resumo “[…]”" — o que o painel mostra ao recusar. */
export const placeholderSentence = (found: { field: string; text: string }[]) => found.map((f) => `${f.field} “${f.text}”`).join(", ");
const onStoreError = (found: { field: string; text: string }[], field: string) =>
  new ValidationError(`Este produto está na loja e o cliente veria o texto provisório: ${placeholderSentence(found)}. Troque pelo texto definitivo antes de salvar.`, field);

/** Opção de venda ATIVA de produto NA LOJA não recebe rótulo provisório (criar, renomear ou reativar). */
async function assertOfferLabelOnStore(productId: string, label: string) {
  const found = visiblePlaceholders({ offerLabels: [label] });
  if (!found.length) return;
  const p = await db.product.findUnique({ where: { id: productId }, select: { status: true } });
  if (p?.status === ProductStatus.active) throw onStoreError(found, "label");
}

export async function listProducts(user: Actor, rawFilter: unknown) {
  requirePermission(user, "products.read");
  return listAdminProducts(productListFilterSchema.parse(rawFilter ?? {}));
}

/**
 * Lista de produtos do painel: preço ATUAL na loja do menor pack e estoque DISPONÍVEL, para consultar sem abrir o produto
 * (docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md §3). Só leitura; reaproveita as mesmas regras da loja e da tela de estoque, em lote
 * (`publicOfferPriceMany`, `getStockMany` — B-4 da revisão do #169). Sem preço no canal → null (nunca zero); produto inexistente →
 * estoque null.
 */
export async function productListOverview(user: Actor, productIds: string[]) {
  requirePermission(user, "products.read");
  const ids = [...new Set(productIds)];
  if (ids.length === 0) return {};
  // só packs ATIVOS (o que a loja vende); preço = o do menor pack ativo que tem preço no canal
  const offers = await db.productOffer.findMany({ where: { productId: { in: ids }, isActive: true }, orderBy: { packQty: "asc" }, select: { id: true, productId: true, label: true } });
  const [priceOf, stockOf] = await Promise.all([publicOfferPriceMany(offers.map((o) => o.id)), getStockMany(ids)]);
  const rows = ids.map((id) => {
    const mine = offers.filter((o) => o.productId === id);
    const first = mine.map((o) => ({ o, p: priceOf.get(o.id) })).find((x) => x.p);   // o menor pack ativo QUE TEM preço
    const price = first?.p ? { cents: first.p.unitPriceCents, offerLabel: first.o.label, onSale: first.p.onSale } : null;
    // produto removido entre a lista e esta leitura: sai do lote, e só ele fica sem os números (como antes)
    const stock = stockOf.get(id);
    return [id, stock ? { price, offers: mine.length, available: stock.available as number | null } : { price: null, offers: mine.length, available: null as number | null }] as const;
  });
  return Object.fromEntries(rows);
}

export async function getProduct(user: Actor, id: string) {
  requirePermission(user, "products.read");
  const p = await findAdminProductById(id);
  if (!p) throw new NotFoundError("Produto");
  // custos só para quem pode vê-los (regra 2 vale também dentro do painel)
  if (!user.permissions.includes("costs.read")) return { ...p, costs: [] };
  return p;
}

export async function createProduct(user: Actor, raw: unknown) {
  requirePermission(user, "products.write");
  const input: ProductInput = productInputSchema.parse(raw);
  if (await skuExists(input.sku)) {
    const dono = await db.product.findUnique({ where: { sku: input.sku }, select: { deletedAt: true } });   // R-227: o código não é reusado
    throw new ConflictError(dono?.deletedAt ? `O código ${input.sku} é de um produto excluído; use outro código.` : `SKU ${input.sku} já existe`, "sku");
  }
  const slug = input.slug ?? slugify(input.name);
  if (await slugExists(slug)) {
    const dono = await db.product.findUnique({ where: { slug }, select: { deletedAt: true } });
    throw new ConflictError(dono?.deletedAt ? `O endereço ${slug} é de um produto excluído; mude o nome.` : `Slug ${slug} já existe`, "slug");
  }
  await assertGtinFree(input.gtin);
  return db.$transaction((tx) => createProductTx(tx, user, input, slug)).catch((e) => explainGtin(e, input.gtin));
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** R-227: a mesma frase na criação, na edição e na planilha. */
export const deletedGtinMessage = (gtin: string) => `O código de barras ${gtin} é de um produto excluído.`;

/** O código de barras não se repete (vale também para o do produto excluído): diz de quem é, em vez de um erro do banco. */
async function assertGtinFree(gtin: string | null | undefined, exceptId?: string) {
  if (!gtin) return;
  const owner = await db.product.findFirst({ where: { gtin, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { sku: true, deletedAt: true } });
  if (owner) throw new ConflictError(owner.deletedAt ? deletedGtinMessage(gtin) : `Este código de barras já é do produto ${owner.sku}.`, "gtin");
}

/** Dois gravando o mesmo código ao mesmo tempo: quem perde a corrida recebe a mesma frase. */
async function explainGtin(e: unknown, gtin: string | null | undefined, exceptId?: string): Promise<never> {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && String(e.meta?.target).includes("gtin")) await assertGtinFree(gtin, exceptId);
  throw e;
}

/**
 * Miolo de `createProduct` dentro da transação de quem chama (o painel e a planilha de produtos — uma regra só): produto SEMPRE
 * em rascunho, com auditoria. Sem `offers`, a peça simples nasce com a oferta "Unidade" (pack 1); a planilha passa as opções que
 * vieram nas linhas. Quem chama já validou o `input` (zod), a permissão e a unicidade de SKU e slug.
 */
export async function createProductTx(tx: Tx, user: Actor, input: ProductInput, slug: string, opts: { offers?: { label: string; packQty: number; isDefault: boolean }[]; importId?: string } = {}) {
  const created = await tx.product.create({ data: { ...input, slug, status: ProductStatus.draft } });
  // toda peça simples nasce com a oferta "Unidade" (pack 1) para poder receber preço
  const offers = opts.offers ?? (created.kind === "simple" ? [{ label: "Unidade", packQty: 1, isDefault: true }] : []);
  for (const o of offers) await tx.productOffer.create({ data: { productId: created.id, label: o.label, packQty: o.packQty, isDefault: o.isDefault } });
  await audit({ ...actorCtx(user), action: "product.created", entityType: "product", entityId: created.id,
    after: { sku: created.sku, name: created.name, ...(opts.importId ? { importId: opts.importId } : {}) } }, tx);
  return created;
}

export async function updateProduct(user: Actor, id: string, raw: unknown) {
  requirePermission(user, "products.write");
  const patch: ProductUpdate = productUpdateSchema.parse(raw);
  const before = await findAdminProductById(id);
  if (!before) throw new NotFoundError("Produto");
  if (patch.slug && (await slugExists(patch.slug, id))) throw new ConflictError(`Slug ${patch.slug} já existe`, "slug");
  await assertGtinFree(patch.gtin, id);
  // produto NA LOJA não recebe texto provisório novo (só os campos alterados: dado antigo não trava outras edições)
  if (before.status === ProductStatus.active) {
    const brandName = patch.brandId ? (await db.brand.findUnique({ where: { id: patch.brandId }, select: { name: true } }))?.name : undefined;
    const found = visiblePlaceholders({ name: patch.name, shortDescription: patch.shortDescription, technicalHtml: patch.technicalHtml, warrantyText: patch.warrantyText,
      seoTitle: patch.seoTitle, seoDescription: patch.seoDescription, brandName });
    if (found.length) throw onStoreError(found, "status");
  }
  return db.$transaction((tx) => updateProductTx(tx, user, id, patch, before as unknown as Record<string, unknown>)).catch((e) => explainGtin(e, patch.gtin, id));
}

/**
 * Miolo de `updateProduct` dentro da transação de quem chama (o painel e a planilha de produtos — uma regra só): grava o patch e
 * audita só o que mudou. Quem chama já validou o patch (zod), a permissão e a regra do texto provisório em produto na loja.
 */
export async function updateProductTx(tx: Tx, user: Actor, id: string, patch: ProductUpdate, before: Record<string, unknown>, opts: { importId?: string } = {}) {
  await assertProductsAlive(tx, [id], "write");
  const data: Prisma.ProductUpdateInput = { ...patch, category: undefined, brand: undefined } as Prisma.ProductUpdateInput;
  if ("categoryId" in patch) data.category = patch.categoryId ? { connect: { id: patch.categoryId } } : { disconnect: true };
  if ("brandId" in patch) data.brand = patch.brandId ? { connect: { id: patch.brandId } } : { disconnect: true };
  delete (data as Record<string, unknown>).categoryId; delete (data as Record<string, unknown>).brandId;
  const updated = await tx.product.update({ where: { id }, data });
  // RG-9: o endereço antigo continua valendo (redirecionamento) — na mesma transação da troca, para o painel e para a planilha
  await recordSlugChange(tx, "product", id, typeof before.slug === "string" ? before.slug : null, updated.slug);
  const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => before[k] !== v));
  await audit({ ...actorCtx(user), action: "product.updated", entityType: "product", entityId: id,
    before: Object.fromEntries(Object.keys(changed).map((k) => [k, before[k]])), after: { ...changed, ...(opts.importId ? { importId: opts.importId } : {}) } }, tx);
  return updated;
}

export type ChecklistItem = { key: string; label: string; ok: boolean; required: boolean; hint: string; tab: "informacoes" | "venda" | "estoque" | "fotos" | "medidas" | "seo" };

/**
 * Checklist de publicação (Etapa 23B) — FONTE ÚNICA das regras de ativação (item 17 do plano):
 * nome real, sem revisão pendente, oferta ativa, preço no site, foto, peso e medidas (salvo venda só por
 * orçamento) e, para kit, composição. Itens `required: false` são recomendações: não bloqueiam.
 */
export async function publicationChecklist(id: string): Promise<ChecklistItem[]> {
  const p = await db.product.findUnique({ where: { id }, include: { images: true, offers: true, bundleItems: true, brand: { select: { name: true } }, channelPrices: { where: { channel: { code: "site" }, isActive: true } } } });
  if (!p) throw new NotFoundError("Produto");
  const direta = p.saleMode !== "quote";
  // o nome tem item próprio (acima); aqui os demais campos que o cliente vê
  const provisorio = visiblePlaceholders({ shortDescription: p.shortDescription, technicalHtml: p.technicalHtml, warrantyText: p.warrantyText, seoTitle: p.seoTitle,
    seoDescription: p.seoDescription, brandName: p.brand?.name, offerLabels: p.offers.filter((o) => o.isActive).map((o) => o.label) });
  const items: ChecklistItem[] = [
    { key: "name", label: "Nome definitivo", ok: isRealText(p.name), required: true, hint: "O nome ainda tem um marcador provisório.", tab: "informacoes" },
    { key: "placeholder", label: "Texto definitivo", ok: provisorio.length === 0, required: true, tab: "informacoes",
      hint: provisorio.length ? `Troque o texto provisório: ${placeholderSentence(provisorio)}.` : "Nenhum texto provisório (ex.: [CONFIRMAR_…]) nos campos que o cliente vê." },
    { key: "review", label: "Revisão concluída", ok: !p.needsReview, required: true, hint: "Desmarque “precisa de revisão” depois de conferir os dados.", tab: "informacoes" },
  ];
  if (direta) items.push(
    { key: "offer", label: "Opção de venda ativa", ok: p.offers.some((o) => o.isActive), required: true, hint: "Ative ao menos uma opção de venda (ex.: 100 unidades).", tab: "venda" },
    { key: "price", label: "Preço no site", ok: p.channelPrices.length > 0, required: true, hint: "Defina o preço de venda de ao menos uma opção.", tab: "venda" },
    { key: "photo", label: "Foto", ok: p.images.length > 0, required: true, hint: "Envie ao menos uma foto.", tab: "fotos" },
    // R-216: as medidas da unidade OU o pacote em toda opção à venda (`productHasShippingData`, a mesma regra do frete)
    { key: "dimensions", label: "Peso e medidas", ok: productHasShippingData(p, p.offers.filter((o) => o.isActive)), required: true, hint: "Peso, altura, largura e comprimento — necessários para calcular o frete. Peça muito leve vendida em pacote: preencha o peso e as medidas do pacote na aba Frete e medidas.", tab: "medidas" },
  );
  if (p.kind === "bundle") items.push({ key: "bundle", label: "Composição do kit", ok: p.bundleItems.length > 0, required: true, hint: "Informe quais peças formam o kit.", tab: "venda" });
  items.push(
    { key: "category", label: "Categoria", ok: !!p.categoryId, required: false, hint: "Ajuda o cliente a encontrar o produto.", tab: "informacoes" },
    { key: "description", label: "Descrição", ok: isRealText(p.shortDescription) || isRealText(p.descriptionHtml), required: false, hint: "Explique o que é e para que serve.", tab: "informacoes" },
    { key: "stock", label: "Estoque", ok: p.stockOnHandCached > 0 || p.allowBackorder, required: false, hint: "Sem estoque o produto aparece como indisponível.", tab: "estoque" },
  );
  return items;
}

/** Bloqueios de ativação em texto (compatibilidade). Deriva do checklist — mesma regra. */
export async function activationBlockers(id: string): Promise<string[]> {
  const legacy: Record<string, string> = { name: "Nome contém placeholder", placeholder: "Texto provisório em campo visível", review: "Produto marcado como 'precisa de revisão'", offer: "Nenhuma oferta ativa", price: "Sem preço ativo no canal site", photo: "Sem imagem", dimensions: "Peso/dimensões incompletos (necessários para frete)", bundle: "Bundle sem composição (bundle_items)" };
  return (await publicationChecklist(id)).filter((i) => i.required && !i.ok).map((i) => legacy[i.key] ?? i.label);
}

/** Frase humana com o que falta: "faltam preço, foto e peso e medidas". */
export function missingSentence(items: ChecklistItem[]) {
  const f = items.filter((i) => i.required && !i.ok).map((i) => i.label.toLowerCase());
  if (f.length === 0) return "";
  return f.length === 1 ? f[0] : `${f.slice(0, -1).join(", ")} e ${f.at(-1)}`;
}

export async function setProductStatus(user: Actor, id: string, status: ProductStatus) {
  requirePermission(user, "products.write");
  const before = await db.product.findUnique({ where: { id }, select: { status: true, sku: true } });
  if (!before) throw new NotFoundError("Produto");
  if (status === ProductStatus.active) {
    const checklist = await publicationChecklist(id);
    const falta = missingSentence(checklist);
    // texto provisório: diz QUAL campo e QUAL texto (o checklist já montou a frase)
    const provisorio = checklist.find((i) => i.key === "placeholder" && !i.ok);
    if (falta) throw new ValidationError(`Este produto ainda não pode aparecer na loja porque falta: ${falta}.${provisorio ? ` ${provisorio.hint}` : ""} Não é possível ativar.`, "status");
  }
  return db.$transaction((tx) => setProductStatusTx(tx, user, id, before.status, status));
}

/** Miolo de `setProductStatus` (o painel e o desfazer da planilha, que só ARQUIVA): quem chama já conferiu o checklist quando ativa. */
export async function setProductStatusTx(tx: Tx, user: Actor, id: string, from: ProductStatus, status: ProductStatus, opts: { importId?: string } = {}) {
  await assertProductsAlive(tx, [id], "write");
  const updated = await tx.product.update({ where: { id }, data: { status } });
  await audit({ ...actorCtx(user), action: "product.status.changed", entityType: "product", entityId: id, before: { status: from },
    after: { status, ...(opts.importId ? { importId: opts.importId } : {}) } }, tx);
  return updated;
}

/** Produto com histórico (pedidos) nunca é apagado: vira archived (regra 11/FK RESTRICT). */
export async function archiveProduct(user: Actor, id: string) {
  return setProductStatus(user, id, ProductStatus.archived);
}

/**
 * R-227: "Voltar para a lista". Só sai de ARQUIVADO e sempre para RASCUNHO (nunca publica). A condição está no próprio UPDATE:
 * clique repetido ou tela velha não mexe em produto que já saiu do arquivo (não despublica o que alguém publicou depois).
 */
export async function restoreArchivedProduct(user: Actor, id: string) {
  requirePermission(user, "products.write");
  return db.$transaction(async (tx) => {
    const r = await tx.product.updateMany({ where: { id, deletedAt: null, status: ProductStatus.archived }, data: { status: ProductStatus.draft } });
    if (r.count === 0) return false;
    await audit({ ...actorCtx(user), action: "product.status.changed", entityType: "product", entityId: id,
      before: { status: ProductStatus.archived }, after: { status: ProductStatus.draft } }, tx);
    return true;
  });
}

export async function addOffer(user: Actor, productId: string, raw: unknown) {
  requirePermission(user, "products.write");
  const input: OfferInput = offerInputSchema.parse(raw);
  const dup = await db.productOffer.findUnique({ where: { productId_packQty: { productId, packQty: input.packQty } } });
  if (dup) throw new ConflictError(`Já existe oferta com ${input.packQty} unidade(s)`, "packQty");
  if (input.isActive) await assertOfferLabelOnStore(productId, input.label);
  return db.$transaction((tx) => addOfferTx(tx, user, productId, input));
}

/** Miolo de `addOffer` (o painel e a planilha): quem chama já validou a oferta, a duplicidade do pack e o rótulo em produto na loja. */
export async function addOfferTx(tx: Tx, user: Actor, productId: string, input: OfferInput, opts: { importId?: string } = {}) {
  await assertProductsAlive(tx, [productId], "write");
  if (input.isDefault) await tx.productOffer.updateMany({ where: { productId }, data: { isDefault: false } });
  // r223 M-1: sem ordem informada (painel e planilha), a opção nova vai para o FIM — nunca empata com a de cima nem muda onde a página abre
  const data = { ...input, sortOrder: input.sortOrder ?? (await nextOfferSortOrder(tx, productId)) };
  const o = await tx.productOffer.create({ data: { ...data, productId } });
  await audit({ ...actorCtx(user), action: "product.offer.added", entityType: "product", entityId: productId, after: { ...data, ...(opts.importId ? { importId: opts.importId } : {}) } }, tx);
  return o;
}

/** Próxima posição da lista de opções do produto (fim): maior `sortOrder` + 1. r224 B-4: sob a MESMA trava do produto que as setas usam
 *  (`moveOffer`), então criar/reativar em duas abas não empata a ordem nem deixa a marca de padrão na opção errada. */
async function nextOfferSortOrder(tx: Tx, productId: string): Promise<number> {
  await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
  const m = await tx.productOffer.aggregate({ where: { productId }, _max: { sortOrder: true } });
  return (m._max.sortOrder ?? -1) + 1;
}

/** "A de cima é a que abre": a marca de padrão fica SÓ na primeira opção à venda da ordem (`OFFER_ORDER`). Usada pelas setas e na reativação. */
async function markFirstActiveAsDefaultTx(tx: Tx, productId: string) {
  const offers = await tx.productOffer.findMany({ where: { productId }, select: { id: true, isActive: true, isDefault: true }, orderBy: OFFER_ORDER });
  const top = offers.find((x) => x.isActive)?.id ?? null;
  for (const o of offers) if (o.isDefault !== (o.id === top)) await tx.productOffer.update({ where: { id: o.id }, data: { isDefault: o.id === top } });
}

export async function updateOffer(user: Actor, offerId: string, raw: unknown) {
  requirePermission(user, "products.write");
  const input = offerInputSchema.partial().parse(raw);
  const before = await db.productOffer.findUnique({ where: { id: offerId } });
  if (!before) throw new NotFoundError("Oferta");
  // só o que muda (rótulo novo ou reativação): rótulo antigo não trava outras edições, como em updateProduct
  if ((input.label !== undefined || input.isActive === true) && (input.isActive ?? before.isActive)) await assertOfferLabelOnStore(before.productId, input.label ?? before.label);
  return db.$transaction((tx) => updateOfferTx(tx, user, before, input));
}

/** Miolo de `updateOffer` (o painel e o desfazer da planilha, que só DESATIVA a opção que criou). */
export async function updateOfferTx(tx: Tx, user: Actor, before: { id: string; productId: string }, input: Partial<OfferInput>, opts: { importId?: string } = {}) {
  await assertProductsAlive(tx, [before.productId], "write");
  if (input.isDefault) await tx.productOffer.updateMany({ where: { productId: before.productId }, data: { isDefault: false } });
  // r223 M-1: REATIVAR leva a opção para o FIM da lista e a marca de padrão volta para a 1ª à venda — uma padrão antiga reativada não
  // passa a abrir a página no lugar da de cima. Quem informa a ordem (ou só desativa) não é afetado.
  const reativa = input.isActive === true && input.sortOrder === undefined && input.isDefault === undefined
    && (await tx.productOffer.findUnique({ where: { id: before.id }, select: { isActive: true } }))?.isActive === false;
  const data = reativa ? { ...input, sortOrder: await nextOfferSortOrder(tx, before.productId) } : input;
  const o = await tx.productOffer.update({ where: { id: before.id }, data });
  if (reativa) await markFirstActiveAsDefaultTx(tx, before.productId);
  await audit({ ...actorCtx(user), action: "product.offer.updated", entityType: "product", entityId: before.productId, before, after: { ...data, ...(opts.importId ? { importId: opts.importId } : {}) } }, tx);
  return o;
}

/**
 * ORDEM das opções de venda pelas setas do painel (pedido do dono, 10/11/2026 — docs/03-funcionalidades/OPCAO_PADRAO_PAINEL.md): "eu defino
 * qual fica em cima e qual fica em baixo". Troca a opção com a vizinha (`swapWith`, a que estava acima/abaixo quando a tela abriu), renumera
 * a ordem do produto (0, 1, 2…) e deixa a marca de padrão SÓ na primeira opção À VENDA — assim a de cima é a que a página abre e a que vai ao
 * Google (`offerForGoogle`, regra intocada: padrão com preço, senão a primeira com preço). Trava o produto e relê sob a trava:
 *  - clique duplo/reenvio: a troca já feita não troca de volta (nada muda, sem histórico repetido);
 *  - outra aba mudou a ordem: recusa ("a ordem mudou"), sem trocar a opção errada;
 *  - opção ou vizinha de outro produto: "não encontrada" (anti-IDOR).
 */
export async function moveOffer(user: Actor, productId: string, offerId: string, direction: "up" | "down", swapWith: string): Promise<{ changed: boolean; label: string }> {
  requirePermission(user, "products.write");
  if (direction !== "up" && direction !== "down") throw new ValidationError("Direção inválida.");
  return db.$transaction(async (tx) => {
    await assertProductsAlive(tx, [productId], "write");
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
    const offers = await tx.productOffer.findMany({ where: { productId }, select: { id: true, label: true, sortOrder: true, isDefault: true, isActive: true }, orderBy: OFFER_ORDER });
    const i = offers.findIndex((x) => x.id === offerId); const j = offers.findIndex((x) => x.id === swapWith);
    if (i < 0 || j < 0 || i === j) throw new NotFoundError("Opção de venda");
    const label = offers[i]!.label;
    const done = direction === "up" ? i === j - 1 : i === j + 1;        // reenvio do mesmo clique: já está no lugar
    if (done) return { changed: false, label };
    if (direction === "up" ? i !== j + 1 : i !== j - 1) throw new ConflictError("A ordem das opções mudou em outra tela. Confira a lista e tente de novo.");
    const next = [...offers]; [next[i], next[j]] = [next[j]!, next[i]!];
    for (const [pos, o] of next.entries()) if (o.sortOrder !== pos) await tx.productOffer.update({ where: { id: o.id }, data: { sortOrder: pos } });
    // r223 B-1: a marca de padrão só muda quando a seta muda QUAL é a 1ª à venda (trocar a 2ª com a 3ª não mexe em onde a página abre)
    const topAntes = offers.find((x) => x.isActive)?.id ?? null; const top = next.find((x) => x.isActive)?.id ?? null;
    if (top !== topAntes) await markFirstActiveAsDefaultTx(tx, productId);
    const defaults = await tx.productOffer.findMany({ where: { productId, isDefault: true }, select: { label: true } });
    await audit({ ...actorCtx(user), action: "product.offer.reordered", entityType: "product", entityId: productId,
      before: { order: offers.map((x) => x.label), defaults: offers.filter((x) => x.isDefault).map((x) => x.label) },
      after: { order: next.map((x) => x.label), defaults: defaults.map((x) => x.label), moved: label, direction } }, tx);
    return { changed: true, label };
  });
}

/**
 * Peso e medidas do PACOTE inteiro de uma opção (R-216 — docs/03-funcionalidades/PESO_DO_PACOTE.md): peça muito leve vendida em pacote
 * (1.000 pixels = 90 g) não cabe no peso inteiro por unidade. Os quatro juntos ou nenhum (o banco também confere); os quatro em branco voltam à
 * regra da unidade × pacote. Só opção do PRÓPRIO produto. Efeito: as próximas cotações de frete (`offerPackage`); pedido fechado não muda.
 */
export const PACKAGE_LIMITS = { maxWeightGrams: 1_000_000, minCm: 0.1, maxCm: 300 } as const;
export async function setOfferPackage(user: Actor, productId: string, offerId: string, raw: { weightGrams?: unknown; heightCm?: unknown; widthCm?: unknown; lengthCm?: unknown }) {
  requirePermission(user, "products.write");
  const blank = (v: unknown) => v == null || String(v).trim() === "";
  const num = (v: unknown) => (/^\d+([.,]\d+)?$/.test(String(v).trim()) ? Number(String(v).trim().replace(",", ".")) : NaN);
  const vals = [raw.weightGrams, raw.heightCm, raw.widthCm, raw.lengthCm];
  let data: { packageWeightGrams: number | null; packageHeightMm: number | null; packageWidthMm: number | null; packageLengthMm: number | null };
  if (vals.every(blank)) data = { packageWeightGrams: null, packageHeightMm: null, packageWidthMm: null, packageLengthMm: null };
  else {
    if (vals.some(blank)) throw new ValidationError("Preencha o peso e as três medidas do pacote, ou deixe os quatro em branco (aí o frete usa o peso da unidade × o pacote).", "packageWeightGrams");
    // r224 M-1: gramas só com DÍGITOS. "1.200" (ponto de milhar) virava 1,2 → 1 g e o frete saía a menos; agora é recusado com exemplo
    const gTxt = String(raw.weightGrams).trim();
    if (!/^\d+$/.test(gTxt)) throw new ValidationError("Peso do pacote: use só números inteiros em gramas, sem ponto nem vírgula (ex.: 1200 para 1,2 kg).", "packageWeightGrams");
    const g = Number(gTxt);
    if (g < 1 || g > PACKAGE_LIMITS.maxWeightGrams) throw new ValidationError(`Peso do pacote: de 1 g a ${PACKAGE_LIMITS.maxWeightGrams.toLocaleString("pt-BR")} g.`, "packageWeightGrams");
    const mm = [raw.heightCm, raw.widthCm, raw.lengthCm].map((v) => { const cm = num(v);
      if (!Number.isFinite(cm) || cm < PACKAGE_LIMITS.minCm || cm > PACKAGE_LIMITS.maxCm) throw new ValidationError(`Medidas do pacote: de ${String(PACKAGE_LIMITS.minCm).replace(".", ",")} cm a ${PACKAGE_LIMITS.maxCm} cm, só números.`, "packageHeightMm");
      return Math.max(1, Math.round(cm * 10)); });
    data = { packageWeightGrams: g, packageHeightMm: mm[0]!, packageWidthMm: mm[1]!, packageLengthMm: mm[2]! };
  }
  return db.$transaction(async (tx) => {
    await assertProductsAlive(tx, [productId], "write");
    // r224 B-5: o "antes" do histórico é lido SOB a trava da opção (duas abas gravando: cada histórico guarda o valor que ela de fato trocou)
    await tx.$queryRaw`SELECT id FROM product_offers WHERE id = ${offerId}::uuid FOR UPDATE`;
    const offer = await tx.productOffer.findUnique({ where: { id: offerId }, select: { id: true, productId: true, label: true, packageWeightGrams: true, packageHeightMm: true, packageWidthMm: true, packageLengthMm: true } });
    if (!offer || offer.productId !== productId) throw new NotFoundError("Opção de venda");
    const o = await tx.productOffer.update({ where: { id: offerId }, data });
    await audit({ ...actorCtx(user), action: "product.offer.package", entityType: "product", entityId: productId,
      before: { offerId, label: offer.label, packageWeightGrams: offer.packageWeightGrams, packageHeightMm: offer.packageHeightMm, packageWidthMm: offer.packageWidthMm, packageLengthMm: offer.packageLengthMm },
      after: { offerId, label: offer.label, ...data } }, tx);
    return o;
  });
}

/**
 * Em qual opção a página do produto (e o Google) abre AGORA: a mesma regra de `offerForGoogle` sobre as opções à venda, na ordem da loja
 * (`OFFER_ORDER`), com o preço público. `null` = nenhuma opção à venda com preço. Usada no painel e no aviso ao desativar a de cima.
 */
export async function storeOpeningOffer(productId: string): Promise<{ id: string; label: string; isDefault: boolean } | null> {
  const offers = await db.productOffer.findMany({ where: { productId, isActive: true }, select: { id: true, label: true, isDefault: true }, orderBy: OFFER_ORDER });
  const prices = await publicOfferPriceMany(offers.map((o) => o.id));
  const o = offerForGoogle(offers.map((x) => ({ ...x, price: prices.get(x.id) ?? null })));
  return o ? { id: o.id, label: o.label, isDefault: o.isDefault } : null;
}

export async function addAlias(user: Actor, productId: string, raw: unknown) {
  requirePermission(user, "products.write");
  const input = aliasInputSchema.parse(raw);
  const existing = await db.productAlias.findUnique({ where: { alias: input.alias } });
  if (existing) throw new ConflictError(`Alias "${input.alias}" já aponta para outro produto`, "alias");
  if (input.offerId) {
    const off = await db.productOffer.findUnique({ where: { id: input.offerId } });
    if (!off || off.productId !== productId) throw new ValidationError("Oferta não pertence ao produto", "offerId");
  }
  return db.$transaction(async (tx) => {
    await assertProductsAlive(tx, [productId]);
    const a = await tx.productAlias.create({ data: { ...input, productId } });
    await audit({ ...actorCtx(user), action: "product.alias.added", entityType: "product", entityId: productId, after: input }, tx);
    return a;
  });
}

export async function removeAlias(user: Actor, alias: string) {
  requirePermission(user, "products.write");
  const a = await db.productAlias.findUnique({ where: { alias } });
  if (!a) throw new NotFoundError("Alias");
  await db.$transaction(async (tx) => {
    await assertProductsAlive(tx, [a.productId]);
    await tx.productAlias.delete({ where: { alias } });
    await audit({ ...actorCtx(user), action: "product.alias.removed", entityType: "product", entityId: a.productId, before: a }, tx);
  });
}

/** Define a BOM completa do bundle (substitui). Nunca chamado automaticamente — só pelo administrador. */
export async function setBundleItems(user: Actor, bundleId: string, rawItems: unknown[]) {
  requirePermission(user, "products.write");
  const items = rawItems.map((r) => bundleItemInputSchema.parse(r));
  const bundle = await db.product.findUnique({ where: { id: bundleId }, select: { kind: true } });
  if (!bundle) throw new NotFoundError("Produto");
  if (bundle.kind !== "bundle") throw new ValidationError("Produto não é um bundle", "kind");
  if (items.some((i) => i.componentProductId === bundleId)) throw new ValidationError("Bundle não pode conter a si mesmo");
  const components = await db.product.findMany({ where: { id: { in: items.map((i) => i.componentProductId) }, kind: "simple", deletedAt: null }, select: { id: true } });
  if (components.length !== new Set(items.map((i) => i.componentProductId)).size) throw new ValidationError("Componente inválido (inexistente ou é outro bundle)");
  await db.$transaction(async (tx) => {
    // revisão do PR #78 (B-1n): trava o KIT antes de mexer na composição — assim TODA gravação (inclusive esvaziar, que não insere
    // nada e não esperava a trava) espera a compra/conversão que travou o kit, e a compra nunca vê a composição mudar no meio
    await assertProductsAlive(tx, [bundleId, ...items.map((i) => i.componentProductId)], "write");
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${bundleId}::uuid FOR UPDATE`;
    const before = await tx.bundleItem.findMany({ where: { bundleProductId: bundleId } });
    await tx.bundleItem.deleteMany({ where: { bundleProductId: bundleId } });
    await tx.bundleItem.createMany({ data: items.map((i) => ({ bundleProductId: bundleId, componentProductId: i.componentProductId, quantity: i.quantity })) });
    await audit({ ...actorCtx(user), action: "product.bundle.set", entityType: "product", entityId: bundleId, before, after: items }, tx);
  });
}

export async function addImage(user: Actor, productId: string, img: { url: string; alt?: string | null; isPrimary?: boolean }) {
  requirePermission(user, "products.write");
  return db.$transaction(async (tx) => {
    await assertProductsAlive(tx, [productId], "write");
    const count = await tx.productImage.count({ where: { productId } });
    const isPrimary = img.isPrimary || count === 0;
    if (isPrimary) await tx.productImage.updateMany({ where: { productId }, data: { isPrimary: false } });
    const created = await tx.productImage.create({ data: { productId, url: img.url, alt: img.alt ?? null, isPrimary, sortOrder: count } });
    await audit({ ...actorCtx(user), action: "product.image.added", entityType: "product", entityId: productId, after: { url: img.url } }, tx);
    return created;
  });
}

export async function removeImage(user: Actor, imageId: string) {
  requirePermission(user, "products.write");
  const img = await db.productImage.findUnique({ where: { id: imageId } });
  if (!img) throw new NotFoundError("Imagem");
  await db.$transaction(async (tx) => {
    await assertProductsAlive(tx, [img.productId], "write");
    await tx.productImage.delete({ where: { id: imageId } });
    if (img.isPrimary) {
      const next = await tx.productImage.findFirst({ where: { productId: img.productId }, orderBy: { sortOrder: "asc" } });
      if (next) await tx.productImage.update({ where: { id: next.id }, data: { isPrimary: true } });
    }
    await audit({ ...actorCtx(user), action: "product.image.removed", entityType: "product", entityId: img.productId, before: { url: img.url } }, tx);
  });
}

/** Define a foto principal (a que aparece no catálogo). */
export async function setPrimaryImage(user: Actor, imageId: string) {
  requirePermission(user, "products.write");
  const img = await db.productImage.findUnique({ where: { id: imageId } });
  if (!img) throw new NotFoundError("Foto");
  await db.$transaction(async (tx) => {
    await assertProductsAlive(tx, [img.productId], "write");
    await tx.productImage.updateMany({ where: { productId: img.productId }, data: { isPrimary: false } });
    await tx.productImage.update({ where: { id: imageId }, data: { isPrimary: true } });
    await audit({ ...actorCtx(user), action: "product.image.primary", entityType: "product", entityId: img.productId, after: { url: img.url } }, tx);
  });
}

/** Move a foto uma posição para cima ou para baixo, renumerando a ordem sem buracos. */
export async function moveImage(user: Actor, imageId: string, direction: "up" | "down") {
  requirePermission(user, "products.write");
  const img = await db.productImage.findUnique({ where: { id: imageId } });
  if (!img) throw new NotFoundError("Foto");
  await db.$transaction(async (tx) => {
    await assertProductsAlive(tx, [img.productId], "write");
    const all = await tx.productImage.findMany({ where: { productId: img.productId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
    const i = all.findIndex((x) => x.id === imageId);
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;
    [all[i], all[j]] = [all[j], all[i]];
    for (let k = 0; k < all.length; k++) await tx.productImage.update({ where: { id: all[k].id }, data: { sortOrder: k } });
    await audit({ ...actorCtx(user), action: "product.image.reordered", entityType: "product", entityId: img.productId, after: { order: all.map((x) => x.url) } }, tx);
  });
}

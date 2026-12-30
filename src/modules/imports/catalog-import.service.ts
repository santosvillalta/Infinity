/**
 * PLANILHA DE PRODUTOS — baixar, prévia, aplicar, relatório e desfazer (docs/03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md).
 * Mesmo esqueleto da importação de vendas (Etapa 18): a PRÉVIA grava só `imports` + `import_rows` (nada muda em produto, preço,
 * custo ou estoque); a APLICAÇÃO é UMA transação, com a importação travada (clique duplo = uma vez), os produtos travados em ordem
 * de id e o "antes" de cada valor conferido de novo (prévia velha não aplica — S-11); o DESFAZER compensa (preço anterior, vigência
 * nova de custo, movimento inverso de estoque, produto criado arquivado) e não passa por cima do que mudou depois.
 * Nenhuma regra de produto, preço, custo ou estoque é reescrita aqui: são os miolos `…Tx` dos próprios serviços (uma regra só).
 */
import { db, type Db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { decodeCsvBytes, parseCsv, toCsv, type CsvCell } from "@/lib/csv";
import { formatBRL, percentOf } from "@/lib/money";
import { slugify } from "@/lib/slug";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { bundleCostAt, costAt, setProductCostTx } from "@/modules/costs/costs.service";
import { getStock, lockProductRows, recordInventoryCountTx, reverseMovementTx } from "@/modules/inventory/inventory.service";
import { validatePriceRules, writeChannelPriceTx } from "@/modules/pricing/pricing.service";
import { addOfferTx, createProductTx, deletedGtinMessage, setProductStatusTx, updateOfferTx, updateProductTx, visiblePlaceholders, placeholderSentence } from "@/modules/products/products.service";
import { productInputSchema, productUpdateSchema, type ProductInput, type ProductUpdate } from "@/modules/products/products.schema";
import { getMinMarginPercent, getSetting, getTaxRatePercent } from "@/modules/settings/settings.service";
import { ProductStatus } from "@/generated/prisma/enums";
import {
  CATALOG_COLUMNS, EXAMPLE_SKU, PRODUCT_FIELD_COLUMN, excelGtinMatches, SALE_MODE_CELL, SheetError, cmCell, intCell, moneyCell, offerLabel, parseSheetRow, readHeader,
  type ColumnKey, type ProductFields, type SheetRow,
} from "./catalog-sheet";

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

/** S-7: mudança de preço ou custo acima disto (para cima ou para baixo) pede a confirmação extra. Decisão D2 (30%). */
export const BIG_CHANGE_RATIO = 0.3;
/** S-11: prévia com mais disto não aplica (os valores "antes" ficaram velhos demais). */
export const PREVIEW_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STATUS_CELL: Record<ProductStatus, string> = { draft: "rascunho", active: "na loja", inactive: "fora da loja", archived: "arquivado" };

/** Chave de desligar sem deploy (rollback §9): `catalog_import.enabled = false` na tabela `settings` recusa prévia e aplicação. */
async function assertEnabled() {
  if ((await getSetting<unknown>("catalog_import.enabled", true)) === false) throw new ValidationError("A importação por planilha está desligada no momento.", "file");
}

// ------------------------------------------------------------------ tipos do plano (gravado na prévia, lido na aplicação)
/** Campos simples do produto que a planilha muda, com o nome no banco. */
const SCALAR_FIELDS = ["name", "gtin", "shortDescription", "warrantyText", "leadTimeDays", "stockMin", "saleMode", "weightGrams", "heightMm", "widthMm", "lengthMm"] as const;
type ScalarField = (typeof SCALAR_FIELDS)[number];
type DbField = ScalarField | "categoryId" | "brandId";
const FIELD_LABEL: Record<DbField, string> = { name: "Nome", gtin: "Código de barras", shortDescription: "Resumo", warrantyText: "Garantia", leadTimeDays: "Prazo para despachar (dias)",
  stockMin: "Estoque mínimo", saleMode: "Forma de venda", weightGrams: "Peso (g)", heightMm: "Altura (cm)", widthMm: "Largura (cm)", lengthMm: "Comprimento (cm)", categoryId: "Categoria", brandId: "Marca" };

type Change = { label: string; before: string | null; after: string; big?: boolean; cost?: boolean };
type PriceOp = { packQty: number; offerId: string | null; channelPriceId: string | null; newOffer: { label: string; active: boolean } | null; before: number | null; after: number };
export type SkuPlan = {
  sku: string; productId: string | null;
  create?: { input: ProductInput; slug: string; offers: { label: string; packQty: number; isDefault: boolean }[] };
  patch?: Partial<Record<DbField, { before: unknown; after: unknown }>>;
  prices: PriceOp[];
  cost?: { before: number | null; after: number };
  stock?: { beforeOnHand: number; counted: number };
  /** custo por peça visto na prévia quando só o preço muda (B3): mudou até o "Aplicar" → nada aplica */
  costSeen?: number | null;
};
type RowView = { sku: string; packQty: number | null; kind: "novo" | "muda" | "igual" | "erro"; changes: Change[]; errors: string[]; warnings: string[];
  /** avisos que mostram custo ou margem: só para quem tem `costs.read` */ costWarnings: string[]; big: boolean };
export type CatalogCounts = { rows: number; products: number; newProducts: number; changedProducts: number; unchanged: number; errorRows: number; warningRows: number;
  prices: number; costs: number; stock: number; big: number };
/** item da lista "mudanças grandes"; `cost` = mostra custo ou margem (só para quem tem `costs.read` — B2 da revisão do #115) */
type BigItem = { text: string; cost?: true };
type CatalogSummary = { version: 1; counts: CatalogCounts; plans: SkuPlan[]; bigItems: (BigItem | string)[]; applied?: AppliedOp[]; rollback?: { done: string[]; skipped: string[] } };
type AppliedOp = { sku: string; productId: string; createdProduct: boolean; createdOfferIds: string[]; fields: SkuPlan["patch"];
  prices: { channelPriceId: string; before: number | null; after: number; created: boolean }[]; cost: { before: number | null; after: number; costId: string } | null;
  stock: { movementId: string; delta: number } | null;
  /** situação do produto na hora do "Aplicar" (R4: preço criado num rascunho que o dono publicou depois não é desativado) */
  statusAtApply?: ProductStatus };

/** id vindo do formulário: texto que não é uuid nunca chega ao SQL (vira "não encontrada", não erro de banco). */
const assertImportId = (id: string) => { if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new NotFoundError("Importação"); };
/** Campos que o checklist de publicação exige (nome; peso e medidas para o frete): o desfazer não os esvazia em produto na loja. */
const REQUIRED_ON_STORE: string[] = ["name", "weightGrams", "heightMm", "widthMm", "lengthMm"];
const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
const pct = (before: number, after: number) => Math.round(((after - before) / before) * 100);
const isBig = (before: number | null, after: number) => before != null && before > 0 && Math.abs(after - before) / before > BIG_CHANGE_RATIO;
const fmtField = (k: DbField, v: unknown, names: { cat: Map<string, string>; brand: Map<string, string> }): string | null => {
  if (v === null || v === undefined || v === "") return null;
  if (k === "categoryId") return names.cat.get(String(v)) ?? "—";
  if (k === "brandId") return names.brand.get(String(v)) ?? "—";
  if (k === "heightMm" || k === "widthMm" || k === "lengthMm") return cmCell(Number(v));
  if (k === "saleMode") return SALE_MODE_CELL[v as keyof typeof SALE_MODE_CELL] ?? String(v);
  return String(v);
};

// ------------------------------------------------------------------ baixar
/**
 * Planilha para baixar: uma linha por opção de venda, com os produtos atuais (ou só o cabeçalho e a linha de exemplo, `blank`).
 * Custo só para quem tem `costs.read` (sem isso a coluna nem sai). Auditoria `catalog.exported`. O CSV sai com fórmula neutralizada.
 */
export async function exportCatalogCsv(user: SessionUser, opts: { blank?: boolean } = {}) {
  requirePermission(user, "products.read");
  const withCosts = user.permissions.includes("costs.read");
  const cols = CATALOG_COLUMNS.filter((c) => withCosts || !c.cost);
  const rows: CsvCell[][] = [cols.map((c) => c.key)];
  if (opts.blank) rows.push(cols.map((c) => c.example));
  else {
    const products = await db.product.findMany({ where: { deletedAt: null }, orderBy: { sku: "asc" },
      include: { category: { select: { name: true } }, brand: { select: { name: true } }, offers: { orderBy: { packQty: "asc" }, include: { channelPrices: { where: { channel: { code: "site" } } } } } } });
    for (const p of products) {
      const cost = withCosts && p.kind === "simple" ? await costAt(p.id) : null;
      const stock = await getStock(p.id);
      const base: Record<ColumnKey, CsvCell> = {
        sku: p.sku, nome: p.name, categoria: p.category?.name ?? "", marca: p.brand?.name ?? "", qtd_por_pacote: "", preco_site: "", custo_por_peca: moneyCell(cost),
        estoque_contado: "", peso_g: intCell(p.weightGrams), altura_cm: cmCell(p.heightMm), largura_cm: cmCell(p.widthMm), comprimento_cm: cmCell(p.lengthMm),
        gtin: p.gtin ?? "", resumo: p.shortDescription ?? "", garantia: p.warrantyText ?? "", prazo_dias: intCell(p.leadTimeDays), estoque_minimo: intCell(p.stockMin),
        forma_de_venda: SALE_MODE_CELL[p.saleMode], situacao: STATUS_CELL[p.status], estoque_atual: intCell(stock.onHand),
      };
      const lines = p.offers.length ? p.offers.map((o) => ({ ...base, qtd_por_pacote: String(o.packQty), preco_site: moneyCell(o.channelPrices[0]?.regularPriceCents) })) : [base];
      for (const l of lines) rows.push(cols.map((c) => l[c.key]));
    }
  }
  const day = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  await audit({ actorType: "user", actorId: user.id, action: "catalog.exported", entityType: "product", after: { rows: rows.length - 1, withCosts, blank: !!opts.blank } });
  return { fileName: opts.blank ? "modelo-produtos-infinity.csv" : `produtos-infinity-${day}.csv`, content: toCsv(rows) };
}

// ------------------------------------------------------------------ prévia
/**
 * PRÉVIA: lê o arquivo, confere tudo contra o banco e grava só `imports` + `import_rows`. Nada muda em produto, preço, custo ou
 * estoque. Cada linha recebe novo / muda / igual / erro, com o "antes → depois" e os avisos (S-6, S-7, S-8, S-9, S-12, S-13).
 */
export async function previewCatalogImport(user: SessionUser, fileName: string, bytes: Uint8Array) {
  requirePermission(user, "products.write");
  await assertEnabled();
  const { header, records } = parseCsv(decodeCsvBytes(bytes));
  let index;
  try { index = readHeader(header); } catch (e) { if (e instanceof SheetError) throw new ValidationError(e.message, "file"); throw e; }
  if (records.length === 0) throw new ValidationError("A planilha não tem linhas de produto (só o cabeçalho).", "file");
  const sheet = records.map((r) => parseSheetRow(r.cells, index, r.line));

  const canCost = user.permissions.includes("costs.write");
  const canStock = user.permissions.includes("inventory.write");
  const [categories, brands, site, taxRate, minMargin] = await Promise.all([
    db.category.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }), db.brand.findMany({ select: { id: true, name: true } }),
    db.salesChannel.findUniqueOrThrow({ where: { code: "site" } }), getTaxRatePercent(), getMinMarginPercent()]);
  const fee = await db.channelFeeRule.findFirst({ where: { channelId: site.id, validFrom: { lte: new Date() } }, orderBy: { validFrom: "desc" } });
  const feeOf = (price: number) => (fee ? percentOf(price, Number(fee.feePercent)) + fee.feeFixedCents : 0);
  const names = { cat: new Map(categories.map((c) => [c.id, c.name])), brand: new Map(brands.map((b) => [b.id, b.name])) };
  const byName = <T extends { id: string; name: string }>(list: T[], n: string) => list.filter((x) => x.name.trim().toLowerCase() === n.trim().toLowerCase());

  // agrupa por SKU (linhas sem SKU válido ficam sozinhas, com erro)
  const groups = new Map<string, SheetRow[]>();
  sheet.forEach((r, i) => { const k = r.sku || `#${i}`; groups.set(k, [...(groups.get(k) ?? []), r]); });
  const skus = [...groups.keys()].filter((k) => !k.startsWith("#"));
  const products = await db.product.findMany({ where: { sku: { in: skus } },
    include: { offers: { include: { channelPrices: { where: { channelId: site.id }, include: { tiers: true } } } }, brand: { select: { name: true } } } });
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const gtinsInFile = new Map<string, string>();
  const slugsInFile = new Set<string>();

  const views = new Map<SheetRow, RowView>();
  const plans: SkuPlan[] = [];
  const bigItems: BigItem[] = [];
  const counts: CatalogCounts = { rows: sheet.length, products: 0, newProducts: 0, changedProducts: 0, unchanged: 0, errorRows: 0, warningRows: 0, prices: 0, costs: 0, stock: 0, big: 0 };

  for (const [key, rows] of groups) {
    const first = rows[0];
    for (const r of rows) views.set(r, { sku: r.sku || r.skuTyped, packQty: r.packQty, kind: "igual", changes: [], errors: r.errors.map((e) => `${e.column}: ${e.message}`), warnings: [], costWarnings: [], big: false });
    const skuErrors: string[] = [];
    const v0 = views.get(first)!;
    if (key.startsWith("#") || rows.some((r) => r.errors.length)) { finishWithErrors(rows, views, skuErrors); continue; }
    counts.products += 1;

    // campos do produto: iguais em todas as linhas do SKU (vazio não conta)
    const merged: ProductFields = {};
    for (const f of Object.keys(PRODUCT_FIELD_COLUMN) as (keyof ProductFields)[]) {
      const vals = [...new Set(rows.map((r) => r.product[f]).filter((x) => x !== undefined).map((x) => JSON.stringify(x)))];
      if (vals.length > 1) skuErrors.push(`${PRODUCT_FIELD_COLUMN[f]}: valores diferentes nas linhas ${rows.map((r) => r.line).join(", ")} do mesmo produto.`);
      else if (vals.length === 1) (merged as Record<string, unknown>)[f] = JSON.parse(vals[0]);
    }
    const p = bySku.get(key) ?? null;
    // M2 da revisão do #115: código só com números que o Excel salvou sem os zeros do começo ("00123" → "123") nunca vira produto novo
    if (!p && /^\d+$/.test(key)) {
      // R2: TODOS os candidatos, sem sugerir um só (com "0123" e "00123", sugerir o 1º podia mandar o preço para o produto errado)
      const zeros = (await db.product.findMany({ where: { sku: { endsWith: key } }, select: { sku: true }, orderBy: { sku: "asc" } })).filter((x) => new RegExp(`^0+${key}$`).test(x.sku)).map((x) => x.sku);
      if (zeros.length) { finishWithErrors(rows, views, [`sku: o Excel pode ter tirado os zeros do começo deste código — já existe ${zeros.length === 1 ? "o produto" : "os produtos"} ${zeros.join(", ")}. Confira qual é o certo e escreva o código completo (formate a coluna sku como Texto no Excel).`]); continue; }
    }
    // N3: GTIN do Excel numa linha e GTIN digitado em outra do mesmo produto = valores diferentes (nunca "não mexe" e troca ao mesmo tempo)
    if (merged.gtin && merged.gtinExcel) { skuErrors.push(`gtin: valores diferentes nas linhas ${rows.map((r) => r.line).join(", ")} do mesmo produto.`); delete merged.gtinExcel; }
    // N1: o Excel tira o zero do começo de GTIN com até 12 dígitos (012345678905 → 12345678905) — igual ao atual sem os zeros = não mexe
    if (merged.gtin && p?.gtin && merged.gtin !== p.gtin && p.gtin.endsWith(merged.gtin) && /^0+$/.test(p.gtin.slice(0, p.gtin.length - merged.gtin.length))) {
      views.get(first)!.warnings.push(`gtin: o Excel tirou o zero do começo do código de barras (${merged.gtin}); é o mesmo de hoje, então a loja não mexe nele.`);
      delete merged.gtin;
    }
    if (merged.gtin && ![8, 12, 13, 14].includes(merged.gtin.length)) skuErrors.push("gtin: o código de barras tem 8, 12, 13 ou 14 dígitos. Se o Excel tirou zeros do começo, formate a coluna gtin como Texto e digite de novo.");
    // M2: código de barras que o Excel mostrou como "7,89123E+12" — bate com o atual = não mexe; senão o código se perdeu (erro)
    if (merged.gtinExcel) {
      if (p?.gtin && excelGtinMatches(p.gtin, merged.gtinExcel)) views.get(first)!.warnings.push(`gtin: o Excel mostrou o código de barras como número (${merged.gtinExcel}); é o mesmo de hoje, então a loja não mexe nele.`);
      else skuErrors.push(`gtin: o Excel converteu o código de barras em número (${merged.gtinExcel}) e os últimos dígitos se perderam. Formate a coluna gtin como Texto e digite o código de novo (ou deixe vazio para não mexer).`);
      delete merged.gtinExcel;
    }
    // qtd_por_pacote vazia: produto novo ou sem opção = 1; produto com UMA opção = essa; com várias, o preço precisa dizer de qual (nunca cria opção por engano)
    const defaultPack = !p || p.offers.length === 0 ? 1 : p.offers.length === 1 ? p.offers[0].packQty : null;
    const packs = rows.map((r) => r.packQty ?? (r.priceCents !== undefined ? defaultPack : null));
    rows.forEach((r, i) => { if (r.priceCents !== undefined && packs[i] === null) skuErrors.push(`qtd_por_pacote: o produto tem ${p!.offers.length} opções de venda; diga de qual é o preço da linha ${r.line}.`); });
    const dupPack = packs.filter((x, i) => x !== null && packs.indexOf(x) !== i);
    if (dupPack.length) skuErrors.push(`qtd_por_pacote ${dupPack[0]} aparece em mais de uma linha do mesmo produto.`);

    if (p?.deletedAt) skuErrors.push("este código pertence a um produto excluído; use outro código.");
    // categoria e marca: só as que já existem (D5)
    const resolveRef = (n: string | undefined, list: { id: string; name: string }[], what: string, column: string) => {
      if (n === undefined) return undefined;
      const found = byName(list, n);
      if (found.length === 0) { skuErrors.push(`${column}: “${n}” não existe. Crie em ${what} no painel ou corrija o nome.`); return undefined; }
      if (found.length > 1) { skuErrors.push(`${column}: há mais de uma ${what.toLowerCase().replace(/s$/, "")} com o nome “${n}”.`); return undefined; }
      return found[0].id;
    };
    const categoryId = resolveRef(merged.categoryName, categories, "Categorias", "categoria");
    const brandId = resolveRef(merged.brandName, brands, "Marcas", "marca");
    if (merged.gtin) {
      const other = gtinsInFile.get(merged.gtin);
      if (other && other !== key) skuErrors.push(`gtin: o mesmo código de barras está no produto ${other} desta planilha.`);
      gtinsInFile.set(merged.gtin, key);
      const owner = await db.product.findUnique({ where: { gtin: merged.gtin }, select: { sku: true, deletedAt: true } });
      if (owner && owner.sku !== key) skuErrors.push(owner.deletedAt ? `gtin: ${deletedGtinMessage(merged.gtin)}` : `gtin: este código de barras já é do produto ${owner.sku}.`);
    }
    if (skuErrors.length) { finishWithErrors(rows, views, skuErrors); continue; }

    const plan: SkuPlan = { sku: key, productId: p?.id ?? null, prices: [] };
    const scalar: Partial<Record<ScalarField, unknown>> = {};
    for (const f of SCALAR_FIELDS) if ((merged as Record<string, unknown>)[f] !== undefined) scalar[f] = (merged as Record<string, unknown>)[f];

    let currentCost: number | null = null;
    let kind: "simple" | "bundle" = "simple";
    if (!p) {
      // ---------------- produto NOVO: rascunho (D3), validado pelo mesmo schema do painel
      if (!merged.name) skuErrors.push("nome: obrigatório no produto novo.");
      const input = productInputSchema.safeParse({ sku: key, ...scalar, categoryId: categoryId ?? null, brandId: brandId ?? null });
      if (!input.success) skuErrors.push(...input.error.issues.map((i) => `${String(i.path[0] ?? "")}: ${i.message}`));
      let slug = slugify(merged.name ?? key);
      if (slug.length < 3 || slugsInFile.has(slug) || (await db.product.findUnique({ where: { slug }, select: { id: true } }))) slug = `${slug}-${slugify(key)}`.replace(/^-/, "");
      if (slugsInFile.has(slug) || (await db.product.findUnique({ where: { slug }, select: { id: true } }))) skuErrors.push("nome: já existe um produto com endereço igual; mude um pouco o nome.");
      if (skuErrors.length || !input.success) { finishWithErrors(rows, views, skuErrors); continue; }
      slugsInFile.add(slug);
      const offerPacks = [...new Set(packs.filter((x): x is number => x !== null))].sort((a, b) => a - b);
      const offers = (offerPacks.length ? offerPacks : [1]).map((packQty, i) => ({ label: offerLabel(packQty), packQty, isDefault: i === 0 }));
      plan.create = { input: input.data, slug, offers };
      v0.changes.push({ label: "Produto novo", before: null, after: `${merged.name} — entra como RASCUNHO (não aparece na loja)` });
      for (const f of SCALAR_FIELDS) if (scalar[f] !== undefined && f !== "name") v0.changes.push({ label: FIELD_LABEL[f], before: null, after: fmtField(f, scalar[f], names) ?? "" });
      if (categoryId) v0.changes.push({ label: "Categoria", before: null, after: names.cat.get(categoryId)! });
      if (brandId) v0.changes.push({ label: "Marca", before: null, after: names.brand.get(brandId)! });
      counts.newProducts += 1;
    } else {
      // ---------------- produto EXISTENTE: só o que muda
      kind = p.kind;
      const patch: SkuPlan["patch"] = {};
      const current = p as unknown as Record<string, unknown>;
      for (const f of SCALAR_FIELDS) if (scalar[f] !== undefined && !same(current[f], scalar[f])) patch[f] = { before: current[f] ?? null, after: scalar[f] };
      if (categoryId !== undefined && !same(p.categoryId, categoryId)) patch.categoryId = { before: p.categoryId, after: categoryId };
      if (brandId !== undefined && !same(p.brandId, brandId)) patch.brandId = { before: p.brandId, after: brandId };
      const parsed = productUpdateSchema.safeParse(Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v!.after])));
      if (!parsed.success) skuErrors.push(...parsed.error.issues.map((i) => `${String(i.path[0] ?? "")}: ${i.message}`));
      // produto NA LOJA não recebe texto provisório novo (mesma regra do painel)
      if (p.status === ProductStatus.active) {
        const found = visiblePlaceholders({ name: patch.name?.after as string | undefined, shortDescription: patch.shortDescription?.after as string | undefined,
          warrantyText: patch.warrantyText?.after as string | undefined, brandName: brandId && patch.brandId ? names.brand.get(brandId) : undefined });
        if (found.length) skuErrors.push(`o produto está na loja e o cliente veria o texto provisório: ${placeholderSentence(found)}.`);
      }
      if (Object.keys(patch).length) {
        plan.patch = patch;
        for (const [k, ch] of Object.entries(patch) as [DbField, { before: unknown; after: unknown }][]) v0.changes.push({ label: FIELD_LABEL[k], before: fmtField(k, ch.before, names), after: fmtField(k, ch.after, names) ?? "" });
      }
      currentCost = kind === "bundle" ? await bundleCostAt(p.id) : await costAt(p.id);
      if (first.info.situacao && first.info.situacao.toLowerCase() !== STATUS_CELL[p.status]) v0.warnings.push("situacao é só informação: publicar ou tirar da loja continua na tela do produto.");
    }

    // ---------------- custo de UMA peça (D6): nova vigência; kit tem custo derivado das peças
    if (merged.costCents !== undefined) {
      if (kind === "bundle") skuErrors.push("custo_por_peca: o custo de kit é a soma das peças — informe o custo de cada peça.");
      // permissão só para MUDAR: o papel Estoque baixa a planilha com o custo (que ele vê) e reenvia sem mexer (autorrevisão A3)
      else if (!same(currentCost, merged.costCents) && !canCost) skuErrors.push("custo_por_peca: você não tem permissão para alterar custo.");
      else if (!same(currentCost, merged.costCents)) {
        plan.cost = { before: currentCost, after: merged.costCents };
        const big = isBig(currentCost, merged.costCents);
        v0.changes.push({ label: "Custo por peça", before: currentCost == null ? null : formatBRL(currentCost), after: `${formatBRL(merged.costCents)}${currentCost ? ` (${pct(currentCost, merged.costCents) > 0 ? "+" : ""}${pct(currentCost, merged.costCents)}%)` : ""}`, big, cost: true });
        if (big) { v0.big = true; bigItems.push({ text: `${key}: custo por peça ${formatBRL(currentCost!)} → ${formatBRL(merged.costCents)}`, cost: true }); }
      }
    }
    // ---------------- estoque como CONTAGEM (D4): movimento com a diferença; nunca sobrescreve o saldo
    if (merged.counted !== undefined) {
      const s = p ? await getStock(p.id) : { onHand: 0, reserved: 0, source: "own" as const };
      if (s.source === "from_components") skuErrors.push("estoque_contado: o estoque deste kit vem das peças — conte as peças.");
      else if (merged.counted < s.reserved) skuErrors.push(`estoque_contado: ${merged.counted} é menor que o reservado por pedidos em aberto (${s.reserved}).`);
      else if (merged.counted !== s.onHand && !canStock) skuErrors.push("estoque_contado: você não tem permissão para alterar estoque.");
      else if (merged.counted !== s.onHand) {
        plan.stock = { beforeOnHand: s.onHand, counted: merged.counted };
        // B7 da revisão do #115: queda grande (contou em pacotes em vez de peças?) também pede o "Conferi"
        const drop = s.onHand > 0 && (s.onHand - merged.counted) / s.onHand > BIG_CHANGE_RATIO;
        v0.changes.push({ label: "Estoque (contagem)", before: String(s.onHand), after: `${merged.counted} (${merged.counted - s.onHand > 0 ? "+" : ""}${merged.counted - s.onHand})`, big: drop });
        if (drop) { v0.big = true; bigItems.push({ text: `${key}: estoque ${s.onHand} → ${merged.counted} (queda de mais de 30%). Confira se a contagem é em PEÇAS.` }); }
      }
    }
    if (p && first.info.estoque_atual !== undefined && plan.stock === undefined && merged.counted === undefined) {
      const s = await getStock(p.id);
      if (first.info.estoque_atual.replace(/\./g, "") !== String(s.onHand)) v0.warnings.push("estoque_atual é só informação: para mudar o estoque, preencha estoque_contado com a contagem real.");
    }

    // ---------------- preços por opção de venda (canal site; promoção, atacado e faixas ficam como estão)
    const costPiece = plan.cost?.after ?? currentCost;
    rows.forEach((r, i) => {
      const view = views.get(r)!;
      const pack = packs[i];
      if (r.priceCents === undefined || pack === null) {
        if (r.packQty !== null && p && !p.offers.some((o) => o.packQty === r.packQty)) view.warnings.push(`opção de ${r.packQty} sem preço: nada a fazer (para criar a opção, informe o preço).`);
        return;
      }
      const offer = p?.offers.find((o) => o.packQty === pack) ?? null;
      const cp = offer?.channelPrices[0] ?? null;
      const before = cp?.regularPriceCents ?? null;
      const after = r.priceCents;
      if (before !== after) {
        if (cp) {
          try { validatePriceRules({ regularPriceCents: after, promoPriceCents: cp.promoPriceCents, promoStartsAt: cp.promoStartsAt, promoEndsAt: cp.promoEndsAt, wholesalePriceCents: cp.wholesalePriceCents, wholesaleMinQty: cp.wholesaleMinQty }, offer!); }
          catch (e) { view.errors.push(`preco_site: ${(e as Error).message} — ajuste na tela de preço desta opção.`); return; }
          const tier = cp.tiers.find((t) => t.unitPriceCents >= after);
          if (tier) { view.errors.push(`preco_site: a faixa a partir de ${tier.minQty} (${formatBRL(tier.unitPriceCents)}) ficaria mais cara que o novo preço — ajuste as faixas na tela de preço.`); return; }
          if (!cp.isActive) view.warnings.push("o preço desta opção está desativado e continua desativado.");
        }
        const newOffer = p && !offer ? { label: offerLabel(pack), active: p.status !== ProductStatus.active } : null;
        if (newOffer && !newOffer.active) view.warnings.push("opção nova num produto que está na loja: entra DESATIVADA — ative na tela do produto depois de conferir.");
        plan.prices.push({ packQty: pack, offerId: offer?.id ?? null, channelPriceId: cp?.id ?? null, newOffer, before, after });
        const big = isBig(before, after);
        view.changes.push({ label: `Preço (${offer?.label ?? offerLabel(pack)})`, before: before == null ? null : formatBRL(before), after: `${formatBRL(after)}${before ? ` (${pct(before, after) > 0 ? "+" : ""}${pct(before, after)}%)` : ""}`, big });
        if (big) { view.big = true; bigItems.push({ text: `${key} (${offerLabel(pack)}): preço ${formatBRL(before!)} → ${formatBRL(after)}` }); }
      }
    });
    // abaixo do custo e margem abaixo do mínimo: em toda opção cujo preço OU custo muda (S-7)
    if (costPiece != null) {
      const offersAfter = new Map<number, { price: number; row: SheetRow | null }>();
      for (const o of p?.offers ?? []) if (o.channelPrices[0]) offersAfter.set(o.packQty, { price: o.channelPrices[0].regularPriceCents, row: rows.find((r, i) => packs[i] === o.packQty) ?? null });
      for (const op of plan.prices) offersAfter.set(op.packQty, { price: op.after, row: rows.find((r, i) => packs[i] === op.packQty) ?? null });
      for (const [pack, { price, row }] of offersAfter) {
        if (!plan.cost && !plan.prices.some((x) => x.packQty === pack)) continue;
        const view = views.get(row ?? first)!;
        const costPack = costPiece * pack;
        const margin = (price - costPack - percentOf(price, taxRate) - feeOf(price)) / price;
        // avisos com custo/margem ficam à parte: só quem vê custo os lê (autorrevisão A6)
        if (price < costPack) { view.costWarnings.push(`${offerLabel(pack)}: preço ${formatBRL(price)} ABAIXO do custo (${formatBRL(costPack)}). Confira se o custo é de UMA peça.`); view.big = true; bigItems.push({ text: `${key} (${offerLabel(pack)}): preço abaixo do custo`, cost: true }); }
        else if (margin * 100 < minMargin) { view.costWarnings.push(`${offerLabel(pack)}: margem estimada ${(margin * 100).toFixed(1).replace(".", ",")}% abaixo do mínimo (${minMargin}%).`); view.big = true; bigItems.push({ text: `${key} (${offerLabel(pack)}): margem abaixo do mínimo`, cost: true }); }
      }
    }

    if (skuErrors.length || rows.some((r) => views.get(r)!.errors.length)) { finishWithErrors(rows, views, skuErrors); continue; }
    const hasWork = !!(plan.create || plan.patch || plan.prices.length || plan.cost || plan.stock);
    for (const r of rows) { const v = views.get(r)!; v.kind = plan.create ? "novo" : v.changes.length ? "muda" : "igual"; }
    // B3 da revisão do #115: o aviso "abaixo do custo" usou o custo de agora — a aplicação confere que ele não mudou
    if (plan.prices.length && !plan.cost && p) plan.costSeen = currentCost;
    if (hasWork) {
      plans.push(plan);
      if (!plan.create) counts.changedProducts += 1;
      counts.prices += plan.prices.length; counts.costs += plan.cost ? 1 : 0; counts.stock += plan.stock ? 1 : 0;
    } else counts.unchanged += 1;
  }

  for (const v of views.values()) { if (v.kind === "erro") counts.errorRows += 1; else if (v.warnings.length || v.costWarnings.length) counts.warningRows += 1; }
  counts.big = bigItems.length;
  const summary: CatalogSummary = { version: 1, counts, plans, bigItems };
  const imp = await db.$transaction(async (tx) => {
    const created = await tx.import.create({ data: { kind: "products_csv", fileName: fileName.slice(0, 200), status: "validated", createdById: user.id, summary: summary as never } });
    await tx.importRow.createMany({ data: sheet.map((r) => { const v = views.get(r)!; return {
      importId: created.id, rowNumber: r.line, status: v.kind === "erro" ? "error" as const : v.warnings.length || v.costWarnings.length ? "warning" as const : "ok" as const,
      field: v.errors[0]?.split(":")[0] ?? null, problem: (v.errors.length ? v.errors : v.warnings).join(" · ").slice(0, 2000) || null, suggestion: null,
      resolvedProductId: bySku.get(r.sku)?.id ?? null, aliasUsed: null, payload: v as never }; }) });
    await audit({ actorType: "user", actorId: user.id, action: "import.previewed", entityType: "import", entityId: created.id, after: { kind: "products_csv", fileName, counts } }, tx);
    return created;
  });
  return { importId: imp.id, counts };
}

/** SKU com erro: todas as linhas dele viram erro (nunca meio produto — S-10). */
function finishWithErrors(rows: SheetRow[], views: Map<SheetRow, RowView>, skuErrors: string[]) {
  rows.forEach((r, i) => {
    const v = views.get(r)!;
    if (i === 0) v.errors.push(...skuErrors);
    if (!v.errors.length) v.errors.push("outra linha deste produto tem erro: o produto inteiro fica de fora até corrigir.");
    v.kind = "erro"; v.changes = []; v.big = false;
  });
}

// ------------------------------------------------------------------ aplicar
const stale = (sku: string, what: string) => new ConflictError(`${what} de ${sku} mudou desde a prévia. Nada foi aplicado: envie a planilha de novo para gerar uma prévia nova.`, "status");

/**
 * APLICAÇÃO: UMA transação. Trava a importação (clique duplo / duas abas = uma aplicação), confere status, idade e a confirmação
 * das mudanças grandes, trava os produtos em ordem de id e, para cada valor, confere que o "antes" da prévia ainda é o atual —
 * qualquer diferença para TUDO (S-11). Grava pelos miolos dos serviços (mesmas regras e auditorias do painel).
 */
export async function applyCatalogImport(user: SessionUser, importId: string, opts: { confirmBig?: boolean } = {}) {
  requirePermission(user, "products.write");
  assertImportId(importId);
  await assertEnabled();
  const result = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM imports WHERE id = ${importId}::uuid FOR UPDATE`;
    const imp = await tx.import.findUnique({ where: { id: importId } });
    if (!imp || imp.kind !== "products_csv") throw new NotFoundError("Importação");
    if (imp.status === "applied") throw new ConflictError("Esta planilha já foi aplicada.", "status");
    if (imp.status !== "validated") throw new ConflictError("Esta prévia não pode mais ser aplicada.", "status");
    if (Date.now() - imp.createdAt.getTime() > PREVIEW_MAX_AGE_MS) throw new ConflictError("A prévia tem mais de 24 horas. Envie a planilha de novo para gerar uma prévia nova.", "status");
    const summary = imp.summary as unknown as CatalogSummary;
    if (!summary.plans.length) throw new ValidationError("Nada a aplicar: nenhuma linha muda a loja.", "status");
    if (summary.counts.big > 0 && !opts.confirmBig) throw new ValidationError(`Marque “Conferi…” das ${summary.counts.big} mudança(s) grande(s) antes de aplicar.`, "confirmBig");
    if (summary.plans.some((p) => p.cost)) requirePermission(user, "costs.write");
    if (summary.plans.some((p) => p.stock)) requirePermission(user, "inventory.write");
    await lockProductRows(tx, summary.plans.flatMap((p) => (p.productId ? [p.productId] : [])));
    // B3 + R1 da re-revisão do #115: o custo visto na prévia é conferido para TODAS as linhas ANTES de gravar qualquer uma — senão a
    // própria planilha (custo novo de uma peça) "muda" o custo do kit que usa a peça e a aplicação trava para sempre
    for (const plan of summary.plans) {
      if (plan.costSeen === undefined || !plan.productId) continue;
      const p = await tx.product.findUniqueOrThrow({ where: { id: plan.productId }, select: { id: true, kind: true } });
      if (!same(p.kind === "bundle" ? await bundleCostAt(p.id, new Date(), tx) : await costAt(p.id, new Date(), tx), plan.costSeen)) throw stale(plan.sku, "O custo");
    }
    const site = await tx.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
    const applied: AppliedOp[] = [];
    for (const plan of summary.plans) applied.push(await applyPlan(tx, user, plan, { id: site.id, code: "site" }, imp.id, imp.fileName));
    await tx.import.update({ where: { id: imp.id }, data: { status: "applied", appliedAt: new Date(), summary: { ...summary, applied } as never } });
    const totals = { products: applied.length, created: applied.filter((a) => a.createdProduct).length, prices: applied.reduce((n, a) => n + a.prices.length, 0),
      costs: applied.filter((a) => a.cost).length, stock: applied.filter((a) => a.stock).length };
    await audit({ actorType: "user", actorId: user.id, action: "import.applied", entityType: "import", entityId: imp.id, after: { kind: "products_csv", ...totals, confirmBig: !!opts.confirmBig } }, tx);
    return totals;
  }, { timeout: 120_000, maxWait: 15_000 });
  return { importId, ...result };
}

async function applyPlan(tx: Tx, user: SessionUser, plan: SkuPlan, site: { id: string; code: string }, importId: string, fileName: string): Promise<AppliedOp> {
  const op: AppliedOp = { sku: plan.sku, productId: plan.productId ?? "", createdProduct: false, createdOfferIds: [], fields: undefined, prices: [], cost: null, stock: null };
  let liveStatus: ProductStatus | null = null;   // situação AGORA (sob a trava), não a da prévia — autorrevisão A5
  if (plan.create) {
    if (await tx.product.findUnique({ where: { sku: plan.sku }, select: { id: true } })) throw stale(plan.sku, "O cadastro");
    if (await tx.product.findUnique({ where: { slug: plan.create.slug }, select: { id: true } })) throw stale(plan.sku, "O endereço do produto");
    if (plan.create.input.gtin && (await tx.product.findUnique({ where: { gtin: plan.create.input.gtin }, select: { id: true } }))) throw stale(plan.sku, "O código de barras");
    const created = await createProductTx(tx, user, plan.create.input, plan.create.slug, { offers: plan.create.offers, importId });
    op.productId = created.id; op.createdProduct = true; op.statusAtApply = ProductStatus.draft;
  } else {
    const p = await tx.product.findUnique({ where: { id: plan.productId! } });
    if (!p || p.deletedAt) throw stale(plan.sku, "O produto");
    liveStatus = p.status; op.statusAtApply = p.status;
    const current = p as unknown as Record<string, unknown>;
    if (plan.patch && Object.keys(plan.patch).length) {
      for (const [k, ch] of Object.entries(plan.patch)) if (!same(current[k], ch!.before)) throw stale(plan.sku, FIELD_LABEL[k as DbField]);
      if (plan.patch.gtin?.after && (await tx.product.findFirst({ where: { gtin: plan.patch.gtin.after as string, id: { not: p.id } }, select: { id: true } }))) throw stale(plan.sku, "O código de barras");
      // publicado DEPOIS da prévia: a regra do texto provisório vale de novo, agora (a prévia só conferiu produto que já estava na loja)
      if (p.status === ProductStatus.active) {
        const brandName = plan.patch.brandId?.after ? (await tx.brand.findUnique({ where: { id: plan.patch.brandId.after as string }, select: { name: true } }))?.name : undefined;
        const found = visiblePlaceholders({ name: plan.patch.name?.after as string | undefined, shortDescription: plan.patch.shortDescription?.after as string | undefined,
          warrantyText: plan.patch.warrantyText?.after as string | undefined, brandName });
        if (found.length) throw stale(plan.sku, "A situação (o produto foi publicado e o cliente veria texto provisório)");
      }
      await updateProductTx(tx, user, p.id, Object.fromEntries(Object.entries(plan.patch).map(([k, ch]) => [k, ch!.after])) as ProductUpdate, current, { importId });
      op.fields = plan.patch;
    }
  }
  const productId = op.productId;
  for (const pr of plan.prices) {
    let offer = await tx.productOffer.findFirst({ where: { productId, packQty: pr.packQty } });
    if (!plan.create && !same(offer?.id, pr.offerId)) throw stale(plan.sku, `A opção de ${pr.packQty}`);
    if (!offer) {
      const hasDefault = await tx.productOffer.count({ where: { productId, isDefault: true } });
      offer = await addOfferTx(tx, user, productId, { label: pr.newOffer!.label, packQty: pr.packQty, minQty: 1, qtyStep: 1, isDefault: hasDefault === 0, isActive: pr.newOffer!.active && liveStatus !== ProductStatus.active, needsReview: false }, { importId });
      op.createdOfferIds.push(offer.id);
    }
    const cp = await tx.channelPrice.findFirst({ where: { channelId: site.id, offerId: offer.id }, include: { tiers: true } });
    if (!same(cp?.regularPriceCents, pr.before)) throw stale(plan.sku, `O preço da opção de ${pr.packQty}`);
    const data = { regularPriceCents: pr.after, promoPriceCents: cp?.promoPriceCents ?? null, promoStartsAt: cp?.promoStartsAt ?? null, promoEndsAt: cp?.promoEndsAt ?? null,
      wholesalePriceCents: cp?.wholesalePriceCents ?? null, wholesaleMinQty: cp?.wholesaleMinQty ?? null, isActive: cp?.isActive ?? true, needsReview: false };
    validatePriceRules(data, offer);
    if (cp?.tiers.some((t) => t.unitPriceCents >= pr.after)) throw stale(plan.sku, `As faixas de preço da opção de ${pr.packQty}`);
    const saved = await writeChannelPriceTx(tx, user, { channel: site, offer, data, reason: "import", importId });
    op.prices.push({ channelPriceId: saved.id, before: pr.before, after: pr.after, created: !cp });
  }
  if (plan.cost) {
    if (!same(await costAt(productId, new Date(), tx), plan.cost.before)) throw stale(plan.sku, "O custo");
    const c = await setProductCostTx(tx, user, { productId, unitCostCents: plan.cost.after, validFrom: new Date(), note: `Planilha ${fileName}`.slice(0, 500), source: "spreadsheet", importId });
    op.cost = { before: plan.cost.before, after: plan.cost.after, costId: c.id };
  }
  if (plan.stock) {
    if ((await getStock(productId, tx)).onHand !== plan.stock.beforeOnHand) throw stale(plan.sku, "O estoque");
    const r = await recordInventoryCountTx(tx, user, { productId, counted: plan.stock.counted, note: `Contagem pela planilha ${fileName}`.slice(0, 500), importId });
    if (r.movementId) op.stock = { movementId: r.movementId, delta: r.delta };
  }
  return op;
}

// ------------------------------------------------------------------ desfazer
/**
 * DESFAZER: compensa, não apaga histórico. Preço volta ao anterior (preço criado é desativado); custo ganha vigência nova com o
 * valor anterior (ou a vigência importada é fechada, se antes não havia custo); estoque recebe o movimento inverso; campos voltam;
 * opção criada é desativada; produto criado é ARQUIVADO (se ainda for rascunho). O que mudou DEPOIS da importação não é tocado:
 * vai para a lista "não desfeito" do relatório. Uma transação, importação travada.
 */
export async function rollbackCatalogImport(user: SessionUser, importId: string) {
  requirePermission(user, "products.write");
  assertImportId(importId);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM imports WHERE id = ${importId}::uuid FOR UPDATE`;
    const imp = await tx.import.findUnique({ where: { id: importId } });
    if (!imp || imp.kind !== "products_csv") throw new NotFoundError("Importação");
    if (imp.status !== "applied") throw new ConflictError("Só uma planilha aplicada pode ser desfeita.", "status");
    const summary = imp.summary as unknown as CatalogSummary;
    const applied = summary.applied ?? [];
    if (applied.some((a) => a.cost)) requirePermission(user, "costs.write");
    if (applied.some((a) => a.stock)) requirePermission(user, "inventory.write");
    await lockProductRows(tx, applied.map((a) => a.productId));
    const site = await tx.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
    const note = `Desfeito: planilha ${imp.fileName}`.slice(0, 500);
    const done: string[] = []; const skipped: string[] = [];
    for (const op of [...applied].reverse()) {
      // M1 da revisão do #115: tudo é conferido ANTES de mexer. Produto criado pela planilha que já saiu do rascunho (publicado,
      // arquivado…) não é tocado: tirar preço, estoque ou custo de um produto que o dono publicou passaria por cima do que ele fez
      const prod = await tx.product.findUniqueOrThrow({ where: { id: op.productId }, select: { status: true, deletedAt: true } });
      // R-227: produto excluído fica como está; o resto da planilha é desfeito
      if (prod.deletedAt) { skipped.push(`${op.sku}: o produto foi excluído — nada foi desfeito nele.`); continue; }
      if (op.createdProduct && prod.status !== ProductStatus.draft) {
        skipped.push(`${op.sku}: o produto novo já foi publicado ou mudou de situação — nada foi desfeito nele (preço, custo e estoque ficam como estão); arquive na tela do produto, se quiser.`);
        continue;
      }
      // opção criada pela planilha que hoje está ATIVA num produto fora do rascunho (o dono ativou, ou publicou o produto): fica, com o preço
      const keptOffers = new Set<string>();
      for (const offerId of op.createdOfferIds) {
        const o = await tx.productOffer.findUnique({ where: { id: offerId }, select: { id: true, isActive: true, packQty: true } });
        if (o?.isActive && prod.status !== ProductStatus.draft) {
          keptOffers.add(o.id);
          skipped.push(`${op.sku}: a opção de ${o.packQty} criada pela planilha foi ativada (ou o produto publicado) e está na loja — ficou como está, com o preço.`);
        }
      }
      if (op.stock) {
        const s = await getStock(op.productId, tx);
        const after = s.onHand - op.stock.delta;
        const mv = await tx.inventoryMovement.findUniqueOrThrow({ where: { id: op.stock.movementId } });
        // autorrevisão (A1): contagem ou ajuste DEPOIS da planilha é a verdade da prateleira — desfazer a diferença antiga inventaria peças
        // B1 da revisão do #115: a hora gravada no movimento é a do INÍCIO da transação (DEFAULT now()); uma contagem do painel que esperou a
        // trava da planilha fica com hora anterior ao movimento dela — por isso a referência é a PRÉVIA (antes dela, o "Aplicar" já recusaria)
        const recount = await tx.inventoryMovement.findFirst({ where: { productId: op.productId, id: { not: mv.id }, createdAt: { gte: imp.createdAt }, type: { in: ["inventory_count", "adjustment"] } }, select: { id: true } });
        if (recount) skipped.push(`${op.sku}: estoque contado de novo depois da planilha — confira na tela de Estoque.`);
        else if (after < 0 || after < s.reserved) skipped.push(`${op.sku}: estoque já usado por pedidos — ajuste na tela de Estoque.`);
        else { await reverseMovementTx(tx, user, mv, note); done.push(`${op.sku}: estoque`); }
      }
      if (op.cost) {
        const current = await tx.productCost.findFirst({ where: { productId: op.productId, validTo: null }, orderBy: { validFrom: "desc" } });
        if (current?.id !== op.cost.costId) skipped.push(`${op.sku}: custo mudou depois da planilha.`);
        else if (op.cost.before != null) { await setProductCostTx(tx, user, { productId: op.productId, unitCostCents: op.cost.before, validFrom: new Date(), note, source: "spreadsheet", importId }); done.push(`${op.sku}: custo`); }
        else {
          await tx.productCost.update({ where: { id: current.id }, data: { validTo: new Date() } });
          await audit({ actorType: "user", actorId: user.id, action: "product.cost.closed", entityType: "product", entityId: op.productId, before: { unitCostCents: current.unitCostCents }, after: { validTo: new Date(), importId } }, tx);
          done.push(`${op.sku}: custo`);
        }
      }
      for (const pr of [...op.prices].reverse()) {
        const cp = await tx.channelPrice.findUnique({ where: { id: pr.channelPriceId }, include: { offer: true, tiers: true } });
        if (cp && keptOffers.has(cp.offerId ?? "")) continue;   // a opção ficou (aviso acima)
        if (!cp || !cp.offer || cp.regularPriceCents !== pr.after) { skipped.push(`${op.sku}: preço mudou depois da planilha.`); continue; }
        // R4: preço que a planilha CRIOU num rascunho que o dono publicou depois — desativá-lo tiraria o produto de venda: fica
        if (pr.created && op.statusAtApply === ProductStatus.draft && prod.status !== ProductStatus.draft) {
          skipped.push(`${op.sku}: o preço da opção de ${cp.offer.packQty} foi criado pela planilha e o produto foi publicado depois — ficou como está.`);
          continue;
        }
        const regular = pr.created ? pr.after : pr.before!;
        const data = { regularPriceCents: regular, promoPriceCents: cp.promoPriceCents, promoStartsAt: cp.promoStartsAt, promoEndsAt: cp.promoEndsAt,
          wholesalePriceCents: cp.wholesalePriceCents, wholesaleMinQty: cp.wholesaleMinQty, isActive: pr.created ? false : cp.isActive, needsReview: false };
        try { validatePriceRules(data, cp.offer); } catch { skipped.push(`${op.sku}: o preço anterior conflita com promoção ou atacado atual — ajuste na tela de preço.`); continue; }
        if (!pr.created && cp.tiers.some((t) => t.unitPriceCents >= regular)) { skipped.push(`${op.sku}: o preço anterior conflita com as faixas atuais — ajuste na tela de preço.`); continue; }
        await writeChannelPriceTx(tx, user, { channel: { id: site.id, code: "site" }, offer: cp.offer, data, reason: "import", importId });
        done.push(`${op.sku}: preço`);
      }
      for (const offerId of op.createdOfferIds) {
        const o = await tx.productOffer.findUnique({ where: { id: offerId } });
        if (o?.isActive && !keptOffers.has(o.id)) await updateOfferTx(tx, user, o, { isActive: false }, { importId });
      }
      if (op.fields) {
        const p = await tx.product.findUniqueOrThrow({ where: { id: op.productId } });
        const current = p as unknown as Record<string, unknown>;
        const back: Record<string, unknown> = {};
        // autorrevisão (A4): produto NA LOJA não volta a ter texto provisório nem perde dado que a publicação exige
        const live = p.status === ProductStatus.active;
        const unsafeOnStore = async (k: string, v: unknown) => {
          if (!live) return false;
          if (REQUIRED_ON_STORE.includes(k) && (v === null || v === undefined || v === "")) return true;
          if (k === "brandId" && v) return visiblePlaceholders({ brandName: (await tx.brand.findUnique({ where: { id: String(v) }, select: { name: true } }))?.name }).length > 0;
          return ["name", "shortDescription", "warrantyText"].includes(k) && visiblePlaceholders({ [k]: v as string }).length > 0;
        };
        let gtinOwner: { sku: string } | null = null;
        for (const [k, ch] of Object.entries(op.fields)) {
          if (!same(current[k], ch!.after)) skipped.push(`${op.sku}: ${FIELD_LABEL[k as DbField].toLowerCase()} mudou depois da planilha.`);
          else if (k === "gtin" && ch!.before && (gtinOwner = await tx.product.findFirst({ where: { gtin: String(ch!.before), id: { not: p.id } }, select: { sku: true } })))
            skipped.push(`${op.sku}: código de barras não voltou — hoje ele é do produto ${gtinOwner.sku}.`);
          else if (await unsafeOnStore(k, ch!.before)) skipped.push(`${op.sku}: ${FIELD_LABEL[k as DbField].toLowerCase()} não voltou — o produto está na loja e ficaria com texto provisório ou sem dado obrigatório.`);
          else back[k] = ch!.before;
        }
        if (Object.keys(back).length) { await updateProductTx(tx, user, p.id, back as ProductUpdate, current, { importId }); done.push(`${op.sku}: dados do produto`); }
      }
      if (op.createdProduct) { await setProductStatusTx(tx, user, op.productId, prod.status, ProductStatus.archived, { importId }); done.push(`${op.sku}: produto novo arquivado`); }   // ainda rascunho (conferido acima)
    }
    await tx.import.update({ where: { id: importId }, data: { status: "rolled_back", rolledBackAt: new Date(), summary: { ...summary, rollback: { done, skipped } } as never } });
    await audit({ actorType: "user", actorId: user.id, action: "import.rolled_back", entityType: "import", entityId: importId, after: { kind: "products_csv", done: done.length, skipped: skipped.length } }, tx);
    return { done, skipped };
  }, { timeout: 120_000, maxWait: 15_000 });
}

// ------------------------------------------------------------------ relatório e lista
/** Relatório de uma planilha: contagens, linhas (com o "antes → depois") e, se aplicada/desfeita, o resultado. Custo só para quem vê custo. */
export async function getCatalogImportReport(user: SessionUser, importId: string) {
  requirePermission(user, "products.write");
  assertImportId(importId);
  const imp = await db.import.findUnique({ where: { id: importId }, include: { rows: { orderBy: { rowNumber: "asc" } } } });
  if (!imp || imp.kind !== "products_csv") throw new NotFoundError("Importação");
  const canCost = user.permissions.includes("costs.read");
  const summary = imp.summary as unknown as CatalogSummary | null;
  const big = (summary?.bigItems ?? []).map((b) => (typeof b === "string" ? { text: b, cost: /custo|margem/.test(b) || undefined } : b));
  const expired = imp.status === "validated" && Date.now() - imp.createdAt.getTime() > PREVIEW_MAX_AGE_MS;
  return {
    id: imp.id, fileName: imp.fileName, status: imp.status, createdAt: imp.createdAt, appliedAt: imp.appliedAt, rolledBackAt: imp.rolledBackAt, expired,
    counts: summary?.counts ?? null, bigItems: big.filter((b) => canCost || !b.cost).map((b) => b.text), hiddenBig: canCost ? 0 : big.filter((b) => b.cost).length,
    applied: (summary?.applied ?? []).map((a) => ({ sku: a.sku, productId: a.productId, createdProduct: a.createdProduct })), rollback: summary?.rollback ?? null,
    rows: imp.rows.map((r) => { const v = r.payload as unknown as RowView;
      return { line: r.rowNumber, status: r.status, sku: v.sku, packQty: v.packQty, kind: v.kind, errors: v.errors, warnings: canCost ? [...v.warnings, ...(v.costWarnings ?? [])] : v.warnings, big: v.big,
        productId: r.resolvedProductId, changes: canCost ? v.changes : v.changes.filter((c) => !c.cost) }; }),
  };
}

export async function listCatalogImports(user: SessionUser, take = 20) {
  requirePermission(user, "products.write");
  const rows = await db.import.findMany({ where: { kind: "products_csv" }, orderBy: { createdAt: "desc" }, take });
  return rows.map((i) => ({ id: i.id, fileName: i.fileName, status: i.status, createdAt: i.createdAt, appliedAt: i.appliedAt, counts: (i.summary as unknown as CatalogSummary | null)?.counts ?? null }));
}

export { EXAMPLE_SKU };

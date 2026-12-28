/**
 * IMPORTAÇÃO — Etapa 18.
 * Fluxo: arquivo/linhas → validação (prévia, nada persistido no domínio) → confirmação → aplicação transacional → relatório.
 * R-229 (docs/03-funcionalidades/IMPORTAR_VENDAS_ML.md): a prévia é RECALCULADA no servidor a cada abertura e de novo ao aplicar (uma
 * só função, `evaluate`); se o resultado mudou desde o que o dono viu, nada é gravado.
 * Regras:
 *  - idempotente: `channel_orders (channel_id, external_order_id)` é único; reimportar não duplica;
 *  - SKU externo NUNCA vira SKU canônico: resolução só por `product_aliases` com status `resolved`;
 *  - sem correspondência segura → linha `error`/`warning` com `NEEDS_REVIEW`, nunca correspondência inventada;
 *  - valores financeiros entram como vieram (frete do ML pode ser negativo); custo é o **vigente na data**
 *    (`saleUnitCostAt`: kit = soma dos componentes, a mesma regra do site — R-129), nunca recalculado aqui; lucro/margem
 *    continuam derivados pelas views da Etapa 17;
 *  - estoque das listagens históricas (9995, 9999, 10000…) é dado externo e NUNCA vira estoque físico;
 *  - nenhuma escrita no Mercado Livre: esta etapa só lê arquivo/fonte e grava no banco;
 *  - RBAC `integrations.write` + auditoria em prévia, aplicação e rollback.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { saleUnitCostAt } from "@/modules/costs/costs.service";
import { fromDecimal, toDecimal } from "@/lib/money";
import { parseCsv } from "@/lib/csv";
import { CODE_MAX, declaredSize, identifyCode, sizedCode, type CodeReason, type Size } from "./ml-sales-rules";
import { assertProductsAlive, deletedProductIds } from "@/modules/products/live-product";

export const NEEDS_REVIEW = "NEEDS_REVIEW" as const;

/** Linha bruta da planilha/exportação do ML (mesmo layout da aba `Vendas`). */
export const salesRowSchema = z.object({
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Data deve estar em AAAA-MM-DD"),
  line: z.string().trim().min(3, "Número do pedido ausente"),
  /** Pode vir vazio quando há título: aí o identificador é o título (ml-sales-rules). */
  sku: z.string().trim().default(""),
  /** Título do anúncio (relatório .xlsx; coluna opcional no CSV). */
  title: z.string().trim().max(600).optional(),
  /** Variação do anúncio (relatório .xlsx; coluna opcional no CSV): pode dizer o tamanho do pacote. */
  variation: z.string().trim().max(600).optional(),
  /** R-163: o OUTRO número da mesma venda, quando a origem sabe (planilha: nº do pedido dentro do pacote; API: nº do pacote). */
  ref: z.string().trim().max(40).optional(),
  qty: z.coerce.number().int().positive("Quantidade inválida"),
  unitPrice: z.coerce.number().nonnegative("Preço inválido"),
  fee: z.coerce.number().default(0),
  /** Frete do ML pode ser NEGATIVO (subsídio) — sem validação >= 0. */
  shipping: z.coerce.number().default(0),
  tax: z.coerce.number().default(0).optional(),
}).refine((r) => !!identifyCode(r.sku, r.title).code, { message: "Identificador do produto ausente", path: ["sku"] });
export type SalesRow = z.input<typeof salesRowSchema>;
type ParsedRow = z.output<typeof salesRowSchema>;

export type RowIssue = { rowNumber: number; status: "ok" | "warning" | "error"; field?: string; problem?: string; suggestion?: string; aliasUsed?: string | null; resolvedProductId?: string | null; payload: SalesRow };
export type PreviewResult = {
  importId: string; status: "validated" | "failed";
  counts: { rows: number; ok: number; warnings: number; errors: number; ordersNew: number; ordersDuplicated: number; itemsWithoutCost: number };
  orders: { externalOrderId: string; lines: number; grossCents: number; duplicated: boolean }[];
  issues: RowIssue[];
};

/** Nº do pedido base: `2000014989927267-A` e `-B` pertencem ao mesmo pedido do Mercado Livre. */
export function baseOrderId(line: string) { return line.trim().replace(/-[A-Za-z]$/, ""); }

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
type Client = typeof db | Tx;

/** `resolved` entra; os outros esperam uma escolha humana. `needs-offer`: vínculo sem opção de venda em produto vendido em pacote. */
export type CodeState = "resolved" | "unknown" | "pending" | "needs-offer";
type Resolved = { state: CodeState; note?: string; /** R-227: aviso que a tela mostra */ warning?: string; aliasUsed: string | null; productId: string | null; productName?: string; productKind?: "simple" | "bundle"; offerId: string | null; offerLabel?: string; packQty: number };

const DELETED_CODE_WARNING = "Este código era de um produto excluído. Escolha outro produto.";
/** O identificador sem o tamanho declarado ("SKU · 100 un" → "SKU"), em maiúsculas como o SKU do cadastro. */
const baseSku = (code: string) => code.split(" · ")[0]!.trim().toUpperCase();

/** Resolve os identificadores SOMENTE por alias resolvido. Nunca cria produto, nunca adivinha, nunca assume o tamanho do pacote. */
async function resolveCodes(codes: string[], client: Client): Promise<Map<string, Resolved>> {
  const aliases = await client.productAlias.findMany({ where: { alias: { in: codes } }, include: { offer: true,
    product: { select: { id: true, name: true, kind: true, deletedAt: true, offers: { select: { packQty: true } } } } } });
  const byAlias = new Map(aliases.map((a) => [a.alias, a]));
  // R-227: código sem ligação que é o SKU de um produto excluído (a exclusão tira as ligações)
  const mortos = new Set((await client.product.findMany({ where: { sku: { in: codes.map(baseSku) }, deletedAt: { not: null } }, select: { sku: true } })).map((p) => p.sku));
  const excluido = { note: DELETED_CODE_WARNING, warning: DELETED_CODE_WARNING };
  return new Map(codes.map((code): [string, Resolved] => {
    const a = byAlias.get(code);
    const none = { productId: null, offerId: null, packQty: 1 };
    if (!a) return [code, { ...none, state: "unknown", aliasUsed: null, note: "Nenhum alias cadastrado para este identificador.", ...(mortos.has(baseSku(code)) ? excluido : {}) }];
    const p = a.product && !a.product.deletedAt ? a.product : null;
    const known = { productId: p?.id ?? null, productName: p?.name, productKind: p?.kind, aliasUsed: a.alias };
    if (a.product?.deletedAt) return [code, { ...none, ...known, state: "unknown", ...excluido }];
    if (a.status !== "resolved") return [code, { ...none, ...known, state: "pending", note: `Alias existe, mas está "${a.status}" — precisa de confirmação humana.` }];
    if (!p) return [code, { ...none, ...known, state: "unknown", note: "Alias sem produto válido." }];
    const offer = a.offer && a.offer.productId === p.id ? a.offer : null;
    if (!offer && p.offers.some((o) => o.packQty > 1)) return [code, { ...none, ...known, state: "needs-offer", note: "Falta escolher a opção de venda: este produto é vendido em pacote." }];
    return [code, { ...known, state: "resolved", offerId: offer?.id ?? null, offerLabel: offer?.label, packQty: offer?.packQty ?? 1 }];
  }));
}

type Line = { rowNumber: number; payload: SalesRow; orderKey: string; row?: ParsedRow; code: string; reason: CodeReason; size?: Size; alias?: Resolved; cost: number | null; todayCost: number | null; field?: string; problem?: string };
export type OrderState = "ready" | "link" | "invalid" | "duplicated";
type EvaluatedOrder = { externalOrderId: string; date: string; lines: Line[]; grossCents: number; state: OrderState };

/**
 * r263 A-1: o mesmo SKU (ou título) aparece em anúncios de tamanhos diferentes; uma ligação só gravaria 1.000 unidades como 100. O tamanho
 * declarado entra no identificador sempre que o vínculo do código não for daquele tamanho — no mesmo arquivo ou em outro. Troca
 * `l.code` nas linhas e devolve os vínculos dos códigos finais.
 */
async function assignSizedCodes(lines: Line[], client: Client): Promise<Map<string, Resolved>> {
  const valid = lines.filter((l) => l.row);
  const sizes = new Map<string, Set<Size>>();
  for (const l of valid) { l.size = declaredSize(l.row!.variation, l.row!.title); sizes.set(l.code, (sizes.get(l.code) ?? new Set()).add(l.size)); }
  const known = await resolveCodes([...new Set(valid.flatMap((l) => [l.code, sizedCode(l.code, l.size!)]))], client);
  for (const l of valid) {
    const size = l.size!; const sized = sizedCode(l.code, size); const base = known.get(l.code)!;
    const mixed = sizes.get(l.code)!.size > 1;
    const split = size === "?" ? true
      : size === null ? mixed || !!known.get(sized)!.aliasUsed                         // M-5: o que a pessoa confirmou vale em qualquer arquivo
      : known.get(sized)!.aliasUsed ? true                                            // este tamanho já tem ligação própria
      : base.state === "resolved" ? base.packQty !== size                             // a ligação do código é de outro tamanho
      : base.state === "needs-offer" ? false : mixed;
    if (split) l.code = sized;
  }
  return known;
}

/**
 * A ÚNICA conta da prévia e da aplicação: lê as linhas como vieram e o banco como está AGORA. Não grava nada.
 */
async function evaluate(rawRows: unknown[], channelId: string, client: Client, now = new Date()) {
  const lines: Line[] = rawRows.map((raw, i) => {
    const payload = raw as SalesRow;
    const parsed = salesRowSchema.safeParse(raw);
    const orderKey = baseOrderId(String(payload?.line ?? ""));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { rowNumber: i + 1, payload, orderKey, code: "", reason: null, cost: null, todayCost: null, field: String(issue.path[0] ?? ""), problem: issue.message };
    }
    return { rowNumber: i + 1, payload: parsed.data as SalesRow, orderKey, row: parsed.data, cost: null, todayCost: null, ...identifyCode(parsed.data.sku, parsed.data.title) };
  });
  const resolved = await assignSizedCodes(lines, client);

  const costs = new Map<string, number | null>();                     // uma consulta por produto e data
  const costOf = async (productId: string, kind: "simple" | "bundle", date: string | null) => {   // null = hoje
    const k = `${productId}|${date ?? "hoje"}`;
    if (!costs.has(k)) costs.set(k, await saleUnitCostAt({ id: productId, kind }, date ? new Date(`${date}T12:00:00-03:00`) : now, client));
    return costs.get(k)!;
  };
  for (const l of lines) {
    if (!l.row) continue;
    l.alias = resolved.get(l.code)!;
    if (l.alias.state !== "resolved") continue;
    l.cost = await costOf(l.alias.productId!, l.alias.productKind!, l.row.date);
    if (l.cost === null) l.todayCost = await costOf(l.alias.productId!, l.alias.productKind!, null);
  }

  const groups = new Map<string, Line[]>();
  for (const l of lines) if (l.orderKey) groups.set(l.orderKey, [...(groups.get(l.orderKey) ?? []), l]);
  const refs = new Map([...groups].map(([key, ls]) => [key, [...new Set(ls.flatMap((l) => (l.row?.ref ? [l.row.ref] : [])))]]));
  const registered = await registeredOrders(refs, channelId, client);
  const orders: EvaluatedOrder[] = [...groups].map(([externalOrderId, ls]) => ({
    externalOrderId, lines: ls, date: ls.find((l) => l.row)?.row!.date ?? "",
    grossCents: ls.reduce((s, l) => s + (l.row && l.alias?.state === "resolved" ? fromDecimal(l.row.unitPrice) * l.row.qty : 0), 0),
    state: registered.has(externalOrderId) ? "duplicated" : ls.some((l) => !l.row) ? "invalid" : ls.some((l) => l.alias!.state !== "resolved") ? "link" : "ready",
  }));

  const fingerprint = createHash("sha256").update(JSON.stringify(orders.filter((o) => o.state === "ready")
    .sort((a, b) => a.externalOrderId.localeCompare(b.externalOrderId))
    .map((o) => [o.externalOrderId, o.lines.map((l) => [l.row!.date, l.code, l.alias!.productId, l.alias!.offerId, l.alias!.packQty, l.row!.qty, l.row!.unitPrice, l.row!.fee, l.row!.shipping, l.row!.tax, l.cost, l.todayCost])]))).digest("hex");

  const issues: RowIssue[] = lines.map((l): RowIssue => {
    const base = { rowNumber: l.rowNumber, payload: l.payload };
    if (!l.row) return { ...base, status: "error", field: l.field, problem: l.problem, suggestion: "Corrija a linha na origem e reimporte." };
    const a = l.alias!;
    if (a.state !== "resolved") return { ...base, status: "error", field: "sku", problem: `${a.note} (${NEEDS_REVIEW})`, aliasUsed: a.aliasUsed,
      suggestion: a.state === "unknown" ? "Cadastre o produto (se ainda não existe) e ligue este código a ele na prévia." : "Confirme o produto e a opção de venda na prévia." };
    return { ...base, status: l.cost === null ? "warning" : "ok", field: l.cost === null ? "cost" : undefined,
      problem: l.cost === null ? `Produto sem custo vigente em ${l.row.date} — lucro e margem ficarão indisponíveis (${NEEDS_REVIEW}).` : undefined,
      suggestion: l.cost === null ? "Cadastre o custo em Custos; a importação segue sem inventar valor." : undefined,
      aliasUsed: a.aliasUsed, resolvedProductId: a.productId };
  });
  const counts: PreviewResult["counts"] = { rows: rawRows.length, ok: issues.filter((i) => i.status === "ok").length, warnings: issues.filter((i) => i.status === "warning").length,
    errors: issues.filter((i) => i.status === "error").length, ordersNew: orders.filter((o) => o.state === "ready").length,
    ordersDuplicated: orders.filter((o) => o.state === "duplicated").length, itemsWithoutCost: issues.filter((i) => i.status === "warning").length };
  // custo das vendas antigas: itens que entrariam sem custo na data mas têm custo hoje; e produtos sem custo nenhum (a prévia diz quais)
  const readyLines = orders.filter((o) => o.state === "ready").flatMap((o) => o.lines);
  const oldCostItems = readyLines.filter((l) => l.cost === null && l.todayCost !== null).length;
  const noCostProducts = [...new Set(readyLines.filter((l) => l.alias?.state === "resolved" && l.cost === null && l.todayCost === null).map((l) => l.alias!.productName!))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  return { lines, orders, issues, counts, fingerprint, oldCostItems, noCostProducts,
    summaryOrders: orders.map((o) => ({ externalOrderId: o.externalOrderId, lines: o.lines.length, grossCents: o.grossCents, duplicated: o.state === "duplicated" })) };
}

/**
 * Quais vendas já estão no Financeiro. R-163: a planilha numera pelo PACOTE e a API pelo PEDIDO; a mesma venda é reconhecida pelo
 * número dela, pelo outro número que a origem informou (`ref`) ou pelo que o espelho da API (`marketplace_orders`) sabe.
 * Venda numerada pelo PACOTE com parte dele já registrada conta como já importada (nunca soma duas vezes). Já dois PEDIDOS do mesmo
 * pacote são vendas diferentes: o pacote citado só como `ref` não traz os pedidos irmãos.
 */
async function registeredOrders(orders: Map<string, string[]>, channelId: string, client: Client): Promise<Set<string>> {
  const numbers = [...new Set([...orders.keys(), ...[...orders.values()].flat()])];
  const mirror = await client.marketplaceOrder.findMany({ where: { channelId, OR: [{ externalOrderId: { in: numbers } }, { packId: { in: numbers } }] }, select: { externalOrderId: true, packId: true, channelOrderId: true } });
  const aliasesOf = new Map([...orders].map(([key, refs]) => {
    const own = [key, ...refs];
    const linked = mirror.filter((m) => own.includes(m.externalOrderId) || m.packId === key);
    return [key, { numbers: [...own, ...linked.flatMap((m) => (m.packId ? [m.externalOrderId, m.packId] : [m.externalOrderId]))], linked: linked.some((m) => m.channelOrderId !== null) }];
  }));
  const found = await client.channelOrder.findMany({ where: { channelId, externalOrderId: { in: [...aliasesOf.values()].flatMap((a) => a.numbers) } }, select: { externalOrderId: true } });
  const inBooks = new Set(found.map((o) => o.externalOrderId));
  return new Set([...aliasesOf].filter(([, a]) => a.linked || a.numbers.some((n) => inBooks.has(n))).map(([key]) => key));
}

const rowData = (importId: string, issues: RowIssue[]) => issues.map((r) => ({ importId, rowNumber: r.rowNumber, status: r.status, field: r.field ?? null, problem: r.problem ?? null, suggestion: r.suggestion ?? null, resolvedProductId: r.resolvedProductId ?? null, aliasUsed: r.aliasUsed ?? null, payload: r.payload as never }));

/** Venda que o leitor do relatório deixou de fora (cancelada, devolvida…): só para mostrar na prévia. Nenhum dado do comprador. */
export type ExcludedSale = { sale: string; date: string; reason: string; group: "cancelada" | "mediacao" | "pendente" | "conta"; title: string; /** pacote: os números dos pedidos */ refs?: string[] };
type StoredSummary = { counts?: PreviewResult["counts"]; orders?: unknown; fingerprint?: string; excluded?: ExcludedSale[]; created?: unknown; skipped?: unknown };

/**
 * PRÉVIA: valida tudo e grava apenas `imports` + `import_rows` (registro da execução).
 * Nenhum pedido, item, produto, custo ou estoque é criado nesta fase.
 */
export async function previewMercadoLivreSales(user: SessionUser, fileName: string, rawRows: unknown[], opts: { excluded?: ExcludedSale[] } = {}): Promise<PreviewResult> {
  requirePermission(user, "integrations.write");
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const imp = await db.import.create({ data: { kind: "ml_sales", fileName, status: "validating", createdById: user.id } });
  const ev = await evaluate(rawRows, channel.id, db);
  await db.importRow.createMany({ data: rowData(imp.id, ev.issues) });
  const status: "validated" | "failed" = ev.counts.rows === 0 && !opts.excluded?.length ? "failed" : "validated";
  await db.import.update({ where: { id: imp.id }, data: { status, summary: { counts: ev.counts, orders: ev.summaryOrders, fingerprint: ev.fingerprint, excluded: opts.excluded ?? [] } as never } });
  await audit({ actorType: "user", actorId: user.id, action: "import.previewed", entityType: "import", entityId: imp.id, after: { kind: "ml_sales", fileName, counts: ev.counts } });
  return { importId: imp.id, status, counts: ev.counts, orders: ev.summaryOrders, issues: ev.issues };
}

async function openImport(importId: string) {
  const imp = await db.import.findUnique({ where: { id: importId }, include: { rows: { orderBy: { rowNumber: "asc" } } } });
  if (!imp) throw new NotFoundError("Importação");
  if (imp.kind !== "ml_sales") throw new ValidationError("Importação de outro tipo.", "kind");
  if (imp.status === "applied") throw new ConflictError("Esta importação já foi aplicada.", "status");
  if (imp.status !== "validated") throw new ConflictError("Gere e valide a prévia antes de aplicar.", "status");
  return imp;
}

export type CodeGroup = { /** R-227 */ warning: string | null; code: string; reason: CodeReason; sku: string; title: string; /** todos os anúncios (título e variação) deste código */ titles: string[]; size: Size; sizeWarning: string | null; state: CodeState; productId: string | null; productName: string | null; offerId: string | null; offerLabel: string | null; packQty: number; orders: number };

/** A tela da prévia, calculada AGORA (vínculos, custos e vendas já registradas como estão). */
export async function getSalesPreview(user: SessionUser, importId: string) {
  requirePermission(user, "integrations.write");
  const imp = await openImport(importId);
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const ev = await evaluate(imp.rows.map((r) => r.payload), channel.id, db);
  const excluded = (imp.summary as StoredSummary | null)?.excluded ?? [];
  const groups = new Map<string, CodeGroup & { keys: Set<string> }>();
  for (const o of ev.orders) {
    if (o.state === "duplicated") continue;
    for (const l of o.lines) {
      if (!l.row) continue;
      const a = l.alias!;
      const size = l.size ?? null;
      const n = (v: number) => v.toLocaleString("pt-BR");
      const sizeWarning = a.state === "resolved" && typeof size === "number" && size !== a.packQty ? `O anúncio fala em ${n(size)} e a ligação é de ${n(a.packQty)}: confira.`
        : size === "?" ? "O anúncio fala em mais de um tamanho: escolha a opção certa." : null;
      const g = groups.get(l.code) ?? { warning: a.warning ?? null, code: l.code, reason: l.reason, sku: l.row.sku, title: l.row.title ?? "", titles: [], size, sizeWarning, state: a.state, productId: a.productId,
        productName: a.productName ?? null, offerId: a.offerId, offerLabel: a.offerLabel ?? null, packQty: a.packQty, orders: 0, keys: new Set<string>() };
      const ad = [l.row.title, l.row.variation].filter(Boolean).join(" — ");
      if (ad && !g.titles.includes(ad)) g.titles.push(ad);
      g.keys.add(o.externalOrderId); groups.set(l.code, g);
    }
  }
  // r263 M-2: venda importada e depois devolvida continua no lucro. Só AVISA: nada é apagado sozinho.
  const returned = new Map(excluded.filter((x) => x.group === "cancelada").map((x) => [x.sale, x.refs ?? []]));
  const returnedInBooks = returned.size ? [...await registeredOrders(returned, channel.id, db)].sort() : [];
  const of = (s: OrderState) => ev.orders.filter((o) => o.state === s).length;
  return {
    fingerprint: ev.fingerprint,
    counts: { ready: of("ready"), needsLink: of("link"), invalid: of("invalid"), duplicated: of("duplicated"), excluded: excluded.length, oldCostItems: ev.oldCostItems },
    noCostProducts: ev.noCostProducts,
    returnedInBooks,
    groups: [...groups.values()].map(({ keys, ...g }) => ({ ...g, orders: keys.size }))
      .sort((a, b) => Number(a.state === "resolved") - Number(b.state === "resolved") || b.orders - a.orders),
    invalid: ev.issues.filter((i) => i.status === "error" && i.field !== "sku"),
    excluded,
  };
}

/** Produtos e opções que o "Confirmar" da prévia oferece (a escolha é sempre humana: nada é sugerido por título parecido). */
export async function listLinkableProducts(user: SessionUser) {
  requirePermission(user, "integrations.write");
  return db.product.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true,
    offers: { select: { id: true, label: true, packQty: true, isActive: true }, orderBy: [{ sortOrder: "asc" }, { packQty: "asc" }] } } });
}

const linkSchema = z.object({ code: z.string().trim().min(1).max(CODE_MAX, "Código longo demais para ligar (máximo 200 letras)."), productId: z.string().uuid("Escolha o produto."), offerId: z.string().uuid().nullable() });

/**
 * "Confirmar" da prévia: liga o identificador ao produto E à opção de venda, por escolha humana. Só mexe em `product_aliases` —
 * nunca em custo, preço ou estoque. Vendas já importadas não mudam.
 */
export async function linkSalesCode(user: SessionUser, importId: string, raw: unknown) {
  requirePermission(user, "integrations.write");
  requirePermission(user, "products.write");
  const input = linkSchema.safeParse(raw);
  if (!input.success) throw new ValidationError(input.error.issues[0].message, String(input.error.issues[0].path[0] ?? ""));
  const { code, productId, offerId } = input.data;
  const imp = await openImport(importId);
  const product = await db.product.findFirst({ where: { id: productId, deletedAt: null }, select: { id: true, offers: { select: { id: true, packQty: true } } } });
  if (!product) throw new NotFoundError("Produto");
  if (product.offers.length ? !product.offers.some((o) => o.id === offerId) : offerId !== null) throw new ValidationError("Escolha a opção de venda deste produto.", "offerId");
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const chosen = product.offers.find((o) => o.id === offerId)?.packQty ?? 1;
  const lines = (await evaluate(imp.rows.map((r) => r.payload), channel.id, db)).lines.filter((l) => l.code === code);
  if (!lines.length) throw new ValidationError("Esse código não é desta prévia.", "code");
  // a pessoa confirmou um tamanho diferente do anúncio: guarda também "código · N un", senão a próxima importação perguntaria de novo
  const size = lines[0].size;
  const codes = typeof size === "number" && size !== chosen && lines.every((l) => l.size === size) && !code.endsWith(` · ${size} un`) ? [code, sizedCode(code, size)] : [code];
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`alias:${code}`}))::text AS locked`;   // clique duplo: o 2º espera e regrava o mesmo
    // B-4: a linha da importação fica presa e é RELIDA: aplicar em outra aba não tem o resultado apagado por esta ligação
    await tx.$queryRaw`SELECT id FROM imports WHERE id = ${importId}::uuid FOR UPDATE`;
    const current = await tx.import.findUniqueOrThrow({ where: { id: importId }, select: { status: true, summary: true } });
    if (current.status !== "validated") throw new ConflictError("Esta importação já foi aplicada.", "status");
    await assertProductsAlive(tx, [productId]);
    const before = await tx.productAlias.findUnique({ where: { alias: code } });
    const data = { productId, offerId, status: "resolved" as const, candidateProductIds: [] };
    for (const alias of codes) await tx.productAlias.upsert({ where: { alias }, update: data, create: { alias, source: "mercado_livre", ...data } });
    await audit({ actorType: "user", actorId: user.id, action: before ? "product.alias.confirmed" : "product.alias.added", entityType: "product", entityId: productId,
      before: before ?? undefined, after: { alias: code, aliases: codes, offerId, importId } }, tx);
    // a foto guardada da prévia acompanha a escolha (contagens da lista de execuções e a comparação de quem aplica sem a tela)
    const ev = await evaluate(imp.rows.map((r) => r.payload), channel.id, tx);
    await tx.import.update({ where: { id: importId }, data: { summary: { ...((current.summary ?? {}) as StoredSummary), counts: ev.counts, orders: ev.summaryOrders, fingerprint: ev.fingerprint } as never } });
  }, { timeout: 30_000 });
}

export type ApplyResult = { importId: string; created: { channelOrders: string[]; items: number }; skipped: { duplicated: string[]; withErrors: string[] }; counts: PreviewResult["counts"] };

/**
 * APLICAÇÃO: só depois da prévia. Cria `channel_orders` + `channel_order_items` em UMA transação, recalculando TUDO do banco.
 * `seen` = a impressão digital da prévia que o dono viu (sem ela, vale a da geração da prévia): mudou → nada é gravado.
 * `oldCost: "today"` (escolha do dono na prévia): item sem custo na data da venda usa o custo de HOJE, marcado como estimado; sem a
 * escolha, fica NULL (desconhecido). Nenhuma vigência de custo é criada ou alterada.
 * Pedido já existente é pulado (idempotência); pedido com qualquer linha sem vínculo ou inválida é pulado inteiro
 * (nunca meio pedido). Nada de produto, custo, estoque ou anúncio é criado aqui.
 */
export async function applyMercadoLivreSales(user: SessionUser, importId: string, opts: { seen?: string; oldCost?: "today" | "none" } = {}): Promise<ApplyResult> {
  requirePermission(user, "integrations.write");
  await openImport(importId);
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const created: string[] = []; const duplicated: string[] = []; const withErrors: string[] = []; let itemsCreated = 0;
  let counts!: PreviewResult["counts"]; let estimatedItems = 0;

  await db.$transaction(async (tx) => {
    // uma aplicação de vendas por vez (duas prévias do mesmo arquivo; números diferentes da mesma venda não têm índice único)
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('ml-sales-import'))::text AS locked`;
    // R-144 (4): dois "Aplicar" ao mesmo tempo — o 2º espera aqui e vê "aplicada"
    await tx.$queryRaw`SELECT id FROM imports WHERE id = ${importId}::uuid FOR UPDATE`;
    const imp = await tx.import.findUniqueOrThrow({ where: { id: importId }, include: { rows: { orderBy: { rowNumber: "asc" } } } });
    if (imp.status === "applied") throw new ConflictError("Esta importação já foi aplicada.", "status");
    if (imp.status !== "validated") throw new ConflictError("Gere e valide a prévia antes de aplicar.", "status");
    const summary = (imp.summary ?? {}) as StoredSummary;
    const ev = await evaluate(imp.rows.map((r) => r.payload), channel.id, tx);
    const seen = opts.seen ?? summary.fingerprint;
    if (seen && seen !== ev.fingerprint) throw new ConflictError("A prévia mudou desde que você a viu (produto ligado, custo ou venda já registrada). Confira de novo e importe.", "preview");
    // R-227: produto excluído entre a leitura acima e a gravação → nada é gravado; a prévia nova mostra o código sem ligação
    if ((await deletedProductIds(tx, ev.orders.filter((o) => o.state === "ready").flatMap((o) => o.lines.map((l) => l.alias!.productId)))).size)
      throw new ConflictError("A prévia mudou desde que você a viu (um produto foi excluído). Confira de novo e importe.", "preview");
    counts = ev.counts;
    for (const o of ev.orders) {
      if (o.state === "duplicated") { duplicated.push(o.externalOrderId); continue; }
      if (o.state !== "ready") { withErrors.push(o.externalOrderId); continue; }
      const items = o.lines.map((l) => ({
        productId: l.alias!.productId, offerId: l.alias!.offerId, externalSku: l.code,
        externalLineRef: String(l.row!.line).match(/-[A-Za-z]$/)?.[0] ?? null,
        quantity: l.row!.qty, baseUnits: l.row!.qty * l.alias!.packQty,
        unitPriceCents: fromDecimal(l.row!.unitPrice), marketplaceFeeCents: fromDecimal(l.row!.fee ?? 0),
        shippingCostCents: fromDecimal(l.row!.shipping ?? 0),   // pode ser negativo
        taxCents: fromDecimal(l.row!.tax ?? 0),
        unitCostSnapshotCents: l.cost ?? (opts.oldCost === "today" ? l.todayCost : null),   // NULL quando não há custo: nunca zero
        costEstimated: l.cost === null && opts.oldCost === "today" && l.todayCost !== null,
      }));
      estimatedItems += items.filter((i) => i.costEstimated).length;
      await tx.channelOrder.create({ data: {
        channelId: channel.id, externalOrderId: o.externalOrderId, orderedAt: new Date(`${o.date}T12:00:00-03:00`), importedFrom: "spreadsheet", importId,
        grossCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0),
        items: { create: items },
      } });
      created.push(o.externalOrderId); itemsCreated += items.length;
    }
    await tx.importRow.deleteMany({ where: { importId } });
    await tx.importRow.createMany({ data: rowData(importId, ev.issues) });
    await tx.import.update({ where: { id: importId }, data: { status: "applied", appliedAt: new Date(),
      summary: { ...summary, counts: ev.counts, created: { channelOrders: created, items: itemsCreated }, skipped: { duplicated, withErrors } } as never } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 60_000 });

  await audit({ actorType: "user", actorId: user.id, action: "import.applied", entityType: "import", entityId: importId,
    after: { kind: "ml_sales", created: created.length, items: itemsCreated, duplicated: duplicated.length, withErrors: withErrors.length, estimatedCostItems: estimatedItems } });
  return { importId, created: { channelOrders: created, items: itemsCreated }, skipped: { duplicated, withErrors }, counts };
}

/** Desfaz uma importação aplicada, desde que nada posterior dependa dos pedidos criados. */
export async function rollbackImport(user: SessionUser, importId: string) {
  requirePermission(user, "integrations.write");
  const imp = await db.import.findUnique({ where: { id: importId } });
  if (!imp) throw new NotFoundError("Importação");
  // a importação de produtos (catalog-import.service) tem desfazer próprio, que compensa preço/custo/estoque: nunca este
  if (imp.kind !== "ml_sales") throw new ValidationError("Importação de outro tipo: desfaça na tela dela.", "kind");
  if (imp.status !== "applied") throw new ConflictError("Só importações aplicadas podem ser revertidas.", "status");
  const orders = await db.channelOrder.findMany({ where: { importId }, select: { id: true, externalOrderId: true } });
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM imports WHERE id = ${importId}::uuid FOR UPDATE`;   // clique duplo: o 2º vê "revertida"
    if ((await tx.import.findUniqueOrThrow({ where: { id: importId }, select: { status: true } })).status !== "applied") throw new ConflictError("Só importações aplicadas podem ser revertidas.", "status");
    await tx.channelOrderItem.deleteMany({ where: { channelOrderId: { in: orders.map((o) => o.id) } } });
    await tx.channelOrder.deleteMany({ where: { importId } });
    await tx.import.update({ where: { id: importId }, data: { status: "rolled_back", rolledBackAt: new Date() } });
  });
  await audit({ actorType: "user", actorId: user.id, action: "import.rolled_back", entityType: "import", entityId: importId, after: { removedOrders: orders.length } });
  return { removedOrders: orders.length };
}

/** Relatório de uma execução: contagens, pedidos e linhas com problema. */
export async function getImportReport(user: SessionUser, importId: string) {
  requirePermission(user, "integrations.write");
  const imp = await db.import.findUnique({ where: { id: importId }, include: { rows: { orderBy: { rowNumber: "asc" } }, channelOrders: { select: { externalOrderId: true, orderedAt: true, grossCents: true, _count: { select: { items: true } } } } } });
  if (!imp || imp.kind !== "ml_sales") throw new NotFoundError("Importação");
  const summary = imp.summary as { counts?: PreviewResult["counts"]; created?: unknown; skipped?: unknown } | null;
  return {
    id: imp.id, kind: imp.kind, fileName: imp.fileName, status: imp.status, createdAt: imp.createdAt, appliedAt: imp.appliedAt, rolledBackAt: imp.rolledBackAt,
    counts: summary?.counts ?? null, created: summary?.created ?? null, skipped: summary?.skipped ?? null,
    rows: imp.rows.map((r) => ({ rowNumber: r.rowNumber, status: r.status, field: r.field, problem: r.problem, suggestion: r.suggestion, aliasUsed: r.aliasUsed, payload: r.payload })),
    orders: imp.channelOrders.map((o) => ({ externalOrderId: o.externalOrderId, orderedAt: o.orderedAt, grossCents: o.grossCents, items: o._count.items })),
  };
}

export async function listImports(user: SessionUser, take = 30) {
  requirePermission(user, "integrations.write");
  const rows = await db.import.findMany({ where: { kind: "ml_sales" }, orderBy: { createdAt: "desc" }, take, include: { _count: { select: { rows: true, channelOrders: true } } } });
  return rows.map((i) => ({ id: i.id, kind: i.kind, fileName: i.fileName, status: i.status, createdAt: i.createdAt, appliedAt: i.appliedAt,
    rows: i._count.rows, orders: i._count.channelOrders, counts: (i.summary as { counts?: PreviewResult["counts"] } | null)?.counts ?? null }));
}

/** R-144: valor em reais do CSV pela regra estrita de `fromDecimal` ("1.234" é ambíguo → NaN → a linha sai com erro na prévia). */
const csvMoney = (s: string) => { try { return toDecimal(fromDecimal(s)); } catch { return Number.NaN; } };

/**
 * Lê linhas de um CSV simples (cabeçalho: date,line,sku,qty,unitPrice,fee,shipping[,tax]; separador `;` ou `,`). Não adivinha
 * colunas. Leitura RFC 4180 de `src/lib/csv.ts` (R-144: quebra de linha entre aspas e vírgula decimal com separador `;`).
 */
export function parseSalesCsv(content: string): SalesRow[] {
  let parsed;
  try { parsed = parseCsv(content); } catch (e) { if (e instanceof ValidationError && /vazio/.test(e.message)) throw new ValidationError("Arquivo vazio ou sem linhas de dados.", "file"); throw e; }
  const { header, records } = parsed;
  if (records.length === 0) throw new ValidationError("Arquivo vazio ou sem linhas de dados.", "file");
  const required = ["date", "line", "sku", "qty", "unitPrice", "fee", "shipping"];
  const missing = required.filter((c) => !header.includes(c));
  if (missing.length) throw new ValidationError(`Colunas ausentes no arquivo: ${missing.join(", ")}.`, "file");
  return records.map(({ cells }) => {
    const row: Record<string, string> = {};
    header.forEach((h, i) => { row[h] = cells[i] ?? ""; });
    return { date: row.date, line: row.line, sku: row.sku, qty: Number(row.qty), unitPrice: csvMoney(row.unitPrice),
      fee: csvMoney(row.fee || "0"), shipping: csvMoney(row.shipping || "0"),
      tax: row.tax ? csvMoney(row.tax) : 0, title: row.title || undefined, variation: row.variation || undefined, ref: row.ref || undefined } as SalesRow;
  });
}

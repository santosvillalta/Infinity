/**
 * IMPORTAÇÃO — Etapa 18.
 * Fluxo: arquivo/linhas → validação (prévia, nada persistido no domínio) → confirmação → aplicação transacional → relatório.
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
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { saleUnitCostAt } from "@/modules/costs/costs.service";
import { fromDecimal } from "@/lib/money";

export const NEEDS_REVIEW = "NEEDS_REVIEW" as const;

/** Linha bruta da planilha/exportação do ML (mesmo layout da aba `Vendas`). */
export const salesRowSchema = z.object({
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Data deve estar em AAAA-MM-DD"),
  line: z.string().trim().min(3, "Número do pedido ausente"),
  sku: z.string().trim().min(1, "Identificador do produto ausente"),
  qty: z.coerce.number().int().positive("Quantidade inválida"),
  unitPrice: z.coerce.number().nonnegative("Preço inválido"),
  fee: z.coerce.number().default(0),
  /** Frete do ML pode ser NEGATIVO (subsídio) — sem validação >= 0. */
  shipping: z.coerce.number().default(0),
  tax: z.coerce.number().default(0).optional(),
});
export type SalesRow = z.input<typeof salesRowSchema>;

export type RowIssue = { rowNumber: number; status: "ok" | "warning" | "error"; field?: string; problem?: string; suggestion?: string; aliasUsed?: string | null; resolvedProductId?: string | null; payload: SalesRow };
export type PreviewResult = {
  importId: string; status: "validated" | "failed";
  counts: { rows: number; ok: number; warnings: number; errors: number; ordersNew: number; ordersDuplicated: number; itemsWithoutCost: number };
  orders: { externalOrderId: string; lines: number; grossCents: number; duplicated: boolean }[];
  issues: RowIssue[];
};

/** Nº do pedido base: `2000014989927267-A` e `-B` pertencem ao mesmo pedido do Mercado Livre. */
export function baseOrderId(line: string) { return line.trim().replace(/-[A-Za-z]$/, ""); }

type Resolved = { productId: string | null; offerId: string | null; packQty: number; aliasUsed: string | null; status: "resolved" | "ambiguous" | "unknown"; note?: string };

/** R-129: custo da venda importada pela MESMA regra da venda do site (kit = soma dos componentes; sem custo → NULL, nunca zero). */
async function importedUnitCostAt(productId: string, at: Date, client: Parameters<typeof saleUnitCostAt>[2] = db): Promise<number | null> {
  const p = await client.product.findUnique({ where: { id: productId }, select: { id: true, kind: true } });
  return p ? saleUnitCostAt(p, at, client) : null;
}

/** Resolve o identificador externo SOMENTE por alias resolvido. Nunca cria produto nem adivinha SKU. */
export async function resolveExternalSku(externalSku: string): Promise<Resolved> {
  const alias = await db.productAlias.findUnique({ where: { alias: externalSku.trim() }, include: { offer: true, product: { select: { id: true, deletedAt: true } } } });
  if (!alias) return { productId: null, offerId: null, packQty: 1, aliasUsed: null, status: "unknown", note: "Nenhum alias cadastrado para este identificador." };
  if (alias.status !== "resolved") return { productId: null, offerId: null, packQty: 1, aliasUsed: alias.alias, status: "ambiguous", note: `Alias existe, mas está "${alias.status}" — precisa de confirmação humana.` };
  if (!alias.productId || alias.product?.deletedAt) return { productId: null, offerId: null, packQty: 1, aliasUsed: alias.alias, status: "unknown", note: "Alias sem produto válido." };
  return { productId: alias.productId, offerId: alias.offerId ?? null, packQty: alias.offer?.packQty ?? 1, aliasUsed: alias.alias, status: "resolved" };
}

/**
 * PRÉVIA: valida tudo e grava apenas `imports` + `import_rows` (registro da execução).
 * Nenhum pedido, item, produto, custo ou estoque é criado nesta fase.
 */
export async function previewMercadoLivreSales(user: SessionUser, fileName: string, rawRows: unknown[]): Promise<PreviewResult> {
  requirePermission(user, "integrations.write");
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const imp = await db.import.create({ data: { kind: "ml_sales", fileName, status: "validating", createdById: user.id } });

  const issues: RowIssue[] = [];
  const grouped = new Map<string, { lines: number; grossCents: number; hasError: boolean }>();
  let itemsWithoutCost = 0;

  for (let i = 0; i < rawRows.length; i++) {
    const rowNumber = i + 1;
    const parsed = salesRowSchema.safeParse(rawRows[i]);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      issues.push({ rowNumber, status: "error", field: String(issue.path[0] ?? ""), problem: issue.message, suggestion: "Corrija a linha na origem e reimporte.", payload: rawRows[i] as SalesRow });
      continue;
    }
    const row = parsed.data;
    const orderId = baseOrderId(row.line);
    const resolved = await resolveExternalSku(row.sku);
    const grossCents = fromDecimal(row.unitPrice) * row.qty;

    if (resolved.status !== "resolved") {
      issues.push({ rowNumber, status: "error", field: "sku", problem: `${resolved.note} (${NEEDS_REVIEW})`,
        suggestion: resolved.status === "ambiguous" ? "Confirme o alias em Produtos → Aliases antes de importar." : "Cadastre o produto e um alias para este identificador.",
        aliasUsed: resolved.aliasUsed, payload: row });
      const g = grouped.get(orderId) ?? { lines: 0, grossCents: 0, hasError: false };
      grouped.set(orderId, { lines: g.lines + 1, grossCents: g.grossCents, hasError: true });
      continue;
    }

    const custo = await importedUnitCostAt(resolved.productId!, new Date(`${row.date}T12:00:00-03:00`));
    if (custo === null) itemsWithoutCost += 1;
    const g = grouped.get(orderId) ?? { lines: 0, grossCents: 0, hasError: false };
    grouped.set(orderId, { lines: g.lines + 1, grossCents: g.grossCents + grossCents, hasError: g.hasError });
    issues.push({ rowNumber, status: custo === null ? "warning" : "ok", field: custo === null ? "cost" : undefined,
      problem: custo === null ? `Produto sem custo vigente em ${row.date} — lucro e margem ficarão indisponíveis (${NEEDS_REVIEW}).` : undefined,
      suggestion: custo === null ? "Cadastre o custo em Custos; a importação segue sem inventar valor." : undefined,
      aliasUsed: resolved.aliasUsed, resolvedProductId: resolved.productId, payload: row });
  }

  const existentes = await db.channelOrder.findMany({ where: { channelId: channel.id, externalOrderId: { in: [...grouped.keys()] } }, select: { externalOrderId: true } });
  const jaImportados = new Set(existentes.map((o) => o.externalOrderId));
  const orders = [...grouped.entries()].map(([externalOrderId, g]) => ({ externalOrderId, lines: g.lines, grossCents: g.grossCents, duplicated: jaImportados.has(externalOrderId) }));

  await db.importRow.createMany({ data: issues.map((r) => ({ importId: imp.id, rowNumber: r.rowNumber, status: r.status, field: r.field ?? null, problem: r.problem ?? null, suggestion: r.suggestion ?? null, resolvedProductId: r.resolvedProductId ?? null, aliasUsed: r.aliasUsed ?? null, payload: r.payload as never })) });

  const counts = { rows: rawRows.length, ok: issues.filter((i) => i.status === "ok").length, warnings: issues.filter((i) => i.status === "warning").length,
    errors: issues.filter((i) => i.status === "error").length, ordersNew: orders.filter((o) => !o.duplicated && !grouped.get(o.externalOrderId)!.hasError).length,
    ordersDuplicated: orders.filter((o) => o.duplicated).length, itemsWithoutCost };
  const status: "validated" | "failed" = counts.rows === 0 ? "failed" : "validated";
  await db.import.update({ where: { id: imp.id }, data: { status, summary: { counts, orders } as never } });
  await audit({ actorType: "user", actorId: user.id, action: "import.previewed", entityType: "import", entityId: imp.id, after: { kind: "ml_sales", fileName, counts } });
  return { importId: imp.id, status, counts, orders, issues };
}

export type ApplyResult = { importId: string; created: { channelOrders: string[]; items: number }; skipped: { duplicated: string[]; withErrors: string[] }; counts: PreviewResult["counts"] };

/**
 * APLICAÇÃO: só depois da prévia. Cria `channel_orders` + `channel_order_items` em UMA transação.
 * Pedido já existente é pulado (idempotência); pedido com qualquer linha inválida é pulado inteiro
 * (nunca meio pedido). Nada de produto, custo, estoque ou anúncio é criado aqui.
 */
export async function applyMercadoLivreSales(user: SessionUser, importId: string): Promise<ApplyResult> {
  requirePermission(user, "integrations.write");
  const imp = await db.import.findUnique({ where: { id: importId }, include: { rows: true } });
  if (!imp) throw new NotFoundError("Importação");
  if (imp.kind !== "ml_sales") throw new ValidationError("Importação de outro tipo.", "kind");
  if (imp.status === "applied") throw new ConflictError("Esta importação já foi aplicada.", "status");
  if (imp.status !== "validated") throw new ConflictError("Gere e valide a prévia antes de aplicar.", "status");

  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const summary = imp.summary as { counts: PreviewResult["counts"]; orders: { externalOrderId: string; duplicated: boolean }[] } | null;

  // agrupa as linhas válidas por pedido base; pedido com linha de erro é descartado inteiro
  const byOrder = new Map<string, { rows: { row: SalesRow; productId: string; aliasUsed: string | null }[]; blocked: boolean }>();
  for (const r of imp.rows) {
    const payload = r.payload as SalesRow;
    const orderId = baseOrderId(String(payload.line ?? ""));
    if (!orderId) continue;
    const entry = byOrder.get(orderId) ?? { rows: [], blocked: false };
    if (r.status === "error") entry.blocked = true;
    else entry.rows.push({ row: payload, productId: r.resolvedProductId!, aliasUsed: r.aliasUsed });
    byOrder.set(orderId, entry);
  }

  const existentes = new Set((await db.channelOrder.findMany({ where: { channelId: channel.id, externalOrderId: { in: [...byOrder.keys()] } }, select: { externalOrderId: true } })).map((o) => o.externalOrderId));
  const created: string[] = []; const duplicated: string[] = []; const withErrors: string[] = []; let itemsCreated = 0;

  await db.$transaction(async (tx) => {
    for (const [externalOrderId, entry] of byOrder) {
      if (entry.blocked) { withErrors.push(externalOrderId); continue; }
      if (existentes.has(externalOrderId)) { duplicated.push(externalOrderId); continue; }
      if (entry.rows.length === 0) continue;
      const orderedAt = new Date(`${entry.rows[0].row.date}T12:00:00-03:00`);
      const items = [];
      for (const { row, productId } of entry.rows) {
        const alias = row.sku.trim();
        const resolved = await resolveExternalSku(alias);
        const packQty = resolved.packQty;
        const unitPriceCents = fromDecimal(row.unitPrice);
        items.push({
          productId, offerId: resolved.offerId, externalSku: alias,
          externalLineRef: String(row.line).match(/-[A-Za-z]$/)?.[0] ?? null,
          quantity: Number(row.qty), baseUnits: Number(row.qty) * packQty,
          unitPriceCents, marketplaceFeeCents: fromDecimal(row.fee ?? 0),
          shippingCostCents: fromDecimal(row.shipping ?? 0),   // pode ser negativo
          taxCents: fromDecimal(row.tax ?? 0),
          unitCostSnapshotCents: await importedUnitCostAt(productId, orderedAt, tx), // NULL quando não há custo: nunca zero
        });
      }
      const order = await tx.channelOrder.create({ data: {
        channelId: channel.id, externalOrderId, orderedAt, importedFrom: "spreadsheet", importId: imp.id,
        grossCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0),
        items: { create: items },
      } });
      created.push(order.externalOrderId); itemsCreated += items.length;
    }

    await tx.import.update({ where: { id: imp.id }, data: { status: "applied", appliedAt: new Date(),
      summary: { ...(summary ?? {}), created: { channelOrders: created, items: itemsCreated }, skipped: { duplicated, withErrors } } as never } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 30_000 });

  await audit({ actorType: "user", actorId: user.id, action: "import.applied", entityType: "import", entityId: imp.id,
    after: { kind: "ml_sales", created: created.length, items: itemsCreated, duplicated: duplicated.length, withErrors: withErrors.length } });
  return { importId: imp.id, created: { channelOrders: created, items: itemsCreated }, skipped: { duplicated, withErrors }, counts: summary?.counts ?? { rows: 0, ok: 0, warnings: 0, errors: 0, ordersNew: 0, ordersDuplicated: 0, itemsWithoutCost: 0 } };
}

/** Desfaz uma importação aplicada, desde que nada posterior dependa dos pedidos criados. */
export async function rollbackImport(user: SessionUser, importId: string) {
  requirePermission(user, "integrations.write");
  const imp = await db.import.findUnique({ where: { id: importId } });
  if (!imp) throw new NotFoundError("Importação");
  if (imp.status !== "applied") throw new ConflictError("Só importações aplicadas podem ser revertidas.", "status");
  const orders = await db.channelOrder.findMany({ where: { importId }, select: { id: true, externalOrderId: true } });
  await db.$transaction(async (tx) => {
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
  if (!imp) throw new NotFoundError("Importação");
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
  const rows = await db.import.findMany({ orderBy: { createdAt: "desc" }, take, include: { _count: { select: { rows: true, channelOrders: true } } } });
  return rows.map((i) => ({ id: i.id, kind: i.kind, fileName: i.fileName, status: i.status, createdAt: i.createdAt, appliedAt: i.appliedAt,
    rows: i._count.rows, orders: i._count.channelOrders, counts: (i.summary as { counts?: PreviewResult["counts"] } | null)?.counts ?? null }));
}

/** Lê linhas de um CSV simples (cabeçalho: date,line,sku,qty,unitPrice,fee,shipping[,tax]). Não adivinha colunas. */
export function parseSalesCsv(content: string): SalesRow[] {
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) throw new ValidationError("Arquivo vazio ou sem linhas de dados.", "file");
  const header = lines[0].split(/[;,]/).map((h) => h.trim());
  const required = ["date", "line", "sku", "qty", "unitPrice", "fee", "shipping"];
  const missing = required.filter((c) => !header.includes(c));
  if (missing.length) throw new ValidationError(`Colunas ausentes no arquivo: ${missing.join(", ")}.`, "file");
  return lines.slice(1).map((l) => {
    const cells = l.split(/[;,](?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.trim().replace(/^"|"$/g, ""));
    const row: Record<string, string> = {};
    header.forEach((h, i) => { row[h] = cells[i] ?? ""; });
    return { date: row.date, line: row.line, sku: row.sku, qty: Number(row.qty), unitPrice: Number(String(row.unitPrice).replace(",", ".")),
      fee: Number(String(row.fee || "0").replace(",", ".")), shipping: Number(String(row.shipping || "0").replace(",", ".")),
      tax: row.tax ? Number(String(row.tax).replace(",", ".")) : 0 } as SalesRow;
  });
}

/**
 * VOCABULÁRIO DA BUSCA (24B.2.5) — única porta de escrita de `search_aliases`. Ação de BAIXO risco, mas:
 *  - só com `products.write`; entrada validada (Zod estrito) — nunca SQL livre;
 *  - forma normalizada única por destino (Receiver = receiver = RECEIVER; dois admins ao mesmo tempo → um grava, o outro recebe "já existe");
 *  - mesmo termo para DESTINO DIFERENTE = conflito mostrado ao admin (não se escolhe em silêncio); só segue com confirmação explícita;
 *  - auditado (antes/depois, autor, origem, insight relacionado) e reversível (desativar — nunca apagar histórico);
 *  - VERIFICA depois de gravar: roda a busca pelo termo e diz se o destino apareceu. Só então é "sucesso".
 * Não mexe em produto, preço, estoque nem publicação.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { audit } from "@/modules/audit/audit.service";
import { normalizeQuery, searchText } from "./normalize";
import { searchProducts } from "./search.service";
import { assertProductsAlive } from "@/modules/products/live-product";

export const ALIAS_KINDS = ["synonym", "commercial_name", "technical_name", "english_name", "typo", "model_variant", "abbreviation", "related_term"] as const;
export type AliasKind = (typeof ALIAS_KINDS)[number];
export const ALIAS_KIND_LABEL: Record<AliasKind, string> = {
  synonym: "Sinônimo", commercial_name: "Nome comercial", technical_name: "Nome técnico", english_name: "Nome em inglês", typo: "Erro de digitação comum",
  model_variant: "Variação de modelo", abbreviation: "Abreviação", related_term: "Termo relacionado (não é sinônimo)",
};

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();
const text = (max: number) => z.string().transform(clean).pipe(z.string().min(1, "Informe o termo.").max(max));
export const addAliasSchema = z.object({
  term: text(80),
  kind: z.enum(ALIAS_KINDS),
  target: z.discriminatedUnion("type", [
    z.object({ type: z.literal("product"), productId: z.string().uuid() }).strict(),
    z.object({ type: z.literal("category"), categoryId: z.string().uuid() }).strict(),
    z.object({ type: z.literal("term"), term: text(80) }).strict(),
  ]),
  reason: z.string().transform(clean).pipe(z.string().max(280)).optional(),
  insightId: z.string().max(200).regex(/^[\w:.-]+$/).optional(),
  /** o admin viu o conflito e quer o termo apontando para mais de um destino */
  allowConflict: z.boolean().default(false),
}).strict();
export type AddAliasInput = z.input<typeof addAliasSchema>;

export type Verification = { verified: boolean; detail: string; resultCount: number };
export type AddAliasResult =
  | { status: "added"; id: string; verification: Verification }
  | { status: "duplicate"; id: string }
  | { status: "conflict"; conflicts: { id: string; target: string; kind: string }[] };

async function targetLabel(t: { targetType: string; productId: string | null; categoryId: string | null; targetTerm: string | null }) {
  if (t.targetType === "product" && t.productId) return `produto ${(await db.product.findUnique({ where: { id: t.productId }, select: { name: true } }))?.name ?? "?"}`;
  if (t.targetType === "category" && t.categoryId) return `categoria ${(await db.category.findUnique({ where: { id: t.categoryId }, select: { name: true } }))?.name ?? "?"}`;
  return `termo “${t.targetTerm ?? ""}”`;
}

/** Roda a busca pelo termo e confere se o destino aparece nos 10 primeiros. */
export async function verifyAlias(term: string, target: { type: string; productId?: string | null; categoryId?: string | null }): Promise<Verification> {
  const r = await searchProducts(term, { limit: 50 });
  const top = r.ids.slice(0, 10);
  if (target.type === "product" && target.productId) {
    const pos = top.indexOf(target.productId);
    return pos >= 0 ? { verified: true, detail: `a busca por “${term}” mostra o produto na posição ${pos + 1}`, resultCount: r.ids.length }
      : { verified: false, detail: `a busca por “${term}” ainda não mostra o produto nos 10 primeiros (ele está publicado?)`, resultCount: r.ids.length };
  }
  if (target.type === "category" && target.categoryId && top.length) {
    const inCat = await db.product.count({ where: { id: { in: top }, OR: [{ categoryId: target.categoryId }, { category: { parentId: target.categoryId } }] } });
    return inCat > 0 ? { verified: true, detail: `${inCat} dos primeiros resultados são da categoria`, resultCount: r.ids.length }
      : { verified: false, detail: "nenhum dos primeiros resultados é da categoria", resultCount: r.ids.length };
  }
  return top.length ? { verified: true, detail: `a busca por “${term}” agora traz ${r.ids.length} resultado(s)`, resultCount: r.ids.length }
    : { verified: false, detail: `a busca por “${term}” continua sem resultado (a categoria/termo tem produto publicado?)`, resultCount: 0 };
}

export async function addSearchAlias(user: SessionUser, raw: unknown, opts: { source?: "manual" | "insight" | "test_fixture" } = {}): Promise<AddAliasResult> {
  requirePermission(user, "products.write");
  const i = addAliasSchema.parse(raw);
  const normalized = normalizeQuery(i.term).normalized;
  if (!normalized) throw new ValidationError("O termo precisa ter letras ou números.", "term");
  const t = i.target;
  if (t.type === "term" && searchText(t.term) === normalized) throw new ValidationError("O termo de destino é igual ao próprio termo.", "target");
  if (t.type === "product" && !(await db.product.findFirst({ where: { id: t.productId, deletedAt: null }, select: { id: true } }))) throw new NotFoundError("Produto");
  if (t.type === "category" && !(await db.category.findFirst({ where: { id: t.categoryId, deletedAt: null }, select: { id: true } }))) throw new NotFoundError("Categoria");
  const target = { targetType: t.type, productId: t.type === "product" ? t.productId : null, categoryId: t.type === "category" ? t.categoryId : null, targetTerm: t.type === "term" ? t.term : null };

  const active = await db.searchAlias.findMany({ where: { termNormalized: normalized, isActive: true } });
  const same = active.find((a) => a.targetType === target.targetType && a.productId === target.productId && a.categoryId === target.categoryId && (a.targetTerm ?? "") === (target.targetTerm ?? ""));
  if (same) return { status: "duplicate", id: same.id };
  // conflito: o termo já age para outro destino (termo "relacionado" não conflita — ele não iguala nada)
  const conflicts = active.filter((a) => a.kind !== "related_term" && i.kind !== "related_term");
  if (conflicts.length && !i.allowConflict) {
    return { status: "conflict", conflicts: await Promise.all(conflicts.map(async (a) => ({ id: a.id, target: await targetLabel(a), kind: a.kind }))) };
  }
  let id: string;
  try {
    id = await db.$transaction(async (tx) => {
      await assertProductsAlive(tx, [target.productId]);
      const row = await tx.searchAlias.create({ data: { term: i.term, termNormalized: normalized, kind: i.kind, ...target, source: opts.source ?? "manual",
        insightId: i.insightId ?? null, reason: i.reason ?? null, createdBy: user.id } });
      await audit({ actorType: "user", actorId: user.id, action: "search.alias.added", entityType: "search_alias", entityId: row.id, before: { exists: false },
        after: { term: i.term, termNormalized: normalized, kind: i.kind, target: { type: t.type, id: target.productId ?? target.categoryId ?? undefined, term: target.targetTerm ?? undefined },
          source: opts.source ?? "manual", insightId: i.insightId ?? null, reason: i.reason ?? null, conflictAccepted: conflicts.length > 0 } }, tx);
      return row.id;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {   // outro admin gravou o mesmo no mesmo instante
      const again = await db.searchAlias.findFirst({ where: { termNormalized: normalized, isActive: true, ...target } });
      if (again) return { status: "duplicate", id: again.id };
    }
    throw e;
  }
  const verification = await verifyAlias(i.term, { type: t.type, productId: target.productId, categoryId: target.categoryId });
  await audit({ actorType: "user", actorId: user.id, action: "search.alias.verified", entityType: "search_alias", entityId: id, after: { verified: verification.verified, resultCount: verification.resultCount } });
  return { status: "added", id, verification };
}

const deactivateSchema = z.object({ id: z.string().uuid(), reason: z.string().transform(clean).pipe(z.string().max(280)).optional() }).strict();

/** Desfaz (rollback) um termo: desativa, mantendo o histórico. */
export async function deactivateSearchAlias(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
  const i = deactivateSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const cur = await tx.searchAlias.findUnique({ where: { id: i.id } });
    if (!cur) throw new NotFoundError("Termo");
    if (!cur.isActive) throw new ConflictError("Este termo já está desativado.", "id");
    const now = new Date();
    const r = await tx.searchAlias.updateMany({ where: { id: i.id, isActive: true }, data: { isActive: false, deactivatedAt: now, deactivatedBy: user.id } });
    if (r.count === 0) throw new ConflictError("Este termo foi alterado por outra pessoa. Atualize a página.", "id");
    await audit({ actorType: "user", actorId: user.id, action: "search.alias.deactivated", entityType: "search_alias", entityId: i.id,
      before: { isActive: true, term: cur.term, kind: cur.kind, targetType: cur.targetType }, after: { isActive: false, reason: i.reason ?? null } }, tx);
    return { id: i.id };
  });
}

export type AliasRow = { id: string; term: string; termNormalized: string; kind: AliasKind; target: string; targetHref: string | null; isActive: boolean; source: string; insightId: string | null;
  reason: string | null; createdAt: Date; createdBy: string | null; deactivatedAt: Date | null };

export async function listSearchAliases(user: SessionUser, opts: { includeInactive?: boolean } = {}): Promise<AliasRow[]> {
  requirePermission(user, "finance.read");
  const rows = await db.searchAlias.findMany({ where: opts.includeInactive ? {} : { isActive: true }, orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], take: 300,
    include: { product: { select: { name: true, id: true } }, category: { select: { name: true, slug: true } } } });
  const authors = new Map((await db.user.findMany({ where: { id: { in: rows.map((r) => r.createdBy).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return rows.map((r) => ({ id: r.id, term: r.term, termNormalized: r.termNormalized, kind: r.kind as AliasKind, isActive: r.isActive, source: r.source, insightId: r.insightId, reason: r.reason, createdAt: r.createdAt,
    deactivatedAt: r.deactivatedAt, createdBy: r.createdBy ? authors.get(r.createdBy) ?? null : null,
    target: r.targetType === "product" ? `Produto: ${r.product?.name ?? "?"}` : r.targetType === "category" ? `Categoria: ${r.category?.name ?? "?"}` : `Termo: ${r.targetTerm}`,
    targetHref: r.targetType === "product" && r.product ? `/admin/produtos/${r.product.id}` : r.targetType === "category" && r.category ? `/c/${r.category.slug}` : null }));
}

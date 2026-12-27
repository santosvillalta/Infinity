/**
 * GUIAS — painel (Páginas do site › Guias). Única porta de ESCRITA dos guias. Regras: docs/03-funcionalidades/GUIAS.md §PR B.
 *  - `settings.write` (só o Administrador) em toda função; o código do aplicativo (Publicar e Textos) é pedido na ação, antes daqui;
 *  - a conferência (P1 a P7) é SEMPRE a gravada no banco: o que o navegador mandar em `checks` é ignorado; publica só com tudo em "sim";
 *  - duas abas: toda escrita manda a `version` que a tela abriu (nos textos, a data da última gravação);
 *  - tudo numa transação, com trava única dos guias (ordem, limite e endereços não correm em paralelo) e auditoria junto.
 */
import { db, type Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { publicCategoryWhere } from "@/modules/catalog/public-where";
import { publicWhere } from "@/modules/products/products.public-repo";
import { storeContact } from "@/modules/settings/store-contact";
import { GUIDE_TEXTS_SETTING as TEXTS_KEY, guideLimits as L, type GuideTexts } from "@config/guides";
import {
  describeIssue, guideDraftSchema, guideTextsSchema, isConfirmed, parseGuide, publishProblems, reconcileChecks, resolveGuideTexts, targetsOf, textMark,
  type GuideDoc,
} from "./guides.model";

type Tx = Prisma.TransactionClient;
type Row = Awaited<ReturnType<typeof db.guide.findUniqueOrThrow>>;

const PERMISSION = "settings.write" as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }, { id: "asc" as const }];
const STALE = "Este guia foi alterado em outra aba ou por outra pessoa. Recarregue a página para ver a versão atual (o que você digitou continua aqui até recarregar).";
const UNREADABLE = "Não foi possível ler o guia. Recarregue a página e tente de novo.";

/** Trava única dos guias, solta no fim da transação. */
const locked = <T>(fn: (tx: Tx) => Promise<T>) => db.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('guides'))`;
  return fn(tx);
});

const log = (tx: Tx, user: SessionUser, action: string, id: string, before: unknown, after: unknown, entityType = "guide") =>
  audit({ actorType: "user", actorId: user.id, action, entityType, entityId: id, before, after }, tx);

async function load(tx: Tx | typeof db, id: string, version?: number): Promise<Row> {
  const row = UUID.test(id) ? await tx.guide.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundError("Guia");
  if (version !== undefined && row.version !== version) throw new ConflictError(STALE);
  return row;
}

const parseDraft = (value: unknown): GuideDoc | null => {
  const r = guideDraftSchema.safeParse(value);
  return r.success ? r.data : null;
};
function draftOf(row: Row): GuideDoc {
  const d = parseDraft(row.draft);
  if (!d) throw new ValidationError("O rascunho deste guia está com defeito e não foi alterado. Peça ajuda técnica antes de editar.");
  return d;
}
const notArchived = (row: Row) => { if (row.status === "archived") throw new ConflictError("Este guia está arquivado. Recupere antes de mudar."); };

/** O que veio da tela, com a conferência do BANCO no lugar da do navegador (frase que entrou ou saiu apaga a resposta dela). */
function fromScreen(input: unknown, stored: GuideDoc): GuideDoc {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ValidationError(UNREADABLE);
  const r = guideDraftSchema.safeParse({ ...input, checks: stored.checks });
  if (!r.success) throw new ValidationError(describeIssue(r.error.issues[0]!, input));
  return { ...r.data, checks: reconcileChecks(r.data.checks, stored, r.data) };
}

const titleOf = (draft: unknown) => String((draft as { title?: unknown } | null)?.title ?? "sem título");
const withoutChecks = (d: GuideDoc) => JSON.stringify({ ...d, checks: [] });
const changed = (row: Row) => {
  if (row.status !== "published") return false;
  const draft = parseDraft(row.draft); const live = parseDraft(row.published);
  return !draft || !live || withoutChecks(draft) !== withoutChecks(live);
};

/** Endereço livre: nem de outro guia, nem antigo de outro guia (que ainda redireciona). */
async function assertSlugFree(tx: Tx, id: string, slug: string) {
  const other = await tx.guide.findFirst({ where: { slug, NOT: { id } }, select: { draft: true, status: true } });
  if (other) throw new ConflictError(`Este endereço já é usado pelo guia “${titleOf(other.draft)}”${other.status === "archived" ? " (arquivado)" : ""}. Escolha outro.`, "slug");
  const old = await tx.guideOldSlug.findUnique({ where: { oldSlug: slug }, select: { guideId: true, guide: { select: { draft: true } } } });
  if (old && old.guideId !== id) throw new ConflictError(`Este endereço ainda leva para o guia “${titleOf(old.guide.draft)}” (era o endereço antigo dele). Escolha outro.`, "slug");
}

async function assertRoom(tx: Tx) {
  if ((await tx.guide.count({ where: { status: { not: "archived" } } })) >= L.guides) throw new ValidationError(`Já existem ${L.guides} guias. Arquive um antes de criar ou recuperar outro.`);
}
const nextOrder = async (tx: Tx) => ((await tx.guide.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0) + 1;

// ---------------------------------------------------------------- leitura do painel

export async function listGuidesForAdmin(user: SessionUser) {
  requirePermission(user, PERMISSION);
  const rows = (await db.guide.findMany({ orderBy: ORDER })).map((r) => {
    const d = parseDraft(r.draft);
    return {
      id: r.id, status: r.status as "draft" | "published" | "archived", version: r.version, publishedAt: r.publishedAt,
      title: d?.title ?? titleOf(r.draft), kind: d?.kind ?? "defeito", slug: r.publishedAt ? r.slug : d?.slug ?? r.slug, broken: !d,
      pending: d?.checks.filter((c) => !isConfirmed(c)).length ?? 0, refused: d?.checks.filter((c) => c.answer === "nao").length ?? 0,
      hasUnpublishedChanges: changed(r),
    };
  });
  return { active: rows.filter((r) => r.status !== "archived"), archived: rows.filter((r) => r.status === "archived") };
}
export type AdminGuideRow = Awaited<ReturnType<typeof listGuidesForAdmin>>["active"][number];

export async function getGuideForAdmin(user: SessionUser, id: string) {
  requirePermission(user, PERMISSION);
  const row = await load(db, id);
  return {
    id: row.id, status: row.status as "draft" | "published" | "archived", slug: row.slug, version: row.version, updatedAt: row.updatedAt,
    publishedAt: row.publishedAt, doc: draftOf(row), hasUnpublishedChanges: changed(row),
  };
}

/** Destinos de botão e link que o editor oferece. `href: null` = fora da loja agora (o link não aparece). */
export async function getGuideTargets(user: SessionUser, doc?: GuideDoc) {
  requirePermission(user, PERMISSION);
  const used = (doc?.blocks ?? []).flatMap(targetsOf).flatMap((t) => (t.type === "product" && UUID.test(t.id) ? [t.id] : []));
  const [cats, publicCats, products, hidden, guides, contact] = await Promise.all([
    db.category.findMany({ select: { id: true, name: true, slug: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.category.findMany({ where: publicCategoryWhere, select: { id: true } }),
    db.product.findMany({ where: publicWhere, select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } }),
    used.length ? db.product.findMany({ where: { id: { in: used }, NOT: publicWhere }, select: { id: true, name: true } }) : [],
    db.guide.findMany({ where: { status: { not: "archived" } }, orderBy: ORDER, select: { id: true, slug: true, status: true, draft: true, published: true } }),
    storeContact(),
  ]);
  const open = new Set(publicCats.map((c) => c.id));
  return {
    categories: cats.map((c) => ({ id: c.id, slug: c.slug, name: c.name, href: open.has(c.id) ? `/c/${c.slug}` : null })),
    products: [...products.map((p) => ({ id: p.id, name: p.name, href: `/p/${p.slug}` as string | null })), ...hidden.map((p) => ({ id: p.id, name: p.name, href: null }))],
    guides: guides.map((g) => ({ id: g.id, name: titleOf(g.draft), href: g.status === "published" && parseGuide(g.published) ? `/guias/${g.slug}` : null })),
    whatsappUrl: contact?.whatsappUrl ?? null,
  };
}
export type GuideTargets = Awaited<ReturnType<typeof getGuideTargets>>;

// ---------------------------------------------------------------- escrita

export async function createGuide(user: SessionUser) {
  requirePermission(user, PERMISSION);
  return locked(async (tx) => {
    await assertRoom(tx);
    let slug = "novo-guia";
    for (let i = 2; (await tx.guide.findUnique({ where: { slug }, select: { id: true } })) || (await tx.guideOldSlug.findUnique({ where: { oldSlug: slug }, select: { oldSlug: true } })); i++) slug = `novo-guia-${i}`;
    const draft: GuideDoc = { kind: "defeito", crumb: "", title: "Novo guia", cardTitle: "", cardSummary: "", seoTitle: "", seoDescription: "", slug, answer: "", blocks: [], checks: [] };
    const row = await tx.guide.create({ data: { slug, draft: draft as object, sortOrder: await nextOrder(tx), updatedBy: user.id }, select: { id: true } });
    await log(tx, user, "guides.create", row.id, null, { slug });
    return { id: row.id };
  });
}

export async function saveGuideDraft(user: SessionUser, id: string, input: unknown, version: number) {
  requirePermission(user, PERMISSION);
  return locked(async (tx) => {
    const row = await load(tx, id, version);
    notArchived(row);
    const doc = fromScreen(input, draftOf(row));
    await assertSlugFree(tx, id, doc.slug);
    // o endereço da LOJA só muda ao publicar; guia que nunca foi ao ar não tem endereço na loja
    const saved = await tx.guide.update({ where: { id }, data: { draft: doc as object, updatedBy: user.id, version: { increment: 1 }, ...(row.publishedAt ? {} : { slug: doc.slug }) }, select: { version: true } });
    await log(tx, user, "guides.save", id, { draft: row.draft }, { draft: doc });
    return { version: saved.version };
  });
}

/** `input` = o texto que está na tela quando a pessoa responde: vai junto para o rascunho, para o "Sim" valer sobre o que ela leu. */
export async function answerGuideCheck(user: SessionUser, id: string, checkId: string, answer: "sim" | "nao", version: number, input: unknown = null) {
  requirePermission(user, PERMISSION);
  if (answer !== "sim" && answer !== "nao") throw new ValidationError("Responda “Sim, está certo” ou “Não, vou mudar o texto”.");
  return locked(async (tx) => {
    const row = await load(tx, id, version);
    notArchived(row);
    const stored = draftOf(row);
    const doc = input === null ? stored : fromScreen(input, stored);
    const before = doc.checks.find((c) => c.id === checkId);
    if (!before) throw new NotFoundError("Item da conferência");
    const after = { ...before, answer, done: answer === "sim", answeredBy: user.id, answeredAt: new Date().toISOString(), seen: textMark(doc) };
    const next = { ...doc, checks: doc.checks.map((c) => (c.id === checkId ? after : c)) };
    const textChanged = withoutChecks(doc) !== withoutChecks(stored);
    if (textChanged) await assertSlugFree(tx, id, doc.slug);
    const saved = await tx.guide.update({ where: { id }, data: { draft: next as object, updatedBy: user.id, version: { increment: 1 }, ...(row.publishedAt ? {} : { slug: doc.slug }) }, select: { version: true } });
    if (textChanged) await log(tx, user, "guides.save", id, { draft: row.draft }, { draft: next });
    await log(tx, user, "guides.check", id, before, after);
    return { version: saved.version, check: after };
  });
}

/** `input` = o que está na tela (salva e publica juntos); `null` = publica o rascunho gravado. */
export async function publishGuide(user: SessionUser, id: string, input: unknown, version: number) {
  requirePermission(user, PERMISSION);
  return locked(async (tx) => {
    const row = await load(tx, id, version);
    notArchived(row);
    const stored = draftOf(row);
    const doc = input === null ? stored : fromScreen(input, stored);
    const problems = publishProblems(doc);
    if (problems.length) throw new ValidationError(`${problems.slice(0, 3).join(" ")}${problems.length > 3 ? ` (e mais ${problems.length - 3})` : ""}`);
    await assertSlugFree(tx, id, doc.slug);
    if (row.publishedAt && row.slug !== doc.slug) await tx.guideOldSlug.upsert({ where: { oldSlug: row.slug }, update: { guideId: id }, create: { oldSlug: row.slug, guideId: id } });
    await tx.guideOldSlug.deleteMany({ where: { oldSlug: doc.slug, guideId: id } });
    const saved = await tx.guide.update({ where: { id }, data: {
      draft: doc as object, published: doc as object, slug: doc.slug, status: "published", publishedAt: new Date(), publishedBy: user.id, updatedBy: user.id, version: { increment: 1 },
    }, select: { version: true } });
    await log(tx, user, "guides.publish", id, { slug: row.slug, status: row.status, published: row.published }, { slug: doc.slug, status: "published", published: doc });
    return { version: saved.version, slug: doc.slug };
  });
}

/** Muda só a situação (tirar do ar, arquivar, recuperar); `check` diz quando não pode. */
async function setStatus(user: SessionUser, id: string, version: number, status: "draft" | "archived", action: string, check: (row: Row, tx: Tx) => void | Promise<void>) {
  requirePermission(user, PERMISSION);
  return locked(async (tx) => {
    const row = await load(tx, id, version);
    await check(row, tx);
    const saved = await tx.guide.update({ where: { id }, data: { status, updatedBy: user.id, version: { increment: 1 }, ...(row.status === "archived" ? { sortOrder: await nextOrder(tx) } : {}) }, select: { version: true } });
    await log(tx, user, action, id, { status: row.status }, { status });
    return { version: saved.version };
  });
}
export const unpublishGuide = (user: SessionUser, id: string, version: number) => setStatus(user, id, version, "draft", "guides.unpublish",
  (row) => { if (row.status !== "published") throw new ConflictError("Este guia não está no ar."); });
export const archiveGuide = (user: SessionUser, id: string, version: number) => setStatus(user, id, version, "archived", "guides.archive", (row) => {
  notArchived(row);
  if (row.status === "published") throw new ValidationError("Tire do ar antes de arquivar.");
});
export const restoreGuide = (user: SessionUser, id: string, version: number) => setStatus(user, id, version, "draft", "guides.restore", async (row, tx) => {
  if (row.status !== "archived") throw new ConflictError("Este guia não está arquivado.");
  await assertRoom(tx);
});

/** Sobe ou desce um guia. Não mexe na `version`: quem está editando o texto continua podendo salvar. */
export async function moveGuide(user: SessionUser, id: string, dir: "up" | "down") {
  requirePermission(user, PERMISSION);
  await locked(async (tx) => {
    const rows = await tx.guide.findMany({ where: { status: { not: "archived" } }, orderBy: ORDER, select: { id: true, sortOrder: true } });
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) throw new NotFoundError("Guia");
    const j = i + (dir === "up" ? -1 : 1);
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j]!, next[i]!];
    for (const [n, r] of next.entries()) if (r.sortOrder !== n + 1) await tx.guide.update({ where: { id: r.id }, data: { sortOrder: n + 1 } });
    await log(tx, user, "guides.order", id, { order: rows.map((r) => r.id) }, { order: next.map((r) => r.id) });
  });
}

// ---------------------------------------------------------------- textos que levam aos guias (settings)

export async function getGuideTextsForAdmin(user: SessionUser) {
  requirePermission(user, PERMISSION);
  const row = await db.setting.findUnique({ where: { key: TEXTS_KEY }, select: { value: true, updatedAt: true } });
  return { texts: resolveGuideTexts(row?.value), version: row?.updatedAt.toISOString() ?? "" };
}

const TEXT_NAMES: Record<string, string> = {
  listEyebrow: "Chapéu", listTitle: "Título", listIntro: "Abertura", listSeoTitle: "Título no Google", listSeoDescription: "Descrição no Google",
  ctaTitle: "Chamada no fim: título", ctaText: "Chamada no fim: texto", ctaButton: "Botão", maintenanceTitle: "Título do bloco da Manutenção",
  footerLabel: "Nome do link no rodapé", answerLabel: "Quadro do topo de cada guia", readLabel: "Link do cartão", othersTitle: "Lista no fim de cada guia", categoryLines: "Categorias",
};

export async function saveGuideTexts(user: SessionUser, input: unknown, version: string) {
  requirePermission(user, PERMISSION);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ValidationError("Não foi possível ler os textos. Recarregue a página.");
  const parsed = guideTextsSchema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    throw new ValidationError(`${TEXT_NAMES[String(i.path[0])] ?? "Textos"}: ${i.code === "custom" ? i.message : i.code === "too_small" ? "há um campo vazio." : i.code === "too_big" ? "passou do limite de tamanho." : "valor inválido."}`);
  }
  return locked(async (tx) => {
    const row = await tx.setting.findUnique({ where: { key: TEXTS_KEY }, select: { value: true, updatedAt: true } });
    if ((row?.updatedAt.toISOString() ?? "") !== version) throw new ConflictError("Os textos foram alterados em outra aba ou por outra pessoa. Recarregue a página para ver a versão atual.");
    const texts: GuideTexts = { ...resolveGuideTexts(row?.value), ...parsed.data };
    // categoria guardada por identificador: mudar o endereço dela não solta a frase
    const cats = await tx.category.findMany({ select: { id: true, slug: true } });
    const byName = new Map(cats.flatMap((c) => [[c.slug, c.id], [c.id, c.id]] as const));
    const doc: GuideTexts = { ...texts, categoryLines: texts.categoryLines.map((l) => ({ ...l, categories: l.categories.map((c) => byName.get(c) ?? c) })) };
    const saved = await tx.setting.upsert({ where: { key: TEXTS_KEY }, update: { value: doc as object, updatedById: user.id },
      create: { key: TEXTS_KEY, value: doc as object, type: "json", group: "guides", label: "Textos que levam aos guias", updatedById: user.id,
        description: "Textos curtos da lista de guias, da Manutenção, das categorias e do rodapé (editados no painel)." }, select: { updatedAt: true } });
    await log(tx, user, "guides.texts.update", TEXTS_KEY, { value: row?.value ?? "padrão" }, { value: doc }, "setting");
    return { version: saved.updatedAt.toISOString() };
  });
}

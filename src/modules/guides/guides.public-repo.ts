/**
 * GUIAS — leitura PÚBLICA (loja). Regra única: só guia com `status = 'published'` aparece, e o que se lê é `published` (nunca o rascunho).
 * JSON estragado = o guia não existe. Nas leituras de apoio (rodapé, Manutenção, categoria, sitemap) um erro do banco só tira o link; nas
 * páginas do próprio guia o erro sobe (erro temporário é melhor que um 404 falso para o Google).
 */
import { db } from "@/lib/db";
import { publicCategoryWhere } from "@/modules/catalog/public-where";
import { publicWhere } from "@/modules/products/products.public-repo";
import { storeContact } from "@/modules/settings/store-contact";
import { GUIDE_TEXTS_SETTING } from "@config/guides";
import { guideSlugSchema, parseGuide, resolveGuideTexts, type GuideBlock, type GuideDoc, type GuideTarget } from "./guides.model";

const PUBLISHED = { status: "published" } as const;
const ORDER = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }, { id: "asc" as const }];
const SELECT = { id: true, slug: true, published: true, publishedAt: true } as const;
type Row = { id: string; slug: string; published: unknown; publishedAt: Date | null };

export type PublicGuideCard = { id: string; slug: string; kind: GuideDoc["kind"]; title: string; cardTitle: string; cardSummary: string; updatedAt: Date };
export type ResolvedLink = { label: string; href: string };
export type ResolvedBlock =
  | Exclude<GuideBlock, { type: "notice" | "cta" | "links" }>
  | (Omit<Extract<GuideBlock, { type: "notice" }>, "button"> & { button: ResolvedLink | null })
  | (Omit<Extract<GuideBlock, { type: "cta" }>, "button"> & { button: ResolvedLink | null })
  | { type: "links"; title: string; items: ResolvedLink[] };

export async function getGuideTexts() {
  const row = await db.setting.findUnique({ where: { key: GUIDE_TEXTS_SETTING }, select: { value: true } });
  return resolveGuideTexts(row?.value);
}

function card(row: Row): PublicGuideCard | null {
  const d = parseGuide(row.published);
  return d && row.publishedAt ? { id: row.id, slug: row.slug, kind: d.kind, title: d.title, cardTitle: d.cardTitle, cardSummary: d.cardSummary, updatedAt: row.publishedAt } : null;
}

export async function listPublishedGuides(): Promise<PublicGuideCard[]> {
  const rows = await db.guide.findMany({ where: PUBLISHED, orderBy: ORDER, select: SELECT });
  return rows.map(card).filter((c): c is PublicGuideCard => c !== null);
}

const targetsOf = (b: GuideBlock): GuideTarget[] =>
  b.type === "links" ? b.items.map((i) => i.target) : b.type === "cta" || b.type === "notice" ? (b.button ? [b.button.target] : []) : [];

/** Endereço de cada destino que está no ar AGORA; o que não estiver some. */
async function resolveBlocks(blocks: GuideBlock[]): Promise<ResolvedBlock[]> {
  const all = blocks.flatMap(targetsOf);
  const ids = (type: "category" | "product" | "guide") => [...new Set(all.flatMap((t) => (t.type === type && t.id ? [t.id] : [])))];
  const [cats, prods, guides, contact] = await Promise.all([
    ids("category").length ? db.category.findMany({ where: { id: { in: ids("category") }, ...publicCategoryWhere }, select: { id: true, slug: true } }) : [],
    ids("product").length ? db.product.findMany({ where: { id: { in: ids("product") }, ...publicWhere }, select: { id: true, slug: true } }) : [],
    ids("guide").length ? db.guide.findMany({ where: { id: { in: ids("guide") }, ...PUBLISHED }, select: SELECT }) : [],
    all.some((t) => t.type === "whatsapp") ? storeContact() : null,
  ]);
  const map = new Map<string, string>([
    ...cats.map((c) => [`category:${c.id}`, `/c/${c.slug}`] as const),
    ...prods.map((p) => [`product:${p.id}`, `/p/${p.slug}`] as const),
    ...guides.filter((g) => card(g)).map((g) => [`guide:${g.id}`, `/guias/${g.slug}`] as const),
  ]);
  const href = (t: GuideTarget) => (t.type === "maintenance" ? "/manutencao" : t.type === "whatsapp" ? contact?.whatsappUrl ?? null : map.get(`${t.type}:${t.id}`) ?? null);
  const link = (b: { label: string; target: GuideTarget } | undefined): ResolvedLink | null => {
    const to = b ? href(b.target) : null;
    return b && to ? { label: b.label, href: to } : null;
  };
  return blocks.map((b): ResolvedBlock => {
    if (b.type === "links") return { type: "links", title: b.title, items: b.items.map(link).filter((l): l is ResolvedLink => l !== null) };
    if (b.type === "cta" || b.type === "notice") return { ...b, button: link(b.button) };
    return b;
  });
}

export async function getPublishedGuide(slug: string) {
  if (!guideSlugSchema.safeParse(slug).success) return null;
  const row = await db.guide.findFirst({ where: { slug, ...PUBLISHED }, select: SELECT });
  const doc = row && parseGuide(row.published);
  if (!row || !doc) return null;
  return { id: row.id, slug: row.slug, publishedAt: row.publishedAt, doc: { ...doc, checks: [], blocks: await resolveBlocks(doc.blocks) } };
}

/** Endereço antigo de um guia que está no ar → o atual; qualquer outro caso = null. */
export async function resolveOldGuideSlug(slug: string): Promise<string | null> {
  if (!guideSlugSchema.safeParse(slug).success) return null;
  const hit = await db.guideOldSlug.findUnique({ where: { oldSlug: slug }, select: { guide: { select: { status: true, slug: true, published: true } } } });
  const g = hit?.guide;
  return g && g.status === "published" && g.slug !== slug && parseGuide(g.published) ? g.slug : null;
}

/** A loja abre sem o link, mas a falha fica no log: só o tipo do erro (a mensagem pode trazer dado de consulta). */
const safe = async <T>(where: string, read: () => Promise<T>, fallback: T): Promise<T> => read().catch((e: unknown) => {
  const err = e as { name?: string; code?: string } | null;
  console.error(`[guides] leitura falhou (${where}): ${[err?.name, err?.code].filter(Boolean).join(" ")}`);
  return fallback;
});

/** Rótulo do link no rodapé; null = não há guia no ar. */
export const footerGuideLabel = () => safe("rodapé", async () => ((await listPublishedGuides()).length ? (await getGuideTexts()).footerLabel : null), null);

export const maintenanceGuides = () => safe("manutenção", async () => {
  const guides = await listPublishedGuides();
  if (!guides.length) return null;
  const t = await getGuideTexts();
  return { title: t.maintenanceTitle, readLabel: t.readLabel, guides };
}, null);

export const categoryGuideLines = (category: { id: string; slug: string }) => safe("categoria", async () => {
  const t = await getGuideTexts();
  const mine = t.categoryLines.filter((l) => l.categories.includes(category.slug) || l.categories.includes(category.id));
  if (!mine.length) return [];
  const guides = new Map((await listPublishedGuides()).map((g) => [g.id, g.slug]));
  return mine.flatMap((l) => (guides.has(l.guideId) ? [{ lead: l.lead, link: l.link, href: `/guias/${guides.get(l.guideId)}` }] : []));
}, [] as { lead: string; link: string; href: string }[]);

export const guidesForSitemap = () => safe("sitemap", async () => (await listPublishedGuides()).map((g) => ({ slug: g.slug, updatedAt: g.updatedAt })), [] as { slug: string; updatedAt: Date }[]);

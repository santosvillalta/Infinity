/**
 * TRABALHOS — leitura PÚBLICA (loja). Regra única: só trabalho com `status = 'published'` aparece e só ele tem arquivo servido
 * (tirar do ar some na hora). A tela recebe endereços da rota pública (`/manutencao/trabalhos/midia/<id>`), nunca a chave do arquivo.
 * Sem dado de cliente (o modelo não tem). Desenho: docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §4.5 e §5.3–§5.4.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import type { RangeSource } from "@/lib/media-range";
import { PORTFOLIO_KIND_CODE_RE, PORTFOLIO_PHASES, type PortfolioPhaseCode } from "@config/portfolio";
import { mediaSource, posterRev, posterType } from "./portfolio-files";

const PUBLISHED = { status: "published" } as const;
const ORDER = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }, { id: "asc" as const }];
const MEDIA = { select: { id: true, phase: true, contentType: true, posterKey: true, width: true, height: true, alt: true, durationMs: true, sortOrder: true, createdAt: true },
  orderBy: [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }] };

/** `rev` (só na capa) = versão da capa (`posterRev`): trocar a capa muda o endereço, e o cache de 1 hora não segura a antiga. */
export const publicMediaUrl = (id: string, poster = false, rev?: string) => `/manutencao/trabalhos/midia/${id}${poster ? `?v=capa${rev ? `&c=${rev}` : ""}` : ""}`;
export type PublicMedia = { id: string; phase: PortfolioPhaseCode; src: string; poster: string | null; video: boolean; width: number; height: number; alt: string; durationMs: number | null };
type Row = { id: string; phase: string; contentType: string; posterKey: string | null; width: number; height: number; alt: string; durationMs: number | null };
const toPublic = (m: Row): PublicMedia => ({ id: m.id, phase: m.phase as PortfolioPhaseCode, src: publicMediaUrl(m.id), poster: m.posterKey ? publicMediaUrl(m.id, true, posterRev(m.posterKey)) : null,
  video: m.contentType === "video/mp4", width: m.width, height: m.height, alt: m.alt, durationMs: m.durationMs });

/** O tipo de serviço vem da tabela editável (§12): código estável + nome + "é manutenção" (decide os textos do card). */
const KIND = { select: { code: true, name: true, maintenance: true } } as const;
export type PublicKind = { code: string; name: string; maintenance: boolean };

export type PublicCaseCard = Awaited<ReturnType<typeof listPublishedCases>>[number];
/**
 * Cards da loja, na ordem do painel. `limit` = quantos (sem limite = todos). Filtro opcional: `maintenance: true` = só tipos marcados
 * "É manutenção" (a página de Manutenção), `false` = só os outros (a página Projetos, R-225), sem informar = todos; `kind` = só um tipo (o filtro de `/trabalhos`; código inválido ou inexistente = nenhum card, nunca "todos").
 */
export async function listPublishedCases(limit?: number, filter: { maintenance?: boolean; kind?: string } = {}) {
  if (limit === 0) return [];
  if (filter.kind !== undefined && !PORTFOLIO_KIND_CODE_RE.test(filter.kind)) return [];
  const where = { ...PUBLISHED, ...(filter.kind !== undefined ? { kind: filter.kind } : {}), ...(filter.maintenance !== undefined ? { kindRef: { maintenance: filter.maintenance } } : {}) };
  const rows = await db.portfolioCase.findMany({ where, orderBy: ORDER, ...(limit ? { take: limit } : {}),
    select: { id: true, slug: true, panelType: true, kindRef: KIND, problem: true, solution: true, updatedAt: true, media: MEDIA } });
  return rows.map(({ media, kindRef, ...c }) => {
    const first = (p: PortfolioPhaseCode) => { const m = media.find((x) => x.phase === p); return m ? toPublic(m) : null; };
    return { ...c, kind: kindRef as PublicKind, before: first("before"), after: first("after"),
      photos: media.filter((m) => m.contentType !== "video/mp4").length, videos: media.filter((m) => m.contentType === "video/mp4").length };
  });
}

const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80);
/** Página de um trabalho: só publicado; rascunho, tirado do ar ou endereço inventado = null (a página dá 404). */
export async function getPublishedCase(slug: string) {
  if (!slugSchema.safeParse(slug).success) return null;
  const c = await db.portfolioCase.findFirst({ where: { slug, ...PUBLISHED },
    select: { id: true, slug: true, panelType: true, kindRef: KIND, problem: true, solution: true, publishedAt: true, updatedAt: true, media: MEDIA } });
  if (!c) return null;
  const { kindRef, ...rest } = c;
  const media = [...c.media].sort((a, b) => PORTFOLIO_PHASES.indexOf(a.phase as PortfolioPhaseCode) - PORTFOLIO_PHASES.indexOf(b.phase as PortfolioPhaseCode)).map(toPublic);
  return { ...rest, kind: kindRef as PublicKind, media };
}

/** Reparo não é projeto (R-225, dono 27/12/2026): a página Projetos não conta nem mostra tipo marcado "É manutenção". */
const PROJECTS = { ...PUBLISHED, kindRef: { maintenance: false } } as const;

/** Filtros de `/trabalhos`: só tipos ATIVOS, que não são manutenção, com pelo menos um trabalho publicado, na ordem do painel, com a contagem. */
export async function publishedKindFilters(): Promise<(PublicKind & { count: number })[]> {
  const [kinds, g] = await Promise.all([
    db.portfolioKind.findMany({ where: { active: true, maintenance: false }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: KIND.select }),
    db.portfolioCase.groupBy({ by: ["kind"], where: PROJECTS, _count: { _all: true } }),
  ]);
  const n = new Map(g.map((x) => [x.kind, x._count._all]));
  return kinds.filter((k) => (n.get(k.code) ?? 0) > 0).map((k) => ({ ...k, count: n.get(k.code)! }));
}
/** Total de PROJETOS publicados (o "Todos" do filtro e a chave de indexação de `/trabalhos`). */
export const publishedCaseCount = () => db.portfolioCase.count({ where: PROJECTS });

/** Sitemap: só slug, data e se é manutenção (decide se `/trabalhos` entra); só publicados. */
export async function publishedCasesForSitemap() {
  const rows = await db.portfolioCase.findMany({ where: PUBLISHED, orderBy: ORDER, select: { slug: true, updatedAt: true, kindRef: { select: { maintenance: true } } } });
  return rows.map(({ kindRef, ...c }) => ({ ...c, maintenance: kindRef.maintenance }));
}

/** Arquivo para a rota PÚBLICA: só de trabalho publicado; foto não tem capa. Qualquer outro caso = null (404). */
export async function readPublishedMedia(mediaId: string, variant: "file" | "poster"): Promise<{ contentType: string; source: () => Promise<RangeSource | null> } | null> {
  if (!z.string().uuid().safeParse(mediaId).success) return null;
  const m = await db.portfolioMedia.findFirst({ where: { id: mediaId, case: PUBLISHED }, select: { storageKey: true, posterKey: true, contentType: true } });
  if (!m || (variant === "poster" && !m.posterKey)) return null;
  const key = variant === "poster" ? m.posterKey! : m.storageKey;
  return { contentType: variant === "poster" ? posterType(key) : m.contentType, source: () => mediaSource(key) };
}

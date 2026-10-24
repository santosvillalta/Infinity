/**
 * TRABALHOS — leitura PÚBLICA (loja). Regra única: só trabalho com `status = 'published'` aparece e só ele tem arquivo servido
 * (tirar do ar some na hora). A tela recebe endereços da rota pública (`/manutencao/trabalhos/midia/<id>`), nunca a chave do arquivo.
 * Sem dado de cliente (o modelo não tem). Desenho: docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §4.5 e §5.3–§5.4.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import type { RangeSource } from "@/lib/media-range";
import { PORTFOLIO_PHASES, type PortfolioKindCode, type PortfolioPhaseCode } from "@config/portfolio";
import { mediaSource, posterType } from "./portfolio-files";

const PUBLISHED = { status: "published" } as const;
const ORDER = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }, { id: "asc" as const }];
const MEDIA = { select: { id: true, phase: true, contentType: true, posterKey: true, width: true, height: true, alt: true, durationMs: true, sortOrder: true, createdAt: true },
  orderBy: [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }] };

export const publicMediaUrl = (id: string, poster = false) => `/manutencao/trabalhos/midia/${id}${poster ? "?v=capa" : ""}`;
export type PublicMedia = { id: string; phase: PortfolioPhaseCode; src: string; poster: string | null; video: boolean; width: number; height: number; alt: string; durationMs: number | null };
type Row = { id: string; phase: string; contentType: string; posterKey: string | null; width: number; height: number; alt: string; durationMs: number | null };
const toPublic = (m: Row): PublicMedia => ({ id: m.id, phase: m.phase as PortfolioPhaseCode, src: publicMediaUrl(m.id), poster: m.posterKey ? publicMediaUrl(m.id, true) : null,
  video: m.contentType === "video/mp4", width: m.width, height: m.height, alt: m.alt, durationMs: m.durationMs });

export type PublicCaseCard = Awaited<ReturnType<typeof listPublishedCases>>[number];
/** Cards da loja (início e /manutencao), na ordem do painel. `limit` = quantos (sem limite = todos). */
export async function listPublishedCases(limit?: number) {
  if (limit === 0) return [];
  const rows = await db.portfolioCase.findMany({ where: PUBLISHED, orderBy: ORDER, ...(limit ? { take: limit } : {}),
    select: { id: true, slug: true, panelType: true, kind: true, problem: true, solution: true, updatedAt: true, media: MEDIA } });
  return rows.map(({ media, kind, ...c }) => {
    const first = (p: PortfolioPhaseCode) => { const m = media.find((x) => x.phase === p); return m ? toPublic(m) : null; };
    return { ...c, kind: kind as PortfolioKindCode, before: first("before"), after: first("after"),
      photos: media.filter((m) => m.contentType !== "video/mp4").length, videos: media.filter((m) => m.contentType === "video/mp4").length };
  });
}

const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80);
/** Página de um trabalho: só publicado; rascunho, tirado do ar ou endereço inventado = null (a página dá 404). */
export async function getPublishedCase(slug: string) {
  if (!slugSchema.safeParse(slug).success) return null;
  const c = await db.portfolioCase.findFirst({ where: { slug, ...PUBLISHED },
    select: { id: true, slug: true, panelType: true, kind: true, problem: true, solution: true, publishedAt: true, updatedAt: true, media: MEDIA } });
  if (!c) return null;
  const media = [...c.media].sort((a, b) => PORTFOLIO_PHASES.indexOf(a.phase as PortfolioPhaseCode) - PORTFOLIO_PHASES.indexOf(b.phase as PortfolioPhaseCode)).map(toPublic);
  return { ...c, kind: c.kind as PortfolioKindCode, media };
}

/** Sitemap: só slug e data, só publicados. */
export async function publishedCasesForSitemap() {
  return db.portfolioCase.findMany({ where: PUBLISHED, orderBy: ORDER, select: { slug: true, updatedAt: true } });
}

/** Arquivo para a rota PÚBLICA: só de trabalho publicado; foto não tem capa. Qualquer outro caso = null (404). */
export async function readPublishedMedia(mediaId: string, variant: "file" | "poster"): Promise<{ contentType: string; source: () => Promise<RangeSource | null> } | null> {
  if (!z.string().uuid().safeParse(mediaId).success) return null;
  const m = await db.portfolioMedia.findFirst({ where: { id: mediaId, case: PUBLISHED }, select: { storageKey: true, posterKey: true, contentType: true } });
  if (!m || (variant === "poster" && !m.posterKey)) return null;
  const key = variant === "poster" ? m.posterKey! : m.storageKey;
  return { contentType: variant === "poster" ? posterType(key) : m.contentType, source: () => mediaSource(key) };
}

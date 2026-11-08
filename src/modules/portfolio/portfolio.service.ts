/**
 * TRABALHOS (portfólio de manutenção) — painel. Desenho, cenários de falha e rollback: docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md.
 *  - `portfolio.write` checada AQUI em toda função (a tela e o middleware são a 2ª barreira); só o Administrador tem (D-1);
 *  - arquivos no armazenamento PRIVADO, chave gerada no servidor (`portfolio/<trabalho>/<uuid>.<ext>`); a tela nunca vê a chave;
 *  - gravar: arquivo primeiro, linha depois, sob trava; se o banco recusar, o arquivo sai na hora (nada órfão);
 *  - apagar: arquivo primeiro (`remove` diz o que houve e LANÇA em erro), linha depois — nunca a linha sem o arquivo (V-57);
 *  - duas abas: `version` (trava otimista); clique duplo em publicar/tirar do ar: idempotente sob FOR UPDATE;
 *  - publicar exige antes + depois + a confirmação de que a foto não mostra cliente nem oficina (D-3).
 * A leitura PÚBLICA (só publicados) fica em `portfolio.public-repo.ts`.
 */
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { slugify } from "@/lib/slug";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { PORTFOLIO_PHASE_LABEL, PORTFOLIO_PHASES, portfolioKindLimits, portfolioLimits as L, type PortfolioPhaseCode } from "@config/portfolio";
import { assertCaseKind } from "./portfolio-kinds.service";
import type { PortfolioImage, PortfolioUpload } from "./media-validate";
import { mediaSource, posterRev, posterType } from "./portfolio-files";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
const PERM = "portfolio.write" as const;
/** nome do campo na mensagem (os dois textos mudam de nome com o tipo; a mensagem cita os dois jeitos) */
const LABEL: Record<string, string> = { panelType: "Tipo de painel", kind: "Tipo de serviço", problem: "Problema / o que o cliente precisava",
  solution: "Solução / o que foi feito", alt: "Descrição", version: "Versão" };
const text = (max: number) => z.string().trim().min(1, "preencha este campo.").max(max, `use até ${max} caracteres.`);
const caseSchema = z.object({
  panelType: text(L.text.panelType), kind: z.string({ message: "escolha um dos tipos da lista." }).trim().min(1, "escolha um dos tipos da lista.").max(portfolioKindLimits.codeMax, "escolha um dos tipos da lista."),
  problem: text(L.text.problem), solution: text(L.text.solution),
});
const uuid = z.string().uuid();

/** Zod → mensagem com o nome do campo em português (a tela mostra ao dono). */
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const i = r.error.issues[0]; const field = String(i?.path?.[0] ?? "");
  throw new ValidationError(`${LABEL[field] ?? "Campo"}: ${i?.message ?? "valor inválido."}`, field);
}
/** UUID em minúsculas (a chave do arquivo só aceita minúsculas — revisão do PR 1, achado 11); qualquer outra coisa = não encontrado. */
const id = (raw: unknown, what: string) => { const v = typeof raw === "string" ? raw.toLowerCase() : raw; if (!uuid.safeParse(v).success) throw new NotFoundError(what); return v as string; };
const lockCase = async (tx: Tx, caseId: string) =>
  (await tx.$queryRaw<{ id: string; status: string; panel_type: string }[]>`SELECT id, status, panel_type FROM portfolio_cases WHERE id = ${caseId}::uuid FOR UPDATE`)[0];
/** uma fila só para a ORDEM dos trabalhos e para o teto de espaço (envios são raros; nada de corrida entre dois cadastros) */
const lockQueue = (tx: Tx, name: "order" | "media") => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`portfolio.${name}`}))`;

function newSlug(panelType: string, problem: string) {
  const base = slugify(`${panelType} ${problem}`).slice(0, 60).replace(/-+$/, "") || "trabalho";
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  return `${base}-${Array.from({ length: 6 }, () => abc[randomInt(abc.length)]).join("")}`;
}

// ---------------------------------------------------------------- leitura do painel
export type AdminCaseRow = Awaited<ReturnType<typeof listCasesForAdmin>>[number];
export async function listCasesForAdmin(user: SessionUser, filter: "all" | "published" | "draft") {
  requirePermission(user, PERM);
  const rows = await db.portfolioCase.findMany({
    where: filter === "all" ? {} : { status: filter }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { id: true, slug: true, panelType: true, kind: true, kindRef: { select: { name: true } }, problem: true, status: true, sortOrder: true, updatedAt: true,
      media: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, phase: true, contentType: true } } },
  });
  return rows.map(({ media, kindRef, ...c }) => {
    const first = (p: PortfolioPhaseCode) => { const m = media.find((x) => x.phase === p); return m ? { id: m.id, video: m.contentType === "video/mp4" } : null; };
    return { ...c, kindName: kindRef.name, photos: media.filter((m) => m.contentType !== "video/mp4").length, videos: media.filter((m) => m.contentType === "video/mp4").length,
      cover: { before: first("before"), after: first("after") } };
  });
}

export async function getCaseForAdmin(user: SessionUser, caseId: string) {
  requirePermission(user, PERM);
  const c = await db.portfolioCase.findUnique({ where: { id: id(caseId, "Trabalho") },
    select: { id: true, slug: true, panelType: true, kind: true, kindRef: { select: { code: true, name: true, maintenance: true, active: true } }, problem: true, solution: true, status: true, sortOrder: true, publishedAt: true, version: true, updatedAt: true,
      media: { select: { id: true, phase: true, contentType: true, bytes: true, posterBytes: true, posterKey: true, width: true, height: true, durationMs: true, alt: true, sortOrder: true, createdAt: true } } } });
  if (!c) throw new NotFoundError("Trabalho");
  // a chave do arquivo não vai à tela: só a "versão" da capa, para o endereço mudar quando o dono troca a capa
  const media = c.media.map(({ posterKey, ...m }) => ({ ...m, posterRev: posterKey ? posterRev(posterKey) : null })).sort((a, b) => PORTFOLIO_PHASES.indexOf(a.phase as PortfolioPhaseCode) - PORTFOLIO_PHASES.indexOf(b.phase as PortfolioPhaseCode)
    || a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
  return { ...c, media };
}

/** Espaço usado (fotos, vídeos e capas) × teto (D-6) — a tela mostra ao dono. */
export async function portfolioUsage(user: SessionUser) {
  requirePermission(user, PERM);
  const s = await db.portfolioMedia.aggregate({ _sum: { bytes: true, posterBytes: true } });
  return { usedBytes: (s._sum.bytes ?? 0) + (s._sum.posterBytes ?? 0), maxBytes: L.totalMaxBytes };
}

// ---------------------------------------------------------------- texto, ordem, publicação
export async function createCase(user: SessionUser, input: unknown) {
  requirePermission(user, PERM);
  const data = parse(caseSchema, input);
  return db.$transaction(async (tx) => {
    await lockQueue(tx, "order");
    await assertCaseKind(tx, data.kind);                                         // tipo existente e ATIVO (§12)
    const last = await tx.portfolioCase.aggregate({ _max: { sortOrder: true } });
    const row = await tx.portfolioCase.create({ data: { ...data, slug: newSlug(data.panelType, data.problem), sortOrder: (last._max.sortOrder ?? -1) + 1, createdById: user.id, updatedById: user.id },
      select: { id: true, slug: true } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.case.create", entityType: "portfolio_case", entityId: row.id, after: data }, tx);
    return row;
  });
}

/** Texto de trabalho PUBLICADO vai à loja na hora: pede a mesma confirmação de publicar (D-3; revisão do #128). */
export async function updateCase(user: SessionUser, caseId: string, input: unknown) {
  requirePermission(user, PERM);
  const cid = id(caseId, "Trabalho");
  const confirmPrivacy = typeof input === "object" && input !== null && (input as { confirmPrivacy?: unknown }).confirmPrivacy === true;
  const { version, ...data } = parse(caseSchema.extend({ version: z.coerce.number().int().min(1) }), input);
  return db.$transaction(async (tx) => {
    const before = await tx.portfolioCase.findUnique({ where: { id: cid }, select: { panelType: true, kind: true, problem: true, solution: true, version: true, status: true } });
    if (!before) throw new NotFoundError("Trabalho");
    await assertCaseKind(tx, data.kind, before.kind);                            // trocar de tipo: só para um ATIVO; manter um desativado pode
    if (before.status === "published" && !confirmPrivacy)
      throw new ValidationError("Este trabalho está publicado: o texto muda na loja na hora. Marque a confirmação de que ele não traz nome, cidade, contato nem outro dado do cliente.", "confirmPrivacy");
    const r = await tx.portfolioCase.updateMany({ where: { id: cid, version }, data: { ...data, version: { increment: 1 }, updatedById: user.id } });
    if (r.count === 0) throw new ConflictError("Este trabalho foi alterado em outra aba ou por outra pessoa. Recarregue a página para ver a versão atual.");
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.case.update", entityType: "portfolio_case", entityId: cid, before,
      after: { ...data, ...(before.status === "published" ? { confirmedNoClientData: true } : {}) } }, tx);
    return { version: version + 1 };
  });
}

export async function publishCase(user: SessionUser, caseId: string, opts: { confirmPrivacy: boolean }) {
  requirePermission(user, PERM);
  const cid = id(caseId, "Trabalho");
  if (opts.confirmPrivacy !== true) throw new ValidationError("Confirme que as fotos e os vídeos não mostram rosto, placa de carro, endereço nem dado do cliente (ou que o cliente autorizou) e não mostram a oficina.", "confirmPrivacy");
  return db.$transaction(async (tx) => {
    const c = await lockCase(tx, cid);
    if (!c) throw new NotFoundError("Trabalho");
    if (c.status === "published") return { changed: false };                // clique duplo / outra aba: já está publicado
    const counts = await tx.portfolioMedia.groupBy({ by: ["phase"], where: { caseId: cid }, _count: { _all: true } });
    const has = (p: PortfolioPhaseCode) => counts.some((x) => x.phase === p && x._count._all > 0);
    const missing = PORTFOLIO_PHASES.filter((p) => !has(p)).map((p) => PORTFOLIO_PHASE_LABEL[p].toLowerCase());
    if (missing.length) throw new ValidationError(`Para publicar, falta foto ou vídeo de ${missing.join(" e de ")}.`, "media");
    await tx.portfolioCase.update({ where: { id: cid }, data: { status: "published", publishedAt: new Date(), version: { increment: 1 }, updatedById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.case.publish", entityType: "portfolio_case", entityId: cid, after: { confirmedNoClientData: true } }, tx);
    return { changed: true };
  });
}

export async function unpublishCase(user: SessionUser, caseId: string) {
  requirePermission(user, PERM);
  const cid = id(caseId, "Trabalho");
  return db.$transaction(async (tx) => {
    const c = await lockCase(tx, cid);
    if (!c) throw new NotFoundError("Trabalho");
    if (c.status !== "published") return { changed: false };
    await tx.portfolioCase.update({ where: { id: cid }, data: { status: "draft", publishedAt: null, version: { increment: 1 }, updatedById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.case.unpublish", entityType: "portfolio_case", entityId: cid }, tx);
    return { changed: true };
  });
}

export async function moveCase(user: SessionUser, caseId: string, direction: "up" | "down") {
  requirePermission(user, PERM);
  const cid = id(caseId, "Trabalho");
  await db.$transaction(async (tx) => {
    await lockQueue(tx, "order");
    const all = await tx.portfolioCase.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, sortOrder: true } });
    const i = all.findIndex((c) => c.id === cid);
    if (i < 0) throw new NotFoundError("Trabalho");
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;                                    // já está na ponta
    [all[i], all[j]] = [all[j], all[i]];
    for (const [n, c] of all.entries()) if (c.sortOrder !== n) await tx.portfolioCase.update({ where: { id: c.id }, data: { sortOrder: n } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.case.reorder", entityType: "portfolio_case", entityId: cid, after: { direction, position: j + 1 } }, tx);
  });
}

/**
 * Exclui o trabalho (irreversível), em 3 passos (revisão do PR 1, achado 3):
 *  1) tira do AR e grava — a loja para de mostrar ANTES de qualquer arquivo sumir;
 *  2) apaga os arquivos (`remove` diz "deleted"/"absent" e LANÇA em erro de disco: o trabalho fica como rascunho e repetir é seguro);
 *  3) na trava, apaga o que ainda houver (inclusive arquivo que chegou no meio) e as linhas. Nunca a linha sem antes o arquivo (V-57).
 */
export async function deleteCase(user: SessionUser, caseId: string) {
  requirePermission(user, PERM);
  const cid = id(caseId, "Trabalho");
  const storage = getPrivateFileStorage();
  const keys = (m: { storageKey: string; posterKey: string | null }[]) => m.flatMap((x) => [x.storageKey, x.posterKey].filter((k): k is string => !!k));
  const first = await db.$transaction(async (tx) => {
    const c = await lockCase(tx, cid);
    if (!c) throw new NotFoundError("Trabalho");
    if (c.status === "published") {
      await tx.portfolioCase.update({ where: { id: cid }, data: { status: "draft", publishedAt: null, version: { increment: 1 }, updatedById: user.id } });
      await audit({ actorType: "user", actorId: user.id, action: "portfolio.case.unpublish", entityType: "portfolio_case", entityId: cid, after: { reason: "exclusão" } }, tx);
    }
    return { c, media: await tx.portfolioMedia.findMany({ where: { caseId: cid }, select: { storageKey: true, posterKey: true } }) };
  });
  for (const k of keys(first.media)) await storage.remove(k);
  await db.$transaction(async (tx) => {
    if (!(await lockCase(tx, cid))) return;                                   // outra aba já excluiu
    const late = await tx.portfolioMedia.findMany({ where: { caseId: cid }, select: { storageKey: true, posterKey: true } });
    for (const k of keys(late)) await storage.remove(k);                      // "absent" para o que já saiu no passo 2
    await tx.portfolioMedia.deleteMany({ where: { caseId: cid } });
    await tx.portfolioCase.delete({ where: { id: cid } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.case.delete", entityType: "portfolio_case", entityId: cid,
      before: { panelType: first.c.panel_type, status: first.c.status, media: late.length } }, tx);
  }, { timeout: 60_000 });
}

// ---------------------------------------------------------------- fotos e vídeos
const phaseSchema = z.enum(PORTFOLIO_PHASES, { message: "escolha Antes ou Depois." });
const altSchema = z.object({ alt: text(L.text.alt) });

/** Envio. Em trabalho PUBLICADO a foto vai à loja na hora: exige a mesma confirmação de publicar (D-3; revisão do PR 1, achado 2). */
export async function addMedia(user: SessionUser, caseId: string, input: { phase: unknown; file: PortfolioUpload; alt?: unknown; confirmPrivacy?: boolean }) {
  requirePermission(user, PERM);
  const cid = id(caseId, "Trabalho");
  const phase = parse(z.object({ phase: phaseSchema }), { phase: input.phase }).phase;
  const typedAlt = typeof input.alt === "string" && input.alt.trim() ? parse(altSchema, { alt: input.alt }).alt : null;
  const f = input.file; const isVideo = f.kind === "video";
  const storage = getPrivateFileStorage();
  const key = `portfolio/${cid}/${randomUUID()}.${f.ext}`;
  const posterKey = isVideo ? `portfolio/${cid}/${randomUUID()}.${f.poster.ext}` : null;
  const stored: string[] = [];
  try {
    await storage.put(key, f.data); stored.push(key);
    if (isVideo && posterKey) { await storage.put(posterKey, f.poster.data); stored.push(posterKey); }
    return await db.$transaction(async (tx) => {
      await lockQueue(tx, "media");
      const c = await lockCase(tx, cid);
      if (!c) throw new NotFoundError("Trabalho");
      const live = c.status === "published";
      if (live && input.confirmPrivacy !== true)
        throw new ValidationError("Este trabalho está publicado: o arquivo vai para a loja na hora. Marque a confirmação de que ele não mostra rosto, placa de carro, endereço nem dado do cliente (ou que o cliente autorizou) e não mostra a oficina.", "confirmPrivacy");
      const same = await tx.portfolioMedia.count({ where: { caseId: cid, contentType: isVideo ? "video/mp4" : { not: "video/mp4" } } });
      const max = isVideo ? L.maxVideosPerCase : L.maxPhotosPerCase;
      if (same >= max) throw new ValidationError(`Cada trabalho aceita até ${max} ${isVideo ? "vídeos" : "fotos"}.`, "file");
      const size = f.data.length + (isVideo ? f.poster.data.length : 0);
      const used = await tx.portfolioMedia.aggregate({ _sum: { bytes: true, posterBytes: true } });
      if ((used._sum.bytes ?? 0) + (used._sum.posterBytes ?? 0) + size > L.totalMaxBytes)
        throw new ValidationError(`O espaço para os trabalhos acabou (${Math.round(L.totalMaxBytes / 1024 / 1024)} MB). Apague fotos ou vídeos antigos.`, "file");
      const last = await tx.portfolioMedia.aggregate({ where: { caseId: cid, phase }, _max: { sortOrder: true } });
      const row = await tx.portfolioMedia.create({ data: {
        caseId: cid, phase, contentType: f.contentType, storageKey: key, posterKey, bytes: f.data.length, posterBytes: isVideo ? f.poster.data.length : null,
        width: f.width, height: f.height, durationMs: isVideo ? f.durationMs : null, sortOrder: (last._max.sortOrder ?? -1) + 1,
        alt: typedAlt ?? `${PORTFOLIO_PHASE_LABEL[phase]} — ${c.panel_type}`.slice(0, L.text.alt),
      }, select: { id: true } });
      await audit({ actorType: "user", actorId: user.id, action: "portfolio.media.add", entityType: "portfolio_media", entityId: row.id,
        after: { caseId: cid, phase, contentType: f.contentType, bytes: size, ...(isVideo ? { durationMs: f.durationMs } : {}), ...(live ? { confirmedNoClientData: true } : {}) } }, tx);
      return row;
    });
  } catch (e) {
    for (const k of stored) await storage.delete(k).catch(() => undefined);   // nada órfão
    throw e;
  }
}

async function lockMedia(tx: Tx, mediaId: string) {
  const m = await tx.portfolioMedia.findUnique({ where: { id: mediaId }, select: { id: true, caseId: true, phase: true, storageKey: true, posterKey: true, alt: true } });
  if (!m) throw new NotFoundError("Foto ou vídeo");
  const c = await lockCase(tx, m.caseId);
  if (!c) throw new NotFoundError("Trabalho");
  return { m, c };
}

/**
 * Remove a foto/vídeo (e a capa). Irreversível. Publicado não fica sem antes ou sem depois. Ordem (revisões do #128): na MESMA transação,
 * a linha sai, depois o arquivo PRINCIPAL (vídeo/foto) — se ele falhar, a transação volta e nada mudou. Depois do principal, a capa:
 * até 3 tentativas; se mesmo assim falhar, a linha sai de vez (nunca uma linha apontando para um arquivo apagado) e a capa que ficou no
 * disco vai para a auditoria (`portfolio.media.file_pending`, com a chave) para a limpeza manual, e o painel avisa.
 */
export async function removeMedia(user: SessionUser, mediaId: string) {
  requirePermission(user, PERM);
  const mid = id(mediaId, "Foto ou vídeo");
  const storage = getPrivateFileStorage();
  let pending: string | null = null;
  await db.$transaction(async (tx) => {
    const { m, c } = await lockMedia(tx, mid);
    if (c.status === "published" && (await tx.portfolioMedia.count({ where: { caseId: m.caseId, phase: m.phase } })) <= 1)
      throw new ValidationError(`Esta é a última foto ou vídeo de “${PORTFOLIO_PHASE_LABEL[m.phase as PortfolioPhaseCode]}” de um trabalho publicado. Tire do ar antes, ou envie outra primeiro.`, "media");
    await tx.portfolioMedia.delete({ where: { id: mid } });
    await storage.remove(m.storageKey);                                          // falhou aqui = volta tudo
    if (m.posterKey) {
      let ok = false;
      for (let i = 0; i < 3 && !ok; i++) ok = await storage.remove(m.posterKey).then(() => true, () => false);
      if (!ok) pending = m.posterKey;
    }
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.media.remove", entityType: "portfolio_media", entityId: mid, before: { caseId: m.caseId, phase: m.phase } }, tx);
    if (pending) await audit({ actorType: "user", actorId: user.id, action: "portfolio.media.file_pending", entityType: "portfolio_media", entityId: mid, after: { key: pending } }, tx);
  });
  if (pending) throw new ValidationError("O arquivo foi removido, mas a capa do vídeo não pôde ser apagada do servidor agora. Ela ficou anotada para limpeza; avise o suporte.", "media");
}

/**
 * TROCAR A CAPA de um vídeo já enviado (TRABALHOS_E_MANUTENCAO.md §12): um quadro do próprio vídeo, escolhido no painel, ou uma foto —
 * sempre validada pelo CONTEÚDO antes de chegar aqui (`validatePortfolioPoster`). Mesmas regras do envio: só `portfolio.write`; trabalho
 * PUBLICADO pede a confirmação de que não aparece cliente nem oficina (a capa vai à loja na hora — D-3); teto de espaço com a troca
 * (nova − antiga). Ordem: grava a capa nova → troca a linha sob trava → apaga a antiga (3 tentativas; se falhar, fica anotada na
 * auditoria `portfolio.media.file_pending`, como no remover). Falhou antes de trocar a linha = a capa nova sai do disco (nada órfão).
 */
export async function replacePoster(user: SessionUser, caseId: string, mediaId: string, input: { poster: PortfolioImage; confirmPrivacy?: boolean }) {
  requirePermission(user, PERM);
  const cid = id(caseId, "Trabalho"); const mid = id(mediaId, "Foto ou vídeo");
  const storage = getPrivateFileStorage();
  const key = `portfolio/${cid}/${randomUUID()}.${input.poster.ext}`;
  await storage.put(key, input.poster.data);
  let old = "";
  try {
    old = await db.$transaction(async (tx) => {
      await lockQueue(tx, "media");
      const { m, c } = await lockMedia(tx, mid);
      if (m.caseId !== cid) throw new NotFoundError("Foto ou vídeo");
      if (!m.posterKey) throw new ValidationError("Só vídeo tem capa.", "media");
      const live = c.status === "published";
      if (live && input.confirmPrivacy !== true)
        throw new ValidationError("Este trabalho está publicado: a capa vai para a loja na hora. Marque a confirmação de que ela não mostra rosto, placa de carro, endereço nem dado do cliente (ou que o cliente autorizou) e não mostra a oficina.", "confirmPrivacy");
      const before = await tx.portfolioMedia.findUniqueOrThrow({ where: { id: mid }, select: { posterBytes: true } });
      const used = await tx.portfolioMedia.aggregate({ _sum: { bytes: true, posterBytes: true } });
      if ((used._sum.bytes ?? 0) + (used._sum.posterBytes ?? 0) - (before.posterBytes ?? 0) + input.poster.data.length > L.totalMaxBytes)
        throw new ValidationError(`O espaço para os trabalhos acabou (${Math.round(L.totalMaxBytes / 1024 / 1024)} MB). Apague fotos ou vídeos antigos.`, "file");
      await tx.portfolioMedia.update({ where: { id: mid }, data: { posterKey: key, posterBytes: input.poster.data.length } });
      await audit({ actorType: "user", actorId: user.id, action: "portfolio.media.poster", entityType: "portfolio_media", entityId: mid,
        before: { posterBytes: before.posterBytes }, after: { caseId: cid, posterBytes: input.poster.data.length, ...(live ? { confirmedNoClientData: true } : {}) } }, tx);
      return m.posterKey;
    });
  } catch (e) {
    await storage.delete(key).catch(() => undefined);                           // nada órfão
    throw e;
  }
  let removed = false;
  for (let i = 0; i < 3 && !removed; i++) removed = await storage.remove(old).then(() => true, () => false);
  if (!removed) await audit({ actorType: "user", actorId: user.id, action: "portfolio.media.file_pending", entityType: "portfolio_media", entityId: mid, after: { key: old } });
  return { id: mid, oldPosterPending: !removed };
}

export async function updateMedia(user: SessionUser, mediaId: string, input: unknown) {
  requirePermission(user, PERM);
  const mid = id(mediaId, "Foto ou vídeo");
  const { alt } = parse(altSchema, input);
  await db.$transaction(async (tx) => {
    const { m } = await lockMedia(tx, mid);
    await tx.portfolioMedia.update({ where: { id: mid }, data: { alt } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.media.update", entityType: "portfolio_media", entityId: mid, before: { alt: m.alt }, after: { alt } }, tx);
  });
}

export async function moveMedia(user: SessionUser, mediaId: string, direction: "up" | "down") {
  requirePermission(user, PERM);
  const mid = id(mediaId, "Foto ou vídeo");
  await db.$transaction(async (tx) => {
    const { m } = await lockMedia(tx, mid);
    const all = await tx.portfolioMedia.findMany({ where: { caseId: m.caseId, phase: m.phase }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, sortOrder: true } });
    const i = all.findIndex((x) => x.id === mid); const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;
    [all[i], all[j]] = [all[j], all[i]];
    for (const [n, x] of all.entries()) if (x.sortOrder !== n) await tx.portfolioMedia.update({ where: { id: x.id }, data: { sortOrder: n } });
    await audit({ actorType: "user", actorId: user.id, action: "portfolio.media.reorder", entityType: "portfolio_media", entityId: mid, after: { direction, position: j + 1 } }, tx);
  });
}

// ---------------------------------------------------------------- arquivo (rotas do painel e da loja)
/** Painel: qualquer trabalho (rascunho também). O tipo vem do banco, nunca da extensão. */
export async function readMediaForAdmin(user: SessionUser, mediaId: string, variant: "file" | "poster") {
  requirePermission(user, PERM);
  const m = await db.portfolioMedia.findUnique({ where: { id: id(mediaId, "Foto ou vídeo") }, select: { storageKey: true, posterKey: true, contentType: true } });
  if (!m || (variant === "poster" && !m.posterKey)) throw new NotFoundError("Foto ou vídeo");
  const key = variant === "poster" ? m.posterKey! : m.storageKey;
  return { key, contentType: variant === "poster" ? posterType(key) : m.contentType, source: () => mediaSource(key) };
}

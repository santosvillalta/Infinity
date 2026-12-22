/**
 * VÍDEOS DE PRODUTO — painel. Desenho, cenários de falha e rollback: docs/03-funcionalidades/VIDEO_NO_PRODUTO.md. Molde: `portfolio.service.ts`.
 *  - `products.write` checada AQUI em toda função (a tela e o middleware são a 2ª barreira);
 *  - arquivos no armazenamento PRIVADO, chave gerada no servidor (`product-videos/<produto>/<uuid>.<ext>`); a tela nunca vê a chave;
 *  - gravar: arquivo primeiro, linha depois, sob trava (a linha do produto e uma fila só para o teto de espaço); se o banco recusar, o arquivo
 *    sai na hora (nada órfão);
 *  - apagar: a linha e o arquivo na MESMA transação (se o disco falhar, volta tudo); a capa tem 3 tentativas e, se ficar, vai para a auditoria;
 *  - NADA aqui toca em `product_images`, preço, estoque nem publicação: o vídeo é só um complemento da galeria.
 * A leitura PÚBLICA fica em `product-videos.public-repo.ts`.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { mediaSource, posterType } from "@/modules/portfolio/portfolio-files";
import { productVideoLimits as L } from "@config/product-videos";
import type { ProductVideoUpload } from "./product-video-validate";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
const PERM = "products.write" as const;
const uuid = z.string().uuid();
/** UUID em minúsculas (a chave do arquivo só aceita minúsculas); qualquer outra coisa = não encontrado. */
const id = (raw: unknown, what: string) => { const v = typeof raw === "string" ? raw.toLowerCase() : raw; if (!uuid.safeParse(v).success) throw new NotFoundError(what); return v as string; };
const altSchema = z.object({ alt: z.string({ message: "escreva uma descrição." }).trim().min(1, "escreva uma descrição.").max(L.altMax, `use até ${L.altMax} caracteres.`) });
function parseAlt(input: unknown) {
  const r = altSchema.safeParse(input);
  if (r.success) return r.data.alt;
  throw new ValidationError(`Descrição do vídeo: ${r.error.issues[0]?.message ?? "valor inválido."}`, "alt");
}
const lockProduct = async (tx: Tx, productId: string) =>
  (await tx.$queryRaw<{ id: string; name: string }[]>`SELECT id, name FROM products WHERE id = ${productId}::uuid AND deleted_at IS NULL FOR UPDATE`)[0];
/** uma fila só para o teto de espaço (envios são raros; nada de corrida entre dois cadastros) */
const lockQueue = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('product-videos.space'))`;

/** Lista do painel (a ordem é a da galeria). Sem a chave do arquivo. */
export async function listVideosForAdmin(user: SessionUser, productId: string) {
  requirePermission(user, PERM);
  return db.productVideo.findMany({ where: { productId: id(productId, "Produto") }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { id: true, alt: true, bytes: true, posterBytes: true, width: true, height: true, durationMs: true } });
}

export async function addVideo(user: SessionUser, productId: string, input: { file: ProductVideoUpload; alt?: unknown }) {
  requirePermission(user, PERM);
  const pid = id(productId, "Produto");
  const typedAlt = typeof input.alt === "string" && input.alt.trim() ? parseAlt({ alt: input.alt }) : null;
  const f = input.file;
  const storage = getPrivateFileStorage();
  const key = `product-videos/${pid}/${randomUUID()}.${f.ext}`;
  const posterKey = `product-videos/${pid}/${randomUUID()}.${f.poster.ext}`;
  const stored: string[] = [];
  try {
    await storage.put(key, f.data); stored.push(key);
    await storage.put(posterKey, f.poster.data); stored.push(posterKey);
    return await db.$transaction(async (tx) => {
      await lockQueue(tx);
      const p = await lockProduct(tx, pid);
      if (!p) throw new NotFoundError("Produto");
      if ((await tx.productVideo.count({ where: { productId: pid } })) >= L.maxPerProduct)
        throw new ValidationError(`Cada produto aceita até ${L.maxPerProduct} vídeos. Remova um para enviar outro.`, "file");
      const size = f.data.length + f.poster.data.length;
      const used = await tx.productVideo.aggregate({ _sum: { bytes: true, posterBytes: true } });
      if ((used._sum.bytes ?? 0) + (used._sum.posterBytes ?? 0) + size > L.totalMaxBytes)
        throw new ValidationError(`O espaço para vídeos de produto acabou (${Math.round(L.totalMaxBytes / 1024 / 1024)} MB). Apague vídeos antigos.`, "file");
      const last = await tx.productVideo.aggregate({ where: { productId: pid }, _max: { sortOrder: true } });
      const row = await tx.productVideo.create({ data: {
        productId: pid, storageKey: key, posterKey, bytes: f.data.length, posterBytes: f.poster.data.length, width: f.width, height: f.height,
        durationMs: f.durationMs, sortOrder: (last._max.sortOrder ?? -1) + 1, alt: typedAlt ?? `Vídeo do produto: ${p.name}`.slice(0, L.altMax),
      }, select: { id: true } });
      await audit({ actorType: "user", actorId: user.id, action: "product.video.add", entityType: "product", entityId: pid,
        after: { videoId: row.id, bytes: size, durationMs: f.durationMs } }, tx);
      return row;
    });
  } catch (e) {
    for (const k of stored) await storage.delete(k).catch(() => undefined);   // nada órfão
    throw e;
  }
}

async function lockVideo(tx: Tx, videoId: string) {
  const v = await tx.productVideo.findUnique({ where: { id: videoId }, select: { id: true, productId: true, storageKey: true, posterKey: true, alt: true } });
  if (!v) throw new NotFoundError("Vídeo");
  if (!(await lockProduct(tx, v.productId))) throw new NotFoundError("Produto");
  return v;
}

/**
 * Remove o vídeo (e a capa). Irreversível. PRIMEIRO o banco: a linha sai e a auditoria (com as chaves dos arquivos) é gravada na mesma
 * transação; falhou = nada mudou e os arquivos continuam lá. SÓ DEPOIS do commit os arquivos saem do disco (até 3 tentativas cada): assim
 * nunca há linha apontando para arquivo apagado. O que o disco recusar vai para a auditoria (`product.video.file_pending`, com a chave) e o
 * painel avisa; se o processo cair no meio, as chaves já estão na auditoria `product.video.remove`.
 */
export async function removeVideo(user: SessionUser, videoId: string, opts: { productId?: string } = {}) {
  requirePermission(user, PERM);
  const vid = id(videoId, "Vídeo");
  const storage = getPrivateFileStorage();
  const gone = await db.$transaction(async (tx) => {
    const v = await lockVideo(tx, vid);
    if (opts.productId && v.productId !== opts.productId.toLowerCase()) throw new NotFoundError("Vídeo");
    await tx.productVideo.delete({ where: { id: vid } });
    await audit({ actorType: "user", actorId: user.id, action: "product.video.remove", entityType: "product", entityId: v.productId, before: { videoId: vid, storageKey: v.storageKey, posterKey: v.posterKey } }, tx);
    return v;
  });
  let pending = false;
  for (const key of [gone.storageKey, gone.posterKey]) {
    let ok = false;
    for (let i = 0; i < 3 && !ok; i++) ok = await storage.remove(key).then(() => true, () => false);
    if (ok) continue;
    pending = true;
    await audit({ actorType: "user", actorId: user.id, action: "product.video.file_pending", entityType: "product", entityId: gone.productId, after: { key } });
  }
  if (pending) throw new ValidationError("O vídeo foi removido, mas um arquivo dele não pôde ser apagado do servidor agora. Ele ficou anotado para limpeza; avise o suporte.", "media");
}

export async function updateVideoAlt(user: SessionUser, videoId: string, input: unknown, opts: { productId?: string } = {}) {
  requirePermission(user, PERM);
  const vid = id(videoId, "Vídeo");
  const alt = parseAlt(input);
  await db.$transaction(async (tx) => {
    const v = await lockVideo(tx, vid);
    if (opts.productId && v.productId !== opts.productId.toLowerCase()) throw new NotFoundError("Vídeo");
    await tx.productVideo.update({ where: { id: vid }, data: { alt } });
    await audit({ actorType: "user", actorId: user.id, action: "product.video.update", entityType: "product", entityId: v.productId, before: { alt: v.alt }, after: { alt } }, tx);
  });
}

export async function moveVideo(user: SessionUser, videoId: string, direction: "up" | "down", opts: { productId?: string } = {}) {
  requirePermission(user, PERM);
  const vid = id(videoId, "Vídeo");
  await db.$transaction(async (tx) => {
    const v = await lockVideo(tx, vid);
    if (opts.productId && v.productId !== opts.productId.toLowerCase()) throw new NotFoundError("Vídeo");
    const all = await tx.productVideo.findMany({ where: { productId: v.productId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, sortOrder: true } });
    const i = all.findIndex((x) => x.id === vid); const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;
    [all[i], all[j]] = [all[j], all[i]];
    for (const [n, x] of all.entries()) if (x.sortOrder !== n) await tx.productVideo.update({ where: { id: x.id }, data: { sortOrder: n } });
    await audit({ actorType: "user", actorId: user.id, action: "product.video.reorder", entityType: "product", entityId: v.productId, after: { videoId: vid, direction, position: j + 1 } }, tx);
  });
}

/** Painel: qualquer produto (rascunho também). O tipo vem do banco/da extensão que o servidor escolheu, nunca do nome enviado. */
export async function readVideoForAdmin(user: SessionUser, videoId: string, variant: "file" | "poster") {
  requirePermission(user, PERM);
  const m = await db.productVideo.findUnique({ where: { id: id(videoId, "Vídeo") }, select: { storageKey: true, posterKey: true } });
  if (!m) throw new NotFoundError("Vídeo");
  const key = variant === "poster" ? m.posterKey : m.storageKey;
  return { key, contentType: variant === "poster" ? posterType(key) : "video/mp4", source: () => mediaSource(key) };
}

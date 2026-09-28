/**
 * FOTOS DO CLIENTE no pós-venda (Etapa 25). Mesmas defesas da manutenção guiada (24A.4):
 *  - só na PRÓPRIA solicitação (dono no where) e enquanto ela está em andamento;
 *  - tipo verificado pelo CONTEÚDO (JPEG/PNG/WebP), metadados (EXIF/GPS…) removidos, tamanho/quantidade em config;
 *  - chave gerada no servidor (nome original nunca vira caminho); armazenamento PRIVADO; leitura só pelo servidor;
 *  - falha ao gravar no banco apaga os arquivos já gravados; limite total por solicitação sob FOR UPDATE.
 * Nunca vai para analytics/log: conteúdo, nome do arquivo, texto do cliente.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { InvalidImageError, sanitizeImage } from "@/modules/quotes/image-sanitize";
import { ACTIVE_AFTER_SALES } from "@config/after-sales";
import { returnsConfig } from "@config/returns";

const limiter = createRateLimiter(returnsConfig.attachmentRate);
export function resetAttachmentLimiterForTests(customerId: string) { limiter.reset(`anexo:${customerId}`); }

export async function addAfterSalesAttachments(customerId: string, requestIdRaw: unknown, photos: { bytes: Buffer }[]) {
  const requestId = z.string().uuid().parse(requestIdRaw);
  if (!photos.length) throw new ValidationError("Escolha ao menos uma foto.", "photos");
  if (photos.length > returnsConfig.attachments.maxFiles) throw new ValidationError(`Envie no máximo ${returnsConfig.attachments.maxFiles} fotos.`, "photos");
  if (photos.some((p) => p.bytes.length > returnsConfig.attachments.maxBytes)) throw new ValidationError(`Cada foto pode ter até ${Math.round(returnsConfig.attachments.maxBytes / 1024 / 1024)} MB.`, "photos");
  // dono ANTES de qualquer trabalho com o arquivo
  const req = await db.afterSalesRequest.findFirst({ where: { id: requestId, customerId }, select: { id: true, orderId: true } });
  if (!req) throw new NotFoundError("Solicitação");
  if (!limiter.hit(`anexo:${customerId}`).allowed) throw new ValidationError("Muitos envios seguidos. Tente de novo mais tarde.", "photos");
  const clean = photos.map((p, i) => {
    try { return sanitizeImage(p.bytes); } catch (e) { if (e instanceof InvalidImageError) throw new ValidationError(`A foto ${i + 1} não é uma imagem válida (use JPG, PNG ou WebP).`, "photos"); throw e; }
  });
  const storage = getPrivateFileStorage();
  const stored = clean.map((c) => ({ ...c, key: `after-sales/${req.id}/${randomUUID()}.${c.ext}` }));
  for (const s of stored) await storage.put(s.key, s.data);
  try {
    return await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${req.orderId}::uuid FOR UPDATE`;
      const [r] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM after_sales_requests WHERE id = ${req.id}::uuid FOR UPDATE`;
      const rc = await tx.returnCase.findUnique({ where: { afterSalesRequestId: req.id }, select: { status: true } });
      const open = (ACTIVE_AFTER_SALES as readonly string[]).includes(r.status) || (rc && !["resolved", "cancelled"].includes(rc.status));
      if (!open) throw new ValidationError("Esta solicitação já foi encerrada — fale com o atendimento.", "photos");
      const count = await tx.afterSalesAttachment.count({ where: { afterSalesRequestId: req.id } });
      if (count + stored.length > returnsConfig.attachments.maxFiles) throw new ValidationError(`Cada solicitação aceita até ${returnsConfig.attachments.maxFiles} fotos (já há ${count}).`, "photos");
      await tx.afterSalesAttachment.createMany({ data: stored.map((s) => ({ afterSalesRequestId: req.id, customerId, storageKey: s.key, contentType: s.type, sizeBytes: s.data.length })) });
      await audit({ actorType: "customer", actorId: customerId, action: "after_sales.attachment.added", entityType: "after_sales_request", entityId: req.id, after: { count: stored.length } }, tx);
      return { added: stored.length, total: count + stored.length };
    });
  } catch (e) {
    for (const s of stored) await storage.delete(s.key).catch(() => undefined);                  // nada órfão
    throw e;
  }
}

/** Lista SEM chave de armazenamento (só id, tipo, data). Cliente: só as próprias. */
export async function listAttachments(requestId: string, owner?: { customerId: string }) {
  return db.afterSalesAttachment.findMany({ where: { afterSalesRequestId: requestId, ...(owner ? { customerId: owner.customerId } : {}) }, orderBy: { createdAt: "asc" },
    select: { id: true, contentType: true, sizeBytes: true, createdAt: true } });
}

/** Leitura: dono (cliente) OU painel (orders.read). Qualquer outro caso → null (404 genérico na rota). */
export async function readAttachment(who: { customerId: string } | { user: SessionUser }, id: string) {
  if (!z.string().uuid().safeParse(id).success) return null;
  if ("user" in who) requirePermission(who.user, "orders.read");
  const a = await db.afterSalesAttachment.findFirst({ where: { id, ...("customerId" in who ? { customerId: who.customerId } : {}) }, select: { storageKey: true, contentType: true } });
  if (!a) return null;
  const body = await getPrivateFileStorage().get(a.storageKey);
  return body ? { body, contentType: a.contentType } : null;
}

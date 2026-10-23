/**
 * MANUTENÇÃO GUIADA — Etapa 24A.4.
 * Uma solicitação de avaliação é um ORÇAMENTO comum (`quotes`, kind = maintenance) — mesma numeração, estados,
 * painel e acompanhamento em /orcamento. Nada de segunda fonte de verdade.
 *  - sintomas = CÓDIGOS da taxonomia (config/maintenance.ts), gravados em `quote_issues`; não é diagnóstico;
 *  - dados do painel opcionais em `quote_maintenance`; texto livre em `quotes.message` (sem marcação, exibido escapado);
 *  - fotos: tipo pelo conteúdo, metadados removidos, chave gerada aqui, armazenamento PRIVADO (`quote_attachments`);
 *  - schema `.strict()`: campo extra é recusado (sem mass assignment); preço/estado/origem nunca vêm do cliente.
 */
import { randomUUID } from "node:crypto";
import { notifyOwnerQuoteRequest } from "@/modules/notifications/owner-notices";
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getSetting } from "@/modules/settings/settings.service";
import { endOfStoreDayAfter } from "@/lib/dates";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { AFFECTED_MODULES, ISSUE_CODES, issueByCode, maintenanceLimits, PANEL_ENVIRONMENTS } from "@config/maintenance";
import { hitPublicQuoteAttempt, hitPublicQuoteRequest, peekPublicQuoteRequest, publicQuoteRefused, recalcQuote } from "./quotes.service";
import { InvalidImageError, sanitizeImage } from "./image-sanitize";
import { notAnonymized } from "@/lib/anonymized-email";

/** Remove caracteres de controle (mantém quebra de linha) e excesso de linhas em branco. */
export function cleanFreeText(v: string): string {
  return Array.from(v, (ch) => { const c = ch.charCodeAt(0); return (c < 32 && c !== 10) || c === 127 ? " " : ch; }).join("")
    .replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").replace(/[ \t]+/g, " ").trim();
}
const text = (max: number) => z.string().transform(cleanFreeText).pipe(z.string().max(max)).optional().transform((v) => v || undefined);
const envCodes = PANEL_ENVIRONMENTS.map((e) => e.code) as [string, ...string[]];
const modCodes = AFFECTED_MODULES.map((e) => e.code) as [string, ...string[]];

export const maintenanceRequestSchema = z.object({
  issues: z.array(z.string()).min(1, "Escolha pelo menos uma opção — pode ser \"Não sei identificar\".").max(maintenanceLimits.maxIssues)
    .refine((xs) => xs.every((c) => ISSUE_CODES.includes(c)), "Opção de problema inválida.")
    .transform((xs) => [...new Set(xs)]),
  details: text(maintenanceLimits.maxDetailsChars),
  panel: z.object({
    model: text(120), brand: text(80), pitch: text(20),
    environment: z.enum(envCodes).optional(), affectedModules: z.enum(modCodes).optional(),
  }).strict().default({}),
  contact: z.object({
    name: z.string().transform(cleanFreeText).pipe(z.string().min(2, "Informe seu nome.").max(120)),
    phone: z.string().transform((v) => v.replace(/\D/g, "")).pipe(z.string().min(10, "Informe um telefone/WhatsApp com DDD.").max(13, "Telefone inválido.")),
    email: z.string().trim().toLowerCase().email("Informe um e-mail válido.").max(160).refine(notAnonymized, "Informe um e-mail válido."),
  }).strict(),
  idempotencyKey: z.string().uuid().optional(),
}).strict();
export type MaintenanceRequest = z.infer<typeof maintenanceRequestSchema>;

export type IncomingPhoto = { bytes: Buffer };

/** Reenvio do MESMO pedido (mesma `idempotencyKey`) → a mesma solicitação. */
async function findRequestedMaintenance(idempotencyKey: string) {
  const seen = await db.auditLog.findFirst({ where: { entityType: "quote", action: "quote.maintenance_requested", after: { path: ["idempotencyKey"], equals: idempotencyKey } } });
  if (!seen?.entityId) return null;
  const q = await db.quote.findUnique({ where: { id: seen.entityId }, select: { number: true } });
  return q ? { quoteNumber: String(q.number), reused: true, groups: [] as string[] } : null;
}

/**
 * Envio pelo formulário PÚBLICO (revisão do trilho, A2): conta na MESMA cota do pedido de orçamento — é um orçamento —
 * por IP confiável e por e-mail. Ordem: formulário → CONTA a tentativa (teto do custo, antes do banco e da leitura das fotos)
 * → reenvio do mesmo pedido (devolve o número mesmo com a cota de criação esgotada) → cota de criação já esgotada? → fotos
 * validadas e limpas (foto recusada não gasta a criação) → CONTA a criação → grava.
 */
export async function requestPublicMaintenance(raw: unknown, photos: IncomingPhoto[], ctx: { ip: string | null }) {
  const input = maintenanceRequestSchema.parse(raw);
  const attempt = hitPublicQuoteAttempt(input.contact.email, ctx.ip);
  if (!attempt.allowed) throw await publicQuoteRefused("tentativas", attempt, input.contact.email, ctx.ip);
  const again = input.idempotencyKey ? await findRequestedMaintenance(input.idempotencyKey) : null;
  if (again) return again;
  const wait = peekPublicQuoteRequest(input.contact.email, ctx.ip);
  if (!wait.allowed) throw await publicQuoteRefused("criacao", wait, input.contact.email, ctx.ip);
  const clean = cleanPhotos(photos);
  const hit = hitPublicQuoteRequest(input.contact.email, ctx.ip);
  if (!hit.allowed) throw await publicQuoteRefused("criacao", hit, input.contact.email, ctx.ip);
  return createMaintenance(input, clean, { notifyOwner: true });
}

/** Cria a solicitação. Fotos validadas/limpas ANTES de qualquer gravação; falha no banco apaga o que foi salvo. */
export async function requestMaintenance(raw: unknown, photos: IncomingPhoto[] = []) {
  const input = maintenanceRequestSchema.parse(raw);
  const clean = cleanPhotos(photos);
  if (input.idempotencyKey) {
    const again = await findRequestedMaintenance(input.idempotencyKey);
    if (again) return again;
  }
  return createMaintenance(input, clean);
}

/** Quantidade, tamanho e CONTEÚDO de cada foto (tipo real, metadados removidos) — falha antes de qualquer gravação. */
function cleanPhotos(photos: IncomingPhoto[]) {
  if (photos.length > maintenanceLimits.maxPhotos) throw new ValidationError(`Envie no máximo ${maintenanceLimits.maxPhotos} fotos.`, "photos");
  return photos.map((p, i) => {
    if (p.bytes.length === 0) throw new ValidationError(`A foto ${i + 1} está vazia.`, "photos");
    if (p.bytes.length > maintenanceLimits.maxPhotoBytes) throw new ValidationError(`A foto ${i + 1} passa de ${Math.round(maintenanceLimits.maxPhotoBytes / 1024 / 1024)} MB.`, "photos");
    try { return sanitizeImage(p.bytes); } catch (e) { if (e instanceof InvalidImageError) throw new ValidationError(`A foto ${i + 1} não é uma imagem válida (use JPG, PNG ou WebP).`, "photos"); throw e; }
  });
}

async function createMaintenance(input: MaintenanceRequest, clean: ReturnType<typeof cleanPhotos>, opts: { notifyOwner?: boolean } = {}) {
  // chaves geradas aqui — nada do nome/caminho do cliente
  const folder = `maintenance/${new Date().toISOString().slice(0, 7)}/${randomUUID()}`;
  const stored = clean.map((c) => ({ key: `${folder}/${randomUUID()}.${c.ext}`, ...c }));
  const storage = getPrivateFileStorage();
  try {
    for (const s of stored) await storage.put(s.key, s.data);
    const validDays = await getSetting<number>("quotes.default_validity_days", 7);
    const customer = await db.customer.findUnique({ where: { email: input.contact.email }, select: { id: true } });
    const panel = input.panel;
    const hasPanel = Object.values(panel).some((v) => v != null);
    const groups = [...new Set(input.issues.map((c) => issueByCode(c)!.group))];
    const quote = await db.$transaction(async (tx) => {
      const q = await tx.quote.create({ data: {
        kind: "maintenance", source: "site", status: "new_", customerId: customer?.id ?? null,
        name: input.contact.name, email: input.contact.email, phone: input.contact.phone, message: input.details ?? null,
        validUntil: endOfStoreDayAfter(validDays),
        items: { create: [{ description: maintenanceLimits.quoteItemDescription, quantity: 1, unitPriceCents: null, totalCents: null }] },
        issues: { createMany: { data: input.issues.map((c) => ({ issueCode: c, groupCode: issueByCode(c)!.group })) } },
        ...(hasPanel ? { maintenance: { create: { panelModel: panel.model ?? null, brand: panel.brand ?? null, pitch: panel.pitch ?? null, environment: panel.environment ?? null, affectedModules: panel.affectedModules ?? null } } } : {}),
        attachments: { createMany: { data: stored.map((s) => ({ kind: "photo", storageKey: s.key, contentType: s.type, sizeBytes: s.data.length })) } },
      } });
      await recalcQuote(q.id, tx);
      await audit({ actorType: "customer", action: "quote.maintenance_requested", entityType: "quote", entityId: q.id,
        after: { number: String(q.number), issues: input.issues, photos: stored.length, idempotencyKey: input.idempotencyKey ?? null } }, tx);
      return q;
    });
    // aviso ao dono de NOVO pedido de manutenção (só o pedido público; uma vez; falha não afeta o pedido do cliente)
    if (opts.notifyOwner) await notifyOwnerQuoteRequest(quote.id).catch(() => undefined);
    return { quoteNumber: String(quote.number), reused: false, groups };
  } catch (e) {
    await Promise.all(stored.map((s) => storage.delete(s.key)));     // sem arquivo órfão
    throw e;
  }
}

/** Painel: lê um anexo — só com permissão de orçamentos. Id inexistente = "não encontrado" (sem distinguir). */
export async function readQuoteAttachment(user: SessionUser, attachmentId: string) {
  requirePermission(user, "quotes.write");
  if (!z.string().uuid().safeParse(attachmentId).success) throw new NotFoundError("Anexo");
  const a = await db.quoteAttachment.findUnique({ where: { id: attachmentId }, select: { storageKey: true, contentType: true } });
  if (!a) throw new NotFoundError("Anexo");
  const data = await getPrivateFileStorage().get(a.storageKey);
  if (!data) throw new NotFoundError("Anexo");
  return { data, contentType: a.contentType };
}

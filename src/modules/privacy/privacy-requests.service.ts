/**
 * LGPD, PR-L4 — registro dos pedidos do titular (G-12; docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §3). Quem pediu, o quê, quando,
 * prazo (recebido + 15 dias) e situação. Gravam aqui: a tela do painel (`privacy.manage`, código do celular de novo), os comandos
 * `ops:privacy-export`/`ops:privacy-anonymize` e (depois) a Minha conta do PR-L3 (`channel: "account"`).
 *  - NUNCA o e-mail real: só a máscara (`a***@dominio`) e o HMAC do e-mail normalizado — o registro sobrevive à anonimização, e o
 *    e-mail desfaria a anonimização. Identificar a pessoa = HMAC IGUAL (comparação exata; nunca ILIKE/contains — V-55);
 *  - NUNCA texto livre da equipe: `detail` é escrito só pelo sistema (contagens, motivos com número de pedido).
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import type { PrismaClient } from "@/generated/prisma/client";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { notAnonymized } from "@/lib/anonymized-email";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { audit } from "@/modules/audit/audit.service";
import { auditEmailRef } from "@/modules/customers/customer-auth.service";
import { maskEmail } from "@/modules/quotes/quote-notice";

type Client = Prisma.TransactionClient | PrismaClient;

export const REQUEST_KINDS = ["confirmation", "access", "export", "correction", "anonymize", "other"] as const;
export const REQUEST_CHANNELS = ["email", "panel", "terminal", "account"] as const;
export const REQUEST_STATUSES = ["open", "in_progress", "done", "refused", "cancelled"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export type RequestChannel = (typeof REQUEST_CHANNELS)[number];
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_KIND_LABEL: Record<RequestKind, string> = {
  confirmation: "Confirmar se temos dados", access: "Ver os dados (acesso)", export: "Cópia dos dados (arquivo)",
  correction: "Corrigir dados", anonymize: "Excluir / anonimizar", other: "Outro",
};
export const REQUEST_CHANNEL_LABEL: Record<RequestChannel, string> = { email: "E-mail", panel: "Painel", terminal: "Comando no servidor", account: "Minha conta" };
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  open: "Recebido", in_progress: "Em andamento", done: "Atendido", refused: "Recusado", cancelled: "Cancelado",
};
/** O que o painel deixa mudar (fechado não reabre: um pedido novo é um registro novo). */
export const REQUEST_NEXT: Record<RequestStatus, readonly RequestStatus[]> = {
  open: ["in_progress", "done", "refused", "cancelled"], in_progress: ["done", "refused", "cancelled"], done: [], refused: [], cancelled: [],
};
/** Prazo de resposta (R-08 §1: trabalhar com 15 dias; o dobro do pequeno porte fica de folga). */
export const RESPONSE_DAYS = 15;
const DAY = 86_400_000;

export const requestLabel = (n: number) => `LGPD-${n}`;
/** `LGPD-<n>` (a referência que os comandos aceitam em `--pedido`); qualquer outra coisa → null (texto livre, como antes). */
export function parseRequestRef(s: string): number | null {
  const m = /^LGPD-(\d{1,9})$/i.exec(s.trim());
  return m ? Number(m[1]) : null;
}
const norm = (e: string) => e.trim().toLowerCase();
const subjectRef = (email: string) => auditEmailRef("privacy_request", norm(email));

/**
 * Grava um pedido. `email` só vira máscara e HMAC (nada do e-mail real fica). `detail` é do sistema. Devolve o número.
 */
export async function recordPrivacyRequest(c: Client, i: { kind: RequestKind; channel: RequestChannel; email: string; customerId?: string | null;
  status?: RequestStatus; detail?: Record<string, unknown>; receivedAt?: Date; createdByUserId?: string | null; operator?: string | null; now?: Date }) {
  const email = norm(i.email);
  const mask = maskEmail(email);
  if (!mask) throw new ValidationError("E-mail inválido.", "email");
  const now = i.now ?? new Date();
  const received = i.receivedAt ?? now;
  const status = i.status ?? "open";
  const row = await c.privacyRequest.create({ data: { id: randomUUID(), kind: i.kind, channel: i.channel, subjectRef: subjectRef(email), subjectMask: mask,
    customerId: i.customerId ?? null, status, receivedAt: received, dueAt: new Date(received.getTime() + RESPONSE_DAYS * DAY),
    doneAt: status === "done" ? now : null, detail: (i.detail ?? {}) as Prisma.InputJsonValue, createdByUserId: i.createdByUserId ?? null,
    operator: i.operator?.slice(0, 120) ?? null, updatedAt: now }, select: { id: true, number: true } });
  await audit({ actorType: i.createdByUserId ? "user" : "system", actorId: i.createdByUserId ?? null, action: "privacy.request.recorded", entityType: "privacy_request",
    entityId: row.id, after: { number: row.number, kind: i.kind, channel: i.channel, status } }, c);
  return row;
}

/**
 * `--pedido LGPD-<n>` nos comandos: confere ANTES de qualquer coisa que o pedido existe, ainda não foi fechado e é do MESMO e-mail
 * (HMAC igual) — um número trocado nunca exporta nem anonimiza a pessoa errada.
 */
export async function findRequestForCommand(c: Client, i: { number: number; email: string; kinds: readonly RequestKind[] }):
  Promise<{ ok: true; id: string; number: number } | { ok: false; error: string }> {
  const r = await c.privacyRequest.findUnique({ where: { number: i.number }, select: { id: true, number: true, subjectRef: true, status: true, kind: true } });
  if (!r) return { ok: false, error: `${requestLabel(i.number)} não existe no registro` };
  if (r.subjectRef !== subjectRef(i.email)) return { ok: false, error: `${requestLabel(i.number)} é de OUTRO e-mail — confira o número e o e-mail` };
  if (!["open", "in_progress"].includes(r.status)) return { ok: false, error: `${requestLabel(i.number)} já está fechado (${REQUEST_STATUS_LABEL[r.status as RequestStatus] ?? r.status})` };
  if (!i.kinds.includes(r.kind as RequestKind)) return { ok: false, error: `${requestLabel(i.number)} é um pedido de "${REQUEST_KIND_LABEL[r.kind as RequestKind] ?? r.kind}", não deste comando` };
  return { ok: true, id: r.id, number: r.number };
}

/**
 * O comando terminou: atualiza a situação e junta o que o sistema sabe (sem texto livre). Devolve `false` (e não muda nada) se o pedido já
 * estava fechado — a atualização é CONDICIONAL ao status aberto (B-5 da revisão do #102: uma corrida com o painel não troca "Cancelado" por
 * "Atendido"), e o comando diz isso em vez de "atendido".
 */
export async function updateRequestFromCommand(c: Client, id: string, i: { status: RequestStatus; detail: Record<string, unknown>; operator?: string; now?: Date;
  via?: "terminal" | "conta" }) {
  const now = i.now ?? new Date();
  const cur = await c.privacyRequest.findUnique({ where: { id }, select: { status: true, detail: true, number: true } });
  if (!cur || !["open", "in_progress"].includes(cur.status)) return false;
  const r = await c.privacyRequest.updateMany({ where: { id, status: { in: ["open", "in_progress"] } }, data: { status: i.status, doneAt: i.status === "done" ? now : null, updatedAt: now,
    detail: { ...((cur.detail ?? {}) as Record<string, unknown>), ...i.detail } as Prisma.InputJsonValue, ...(i.operator ? { operator: i.operator.slice(0, 120) } : {}) } });
  if (r.count !== 1) return false;
  await audit({ actorType: "system", action: "privacy.request.updated", entityType: "privacy_request", entityId: id,
    before: { status: cur.status }, after: { number: cur.number, status: i.status, via: i.via ?? "terminal" } }, c);
  return true;
}

/**
 * Junção com o PR-L3: a exclusão pedida pela Minha conta abre um pedido ligado a ela (`detail.exclusao` = id da exclusão); o cancelamento
 * (conta, link, "não fui eu") e a execução do job o fecham aqui — a mesma atualização CONDICIONAL (pedido já fechado não muda).
 */
export async function updateAccountDeletionRequest(c: Client, deletionId: string, i: { status: RequestStatus; detail: Record<string, unknown>; now?: Date }) {
  const r = await c.privacyRequest.findFirst({ where: { channel: "account", kind: "anonymize", detail: { path: ["exclusao"], equals: deletionId } }, select: { id: true } });
  return r ? updateRequestFromCommand(c, r.id, { ...i, via: "conta" }) : false;
}

/**
 * Baixa da revisão da junção (6370585259): o "não fui eu" DESFEZ a troca de e-mail — a "Correção" dela (`detail.troca`) deixa de ser
 * "Atendido" e passa a apontar para o e-mail de VOLTA (o do titular): o registro não guarda mais o e-mail de quem trocou. Só o sistema chama.
 */
export async function markEmailChangeUndone(c: Client, changeId: string, restoredEmail: string, now = new Date()) {
  const mask = maskEmail(norm(restoredEmail));
  if (!mask) return 0;
  const rows = await c.privacyRequest.findMany({ where: { channel: "account", kind: "correction", detail: { path: ["troca"], equals: changeId } },
    select: { id: true, number: true, status: true, detail: true } });
  for (const r of rows) {
    await c.privacyRequest.update({ where: { id: r.id }, data: { status: "cancelled", doneAt: null, subjectRef: subjectRef(restoredEmail), subjectMask: mask, updatedAt: now,
      detail: { ...((r.detail ?? {}) as Record<string, unknown>), desfeitaEm: now.toISOString(), desfeitaPor: "nao_fui_eu" } as Prisma.InputJsonValue } });
    await audit({ actorType: "system", action: "privacy.request.updated", entityType: "privacy_request", entityId: r.id,
      before: { status: r.status }, after: { number: r.number, status: "cancelled", via: "nao_fui_eu" } }, c);
  }
  return rows.length;
}

/**
 * M-4 da revisão do #102: o painel só REGISTRA — não apaga nem exporta. "Atendido" de exclusão só depois do `ops:privacy-anonymize` (que
 * fecha o pedido sozinho); de cópia/acesso, só depois do arquivo gerado pelo `ops:privacy-export` (`exportedAt`). Sem isso, a prova do
 * atendimento (art. 37) diria o contrário do que aconteceu.
 */
function doneNeedsCommand(kind: string, detail: Record<string, unknown>): string | null {
  if (kind === "anonymize" && !detail.anonymizedAt && !detail.alreadyAnonymizedAt)
    return "Exclusão só fica “Atendido” pelo comando no servidor (pnpm ops:privacy-anonymize … --pedido LGPD-<n>): este botão não apaga nem exporta nada.";
  if ((kind === "export" || kind === "access") && !detail.exportedAt)
    return "Cópia/acesso só fica “Atendido” depois do arquivo gerado no servidor (pnpm ops:privacy-export … --pedido LGPD-<n>) e enviado: este botão não apaga nem exporta nada.";
  return null;
}

// ---------------------------------------------------------------- painel (`privacy.manage`; a action pede o código do celular de novo)
const registerSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email().refine(notAnonymized),
  kind: z.enum(REQUEST_KINDS),
  /** AAAA-MM-DD; vazio = hoje. Não pode ser no futuro nem antes de 2026 (a loja não existia) */
  receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

export async function registerRequestFromPanel(user: SessionUser, raw: unknown, now = new Date()) {
  requirePermission(user, "privacy.manage");
  const p = registerSchema.safeParse(raw);
  if (!p.success) {
    const f = String(p.error.issues[0]?.path[0] ?? "");
    throw new ValidationError(f === "email" ? "Digite o e-mail do titular (ex.: nome@exemplo.com)." : f === "kind" ? "Escolha o que a pessoa pediu." : "Data de recebimento inválida (use o calendário).", f);
  }
  let received = now;
  if (p.data.receivedAt) {
    // meio-dia no horário de Brasília (UTC−3): a data escolhida não "vira" a do dia anterior; "no futuro" = depois de HOJE em Brasília (B-4)
    const d = new Date(`${p.data.receivedAt}T15:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== p.data.receivedAt || spDay(d) > spDay(now) || d.getUTCFullYear() < 2026)
      throw new ValidationError("Data de recebimento inválida: não pode ser no futuro.", "receivedAt");
    received = d;
  }
  const customer = await db.customer.findUnique({ where: { email: p.data.email }, select: { id: true } });   // igualdade EXATA (V-55)
  return db.$transaction((tx) => recordPrivacyRequest(tx, { kind: p.data.kind, channel: "email", email: p.data.email, customerId: customer?.id ?? null,
    receivedAt: received, createdByUserId: user.id, now }));
}

const statusSchema = z.object({ id: z.string().uuid(), status: z.enum(REQUEST_STATUSES) }).strict();

export async function changeRequestStatusFromPanel(user: SessionUser, raw: unknown, now = new Date()) {
  requirePermission(user, "privacy.manage");
  const p = statusSchema.safeParse(raw);
  if (!p.success) throw new ValidationError("Situação inválida.", "status");
  return db.$transaction(async (tx) => {
    const [cur] = await tx.$queryRaw<{ status: RequestStatus; number: number; kind: string; channel: string; detail: Record<string, unknown> | null }[]>`SELECT status, number, kind, channel, detail FROM privacy_requests WHERE id = ${p.data.id}::uuid FOR UPDATE`;
    if (!cur) throw new NotFoundError("Pedido");
    // MÉDIA-1 da revisão da junção (6370585259): o pedido da Minha conta é do SISTEMA — mudá-lo aqui não muda a exclusão real (que seguiria)
    // e o registro diria o contrário do que aconteceu. Quem cancela é a conta, o link ou o "não fui eu"; o job fecha.
    if (cur.channel === "account")
      // aprovação 6371761655: NUNCA sugerir anonimizar pelo comando aqui — com a exclusão CANCELADA, isso apagaria quem desistiu
      throw new ConflictError(`${requestLabel(cur.number)} foi feito pela Minha conta: o sistema atualiza a situação sozinho (a cada hora ele fecha o que a exclusão já resolveu — cancelada, concluída ou bloqueada). Não há nada para fazer aqui. Se passar do prazo e continuar em andamento, peça ao técnico para conferir a exclusão dessa conta — sem anonimizar nada antes de saber se a pessoa cancelou.`, "status");
    if (!REQUEST_NEXT[cur.status]?.includes(p.data.status))
      throw new ConflictError(`${requestLabel(cur.number)} está "${REQUEST_STATUS_LABEL[cur.status]}" e não pode ir para "${REQUEST_STATUS_LABEL[p.data.status]}". Um pedido novo é um registro novo.`, "status");
    const needs = p.data.status === "done" ? doneNeedsCommand(cur.kind, cur.detail ?? {}) : null;
    if (needs) throw new ConflictError(needs, "status");
    await tx.privacyRequest.update({ where: { id: p.data.id }, data: { status: p.data.status, doneAt: p.data.status === "done" ? now : null, updatedAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: "privacy.request.status_changed", entityType: "privacy_request", entityId: p.data.id,
      before: { status: cur.status }, after: { number: cur.number, status: p.data.status } }, tx);
    return { number: cur.number, status: p.data.status };
  });
}

/** o dia (calendário de Brasília, UTC−3) em ms — "vence em N dias" conta dias do calendário, não horas (registrado hoje = 15 dias) */
const spDay = (d: Date) => Date.parse(new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10));

export type PrivacyRequestRow = { id: string; number: number; kind: RequestKind; channel: RequestChannel; subjectMask: string; customerId: string | null;
  status: RequestStatus; receivedAt: Date; dueAt: Date; doneAt: Date | null; overdue: boolean; daysLeft: number };

const OPEN: RequestStatus[] = ["open", "in_progress"];
/**
 * A lista do painel, os abertos primeiro pelo prazo. Só máscara — nunca o e-mail. `open` = a fila da EQUIPE: sem as linhas da Minha conta que
 * o sistema resolve sozinho (baixa da revisão da junção: centenas delas empurrariam um pedido real para fora da tela) — salvo as que passaram
 * do prazo sem o sistema fechar (aí a equipe precisa ver); `account` = as da Minha conta em aberto; `all` = tudo.
 */
export async function listPrivacyRequests(user: SessionUser, f: { filter: "open" | "account" | "all" }, now = new Date()): Promise<PrivacyRequestRow[]> {
  requirePermission(user, "privacy.manage");
  const today = new Date(spDay(now) + 3 * 3_600_000);   // meia-noite de hoje em Brasília: "passou do prazo" pelo mesmo calendário do "atrasado"
  const where: Prisma.PrivacyRequestWhereInput = f.filter === "open" ? { status: { in: OPEN }, OR: [{ channel: { not: "account" } }, { dueAt: { lt: today } }] }
    : f.filter === "account" ? { status: { in: OPEN }, channel: "account" } : {};
  const rows = await db.privacyRequest.findMany({ where,
    orderBy: [{ dueAt: "asc" }, { number: "asc" }], take: 500,
    select: { id: true, number: true, kind: true, channel: true, subjectMask: true, customerId: true, status: true, receivedAt: true, dueAt: true, doneAt: true } });
  return rows.map((r) => {
    const open = r.status === "open" || r.status === "in_progress";
    return { ...r, kind: r.kind as RequestKind, channel: r.channel as RequestChannel, status: r.status as RequestStatus,
      // B-3 da revisão do #102: "atrasado" e "vence em" pelo MESMO calendário (no dia do prazo: "vence hoje", nunca "atrasado 0 dia")
      overdue: open && spDay(r.dueAt) < spDay(now), daysLeft: (spDay(r.dueAt) - spDay(now)) / DAY };
  });
}

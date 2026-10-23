/**
 * LGPD, PR-L3 — "Seus dados e privacidade" em Minha conta (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15.2 e §15.4).
 *  - baixar: o MESMO arquivo do `ops:privacy-export` (`buildPrivacyExport`), auditoria ANTES do arquivo, 3 por dia, aviso por e-mail;
 *  - excluir: código no e-mail preso à sessão + "EXCLUIR" → pendente por 7 dias (D-4), cancelável pela conta ou pelo link do e-mail;
 *  - executar (job): o MESMO `executeAnonymization` do PR-L2, que reconfere as pré-condições na hora; a exclusão conclui na mesma
 *    transação (`applyAnonymization`) e o `guard` impede anonimizar quem cancelou no meio.
 * Quem chama passa o TOKEN da sessão (o cookie): o cliente vem dele, nunca de um id solto. Nada de e-mail na auditoria (só HMAC).
 */
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { env } from "@config/env";
import { privacyAccount } from "@config/privacy-account";
import { audit } from "@/modules/audit/audit.service";
import { consumeSessionCode, issueSessionCode, resolveCustomerSession } from "@/modules/customers/customer-auth.service";
import { sendAccountSecurityEmail } from "@/modules/notifications/notifications.service";
import { sendPrivacyOwnerNotice } from "@/modules/notifications/owner-notices";
import { buildPrivacyExport, privacyExportText, recordPrivacyExport } from "./privacy-export.service";
import { anonymizationBlockers, executeAnonymization, resolveSubject } from "./privacy-anonymize.service";
import { exportTombstones } from "./privacy-tombstones.service";
import { destinationFromEnv } from "@/modules/backup/setup";

const D = privacyAccount.deletion;
const tokenHash = (t: string) => createHash("sha256").update(`account_deletion_cancel|${t}`).digest("hex");
const validToken = (t: unknown): t is string => typeof t === "string" && t.length >= 32 && t.length <= 100;
const site = () => env.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
const dateBr = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

/** O cliente da sessão (comprovado e não excluído — `resolveCustomerSession` já confere), ou null. */
async function me(sessionToken: unknown) {
  return typeof sessionToken === "string" ? resolveCustomerSession(sessionToken) : null;
}

// ---------------------------------------------------------------------------------------------------------------- baixar
export type Download = { ok: true; filename: string; contentType: string; body: string } | { ok: false; reason: "unauthorized" | "limited" };

/** §15.2: o arquivo da conta. A auditoria é gravada ANTES (sem ela, nada sai); o limite conta a própria auditoria (sobrevive a reinício). */
export async function downloadMyData(sessionToken: unknown, format: "txt" | "json", now = new Date()): Promise<Download> {
  const c = await me(sessionToken);
  if (!c) return { ok: false, reason: "unauthorized" };
  const since = new Date(now.getTime() - 86_400_000);
  const done = await db.auditLog.count({ where: { action: "privacy.export", entityType: "customer", entityId: c.id, createdAt: { gt: since },
    after: { path: ["by"], equals: privacyAccount.download.operator } } });
  if (done >= privacyAccount.download.perDay) return { ok: false, reason: "limited" };
  const built = await buildPrivacyExport(c.email, now);
  if (!built) return { ok: false, reason: "unauthorized" };
  const a = built.arquivo;
  await recordPrivacyExport({ operador: privacyAccount.download.operator, email: c.email, customerId: c.id, encontrado: true,
    contagens: { pedidos: a.pedidos.length, orcamentos: a.orcamentos.length, conversas: a.conversas.length, enderecos: a.enderecos.length } });
  void sendAccountSecurityEmail(c.email, { kind: "data_exported" });
  const stamp = now.toISOString().slice(0, 10);
  return format === "json"
    ? { ok: true, filename: `seus-dados-infinity-${stamp}.json`, contentType: "application/json; charset=utf-8", body: JSON.stringify(a, null, 2) + "\n" }
    : { ok: true, filename: `seus-dados-infinity-${stamp}.txt`, contentType: "text/plain; charset=utf-8", body: privacyExportText(a) };
}

// ---------------------------------------------------------------------------------------------------------------- excluir
/** O que a tela mostra: exclusão pendente (e quando), ou a última bloqueada. */
export async function deletionStatus(sessionToken: unknown) {
  const c = await me(sessionToken);
  if (!c) return null;
  const pending = await db.accountDeletionRequest.findFirst({ where: { customerId: c.id, status: "pending" }, select: { executeAfter: true } });
  const blocked = pending ? null : await db.accountDeletionRequest.findFirst({ where: { customerId: c.id, status: "blocked" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } });
  return { pending: pending ? { executeAfter: pending.executeAfter } : null, lastBlockedAt: blocked?.finishedAt ?? null };
}

/** As pré-condições do §14.3 (as MESMAS do comando) para o titular da conta — vazio = pode pedir. */
async function blockersFor(email: string, now: Date) {
  const s = await resolveSubject(db, email, false);
  return s ? anonymizationBlockers(db, s, now) : [];
}

export type DeletionCodeResult = { status: "sent" | "blocked" | "pending" | "unauthorized" };
/** Passo 1: confere as pré-condições JÁ AQUI (mensagem genérica na tela) e manda o código, preso à sessão. */
export async function requestDeletionCode(sessionToken: unknown, now = new Date()): Promise<DeletionCodeResult> {
  const c = await me(sessionToken);
  if (!c) return { status: "unauthorized" };
  if (await db.accountDeletionRequest.count({ where: { customerId: c.id, status: "pending" } })) return { status: "pending" };
  if ((await blockersFor(c.email, now)).length) return { status: "blocked" };
  await issueSessionCode(c.email, "account_delete", sessionToken as string);
  return { status: "sent" };
}

export type DeletionConfirm = { ok: true; executeAfter: Date } | { ok: false; reason: "confirm" | "invalid" | "locked" | "blocked" | "pending" | "unauthorized" };
/** Passo 2: palavra + código da sessão → exclusão PENDENTE (uma por conta: o índice único parcial segura o clique duplo). */
export async function confirmDeletion(sessionToken: unknown, raw: { code?: unknown; confirm?: unknown } | null, now = new Date()): Promise<DeletionConfirm> {
  const c = await me(sessionToken);
  if (!c) return { ok: false, reason: "unauthorized" };
  if (String(raw?.confirm ?? "").trim() !== D.confirmWord) return { ok: false, reason: "confirm" };
  const used = await consumeSessionCode(c.email, "account_delete", raw?.code, sessionToken as string);
  if (used !== "ok") return { ok: false, reason: used };
  if ((await blockersFor(c.email, now)).length) return { ok: false, reason: "blocked" };
  const token = randomBytes(32).toString("base64url");
  const executeAfter = new Date(now.getTime() + D.graceDays * 86_400_000);
  const created = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM customers WHERE id = ${c.id}::uuid FOR UPDATE`;
    if (await tx.accountDeletionRequest.count({ where: { customerId: c.id, status: "pending" } })) return null;
    const r = await tx.accountDeletionRequest.create({ data: { customerId: c.id, requestedAt: now, executeAfter, cancelTokenHash: tokenHash(token) }, select: { id: true } });
    await audit({ actorType: "customer", actorId: c.id, action: "privacy.deletion.requested", entityType: "customer", entityId: c.id,
      after: { pedido: r.id, executarDepoisDe: executeAfter.toISOString() } }, tx);
    return r;
  }).catch((e) => { if ((e as { code?: string })?.code === "P2002") return null; throw e; });   // índice único parcial: a outra aba ganhou
  if (!created) return { ok: false, reason: "pending" };
  void sendAccountSecurityEmail(c.email, { kind: "deletion_requested", date: dateBr(executeAfter), url: `${site()}${privacyAccount.paths.cancelDeletion}?t=${token}` });
  return { ok: true, executeAfter };
}

async function cancelWhere(where: { id: string }, via: "conta" | "link", actor: { type: "customer" | "system"; id: string | null }) {
  return db.$transaction(async (tx) => {
    const n = await tx.accountDeletionRequest.updateMany({ where: { ...where, status: "pending" }, data: { status: "cancelled", cancelledVia: via, finishedAt: new Date() } });
    if (!n.count) return false;
    const r = await tx.accountDeletionRequest.findUniqueOrThrow({ where, select: { customerId: true } });
    await audit({ actorType: actor.type, actorId: actor.type === "customer" ? actor.id : null, action: "privacy.deletion.cancelled", entityType: "customer", entityId: r.customerId, after: { pedido: where.id, via } }, tx);
    return true;
  });
}

/** Cancelar pela conta (sessão). */
export async function cancelDeletionFromAccount(sessionToken: unknown): Promise<{ status: "cancelled" | "none" | "unauthorized" }> {
  const c = await me(sessionToken);
  if (!c) return { status: "unauthorized" };
  const r = await db.accountDeletionRequest.findFirst({ where: { customerId: c.id, status: "pending" }, select: { id: true } });
  return r && (await cancelWhere({ id: r.id }, "conta", { type: "customer", id: c.id })) ? { status: "cancelled" } : { status: "none" };
}

/** O link do e-mail (D-4: funciona sem entrar). A página só mostra o botão (GET não muda nada); isto é o POST. */
export async function cancelDeletionByToken(token: unknown): Promise<{ status: "cancelled" | "invalid" }> {
  if (!validToken(token)) return { status: "invalid" };
  const r = await db.accountDeletionRequest.findUnique({ where: { cancelTokenHash: tokenHash(token) }, select: { id: true, status: true } });
  if (!r || r.status !== "pending") return { status: "invalid" };
  return (await cancelWhere({ id: r.id }, "link", { type: "system", id: null })) ? { status: "cancelled" } : { status: "invalid" };
}

/** Para a página do link: o token ainda cancela? (e a data marcada) — sem dizer de quem é. */
export async function deletionByToken(token: unknown): Promise<{ valid: boolean; executeAfter?: Date }> {
  if (!validToken(token)) return { valid: false };
  const r = await db.accountDeletionRequest.findUnique({ where: { cancelTokenHash: tokenHash(token) }, select: { status: true, executeAfter: true } });
  return r?.status === "pending" ? { valid: true, executeAfter: r.executeAfter } : { valid: false };
}

// ---------------------------------------------------------------------------------------------------------------- executar (job)
export type RunResult = { done: number; blocked: number; aborted: number };

/**
 * §15.4: as exclusões vencidas, no máximo `jobBatch` por rodada. Sem trava longa aqui: o `executeAnonymization` trava o titular e o
 * `guard` trava a linha da exclusão e confere que ela continua pendente (um cancelamento no meio vence). Concluída → a própria
 * anonimização marca a exclusão (mesma transação). Recusada → "bloqueada", e-mail ao cliente e aviso ao dono, uma vez só.
 * `beforeGuard`: só para teste (a corrida com o cancelamento).
 */
export async function runDueDeletions(now = new Date(), t: { beforeGuard?: () => Promise<void> } = {}): Promise<RunResult> {
  const due = await db.accountDeletionRequest.findMany({ where: { status: "pending", executeAfter: { lte: now } }, orderBy: { executeAfter: "asc" }, take: D.jobBatch,
    select: { id: true, customerId: true } });
  const out: RunResult = { done: 0, blocked: 0, aborted: 0 };
  let anonymized = false;
  for (const r of due) {
    const c = await db.customer.findUnique({ where: { id: r.customerId }, select: { email: true, deletedAt: true } });
    if (!c || c.deletedAt) {   // o dono anonimizou pelo comando (a lápide já concluiu a exclusão) ou a linha sumiu
      await db.accountDeletionRequest.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "done", finishedAt: now } });
      continue;
    }
    await t.beforeGuard?.();
    const res = await executeAnonymization({ email: c.email, operador: privacyAccount.download.operator, pedido: `conta:${r.id.slice(0, 8)}`, identidade: "codigo-no-email-cadastrado",
      via: "conta", now,
      guard: async (tx) => (await tx.$queryRaw<{ status: string }[]>`SELECT status FROM account_deletion_requests WHERE id = ${r.id}::uuid FOR UPDATE`)[0]?.status === "pending" });
    if (res.status === "done") {
      out.done++; anonymized = true;
      void sendAccountSecurityEmail(c.email, { kind: "deletion_done" });   // o endereço lido ANTES: depois do commit ele não existe mais
    } else if (res.status === "refused") {
      const n = await db.accountDeletionRequest.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "blocked", finishedAt: now, blockReasons: res.reasons.slice(0, 30) } });
      if (n.count) {
        out.blocked++;
        await audit({ actorType: "system", action: "privacy.deletion.blocked", entityType: "customer", entityId: r.customerId, after: { pedido: r.id, motivos: res.reasons.slice(0, 30) } });
        void sendAccountSecurityEmail(c.email, { kind: "deletion_blocked" });
        void sendPrivacyOwnerNotice("deletion_blocked");
      }
    } else if (res.status === "aborted") out.aborted++;
    else await db.accountDeletionRequest.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "done", finishedAt: now } });   // already / not_found
  }
  if (anonymized) {
    // §14.6: a lista de fora; sem destino (ou fora do ar), a prontidão bloqueia até `pnpm ops:privacy-tombstones --exportar`
    try { await exportTombstones({ destination: destinationFromEnv() }); }
    catch (e) { console.warn(`[privacidade] lista de fora não gravada: ${(e as Error)?.name ?? "erro"}`); }
  }
  return out;
}

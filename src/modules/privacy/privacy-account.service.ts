/**
 * LGPD, PR-L3 — "Seus dados e privacidade" em Minha conta (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15.2 e §15.4).
 *  - baixar (ALTA-1 da revisão do #103): o arquivo DA CONTA (`buildPrivacyExport(…, { view: "account" })`: só o que a conta mostra — CPF/CNPJ
 *    só com o final, sem anotações nem mensagens internas), com CÓDIGO no e-mail preso à sessão (um código = um arquivo), auditoria ANTES do
 *    arquivo, 3 por dia, aviso por e-mail. O arquivo completo continua só pelo `ops:privacy-export`, lido pela equipe antes de enviar;
 *  - excluir: código no e-mail preso à sessão + "EXCLUIR" → pendente por 7 dias (D-4), cancelável pela conta ou pelo link do e-mail;
 *  - executar (job): o MESMO `executeAnonymization` do PR-L2, que reconfere as pré-condições na hora; a exclusão conclui na mesma
 *    transação (`applyAnonymization`) e o `guard` impede anonimizar quem cancelou no meio.
 * Quem chama passa o TOKEN da sessão (o cookie): o cliente vem dele, nunca de um id solto. Nada de e-mail na auditoria (só HMAC).
 */
import { createHash, randomBytes } from "node:crypto";
import { db, type Prisma } from "@/lib/db";
import { env } from "@config/env";
import { privacyAccount } from "@config/privacy-account";
import { audit } from "@/modules/audit/audit.service";
import { consumeSessionCode, issueSessionCode, resolveCustomerSession } from "@/modules/customers/customer-auth.service";
import { sendAccountSecurityEmail } from "@/modules/notifications/notifications.service";
import { sendPrivacyOwnerNotice } from "@/modules/notifications/owner-notices";
import { buildPrivacyExport, privacyExportText, recordPrivacyExport } from "./privacy-export.service";
import { recordPrivacyRequest, updateAccountDeletionRequest } from "./privacy-requests.service";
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
export type Download = { ok: true; filename: string; contentType: string; body: string } | { ok: false; reason: "unauthorized" | "limited" | "code" | "locked" };

/** Já baixou `perDay` arquivos nas últimas 24 h? Conta a própria auditoria (sobrevive a reinício). */
async function downloadsToday(customerId: string) {
  const [r] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'privacy.export' AND entity_type = 'customer'
    AND entity_id = ${customerId} AND created_at > now() - interval '24 hours' AND after->>'by' = ${privacyAccount.download.operator}`;
  return r!.n;
}

/** Passo 1 do "Baixar meus dados" (ALTA-1 da revisão do #103): o código vai ao e-mail da conta, preso a esta sessão. */
export async function requestDataExportCode(sessionToken: unknown): Promise<{ status: "sent" | "limited" | "unauthorized" }> {
  const c = await me(sessionToken);
  if (!c) return { status: "unauthorized" };
  if ((await downloadsToday(c.id)) >= privacyAccount.download.perDay) return { status: "limited" };
  await issueSessionCode(c.email, "data_export", sessionToken as string);
  return { status: "sent" };
}

/** §15.2: o arquivo da conta, com o código. A auditoria é gravada ANTES (sem ela, nada sai). */
export async function downloadMyData(sessionToken: unknown, format: "txt" | "json", code: unknown, now = new Date()): Promise<Download> {
  const c = await me(sessionToken);
  if (!c) return { ok: false, reason: "unauthorized" };
  if ((await downloadsToday(c.id)) >= privacyAccount.download.perDay) return { ok: false, reason: "limited" };
  const used = await consumeSessionCode(c.email, "data_export", code, sessionToken as string);
  if (used !== "ok") return { ok: false, reason: used === "locked" ? "locked" : "code" };
  const built = await buildPrivacyExport(c.email, now, { view: "account" });
  if (!built) return { ok: false, reason: "unauthorized" };
  const a = built.arquivo;
  await recordPrivacyExport({ operador: privacyAccount.download.operator, email: c.email, customerId: c.id, encontrado: true,
    contagens: { pedidos: a.pedidos.length, orcamentos: a.orcamentos.length, conversas: a.conversas.length, enderecos: a.enderecos.length } });
  // PR-L4 (registro dos pedidos): a cópia pedida e entregue pela Minha conta — também ANTES do arquivo (sem o registro, nada sai)
  await recordPrivacyRequest(db, { kind: "export", channel: "account", email: c.email, customerId: c.id, status: "done",
    detail: { exportedAt: now.toISOString(), formato: format, arquivo: "conta" }, now });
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

/**
 * R-08 §15.10 (MÉDIA-1 da revisão 6366557509): a conta tem troca de e-mail ainda ABERTA — no prazo do "não fui eu" ou contestada com o
 * e-mail antigo guardado (até o atendimento resolver)? Enquanto houver, a exclusão não é pedida, confirmada nem executada: quem trocou o
 * e-mail com uma sessão roubada não apaga a conta antes de o dono do e-mail antigo poder desfazer.
 */
export async function openEmailChange(client: Prisma.TransactionClient | typeof db, customerId: string, now: Date) {
  return (await client.customerEmailChange.count({ where: { customerId, oldEmail: { not: null },
    OR: [{ status: "done", revertUntil: { gt: now } }, { status: "contested" }] } })) > 0;
}

export type DeletionCodeResult = { status: "sent" | "blocked" | "pending" | "recent_change" | "unauthorized" };
/** Passo 1: confere as pré-condições JÁ AQUI (mensagem genérica na tela) e manda o código, preso à sessão. */
export async function requestDeletionCode(sessionToken: unknown, now = new Date()): Promise<DeletionCodeResult> {
  const c = await me(sessionToken);
  if (!c) return { status: "unauthorized" };
  if (await db.accountDeletionRequest.count({ where: { customerId: c.id, status: "pending" } })) return { status: "pending" };
  if (await openEmailChange(db, c.id, now)) return { status: "recent_change" };
  if ((await blockersFor(c.email, now)).length) return { status: "blocked" };
  await issueSessionCode(c.email, "account_delete", sessionToken as string);
  return { status: "sent" };
}

export type DeletionConfirm = { ok: true; executeAfter: Date } | { ok: false; reason: "confirm" | "invalid" | "locked" | "blocked" | "pending" | "recent_change" | "unauthorized" };
/** Passo 2: palavra + código da sessão → exclusão PENDENTE (uma por conta: o índice único parcial segura o clique duplo). */
export async function confirmDeletion(sessionToken: unknown, raw: { code?: unknown; confirm?: unknown } | null, now = new Date()): Promise<DeletionConfirm> {
  const c = await me(sessionToken);
  if (!c) return { ok: false, reason: "unauthorized" };
  if (String(raw?.confirm ?? "").trim() !== D.confirmWord) return { ok: false, reason: "confirm" };
  const used = await consumeSessionCode(c.email, "account_delete", raw?.code, sessionToken as string);
  if (used !== "ok") return { ok: false, reason: used };
  if ((await blockersFor(c.email, now)).length) return { ok: false, reason: "blocked" };
  const token = randomBytes(32).toString("base64url");
  let executeAfter = now;
  const created = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM customers WHERE id = ${c.id}::uuid FOR UPDATE`;
    if (await tx.accountDeletionRequest.count({ where: { customerId: c.id, status: "pending" } })) return null;
    // §15.10: reconferido sob a trava do cadastro (a mesma da troca e do "não fui eu")
    if (await openEmailChange(tx, c.id, now)) return "recent_change" as const;
    // B-A5 da revisão do #103: o relógio do BANCO (o mesmo que escolhe as vencidas), não o do app
    const [clock] = await tx.$queryRaw<{ at: Date; after: Date }[]>`SELECT now() AS at, now() + (${D.graceDays}::int * interval '1 day') AS after`;
    executeAfter = clock!.after;
    const r = await tx.accountDeletionRequest.create({ data: { customerId: c.id, requestedAt: clock!.at, executeAfter, cancelTokenHash: tokenHash(token) }, select: { id: true } });
    await audit({ actorType: "customer", actorId: c.id, action: "privacy.deletion.requested", entityType: "customer", entityId: c.id,
      after: { pedido: r.id, executarDepoisDe: executeAfter.toISOString() } }, tx);
    // PR-L4 (registro dos pedidos): a exclusão pedida pela conta entra no registro, ligada a esta exclusão; o job (ou o cancelamento) a fecha
    await recordPrivacyRequest(tx, { kind: "anonymize", channel: "account", email: c.email, customerId: c.id, status: "in_progress",
      detail: { exclusao: r.id, executarDepoisDe: executeAfter.toISOString() }, receivedAt: clock!.at, now: clock!.at });
    return r;
  }).catch((e) => {   // índice único parcial: a outra aba ganhou. O número único do REGISTRO (sequência atrasada) não é "já pendente": erro de verdade
    const p = e as { code?: string; meta?: { modelName?: string } };
    if (p?.code === "P2002" && p.meta?.modelName !== "PrivacyRequest") return null;
    throw e;
  });
  if (!created) return { ok: false, reason: "pending" };
  if (created === "recent_change") return { ok: false, reason: "recent_change" };
  void sendAccountSecurityEmail(c.email, { kind: "deletion_requested", date: dateBr(executeAfter), url: `${site()}${privacyAccount.paths.cancelDeletion}?t=${token}` });
  return { ok: true, executeAfter };
}

async function cancelWhere(where: { id: string }, via: "conta" | "link", actor: { type: "customer" | "system"; id: string | null }) {
  const customerId = await db.$transaction(async (tx) => {
    const n = await tx.accountDeletionRequest.updateMany({ where: { ...where, status: "pending" }, data: { status: "cancelled", cancelledVia: via, finishedAt: new Date() } });
    if (!n.count) return null;
    const r = await tx.accountDeletionRequest.findUniqueOrThrow({ where, select: { customerId: true } });
    await audit({ actorType: actor.type, actorId: actor.type === "customer" ? actor.id : null, action: "privacy.deletion.cancelled", entityType: "customer", entityId: r.customerId, after: { pedido: where.id, via } }, tx);
    return r.customerId;
  });
  // MÉDIA-2 da revisão da junção (6370585259): o registro só DEPOIS do commit — uma falha dele nunca desfaz o cancelamento (no Postgres,
  // um erro dentro da transação a aborta inteira; um try/catch em volta não bastaria). Falhou: o pedido fica "em andamento" e volta à fila no prazo
  if (customerId) await closeCancelledInRegistry([where.id], via);
  if (customerId) await notifyDeletionCancelled(customerId);
  return !!customerId;
}

/** PR-L4: fecha como "Cancelado" os pedidos do registro ligados às exclusões já canceladas (DEPOIS do commit; falha só avisa no log). */
export async function closeCancelledInRegistry(deletionIds: string[], via: string) {
  for (const id of deletionIds) {
    try { await updateAccountDeletionRequest(db, id, { status: "cancelled", detail: { canceladoVia: via } }); }
    catch (e) { console.warn(`[privacidade] registro do pedido da exclusão ${id.slice(0, 8)} não atualizado: ${(e as Error)?.name ?? "erro"}`); }
  }
}

/**
 * Reconciliador (aprovação 6371761655 do #102): o registro é gravado DEPOIS do commit — se falhou, a linha da Minha conta ficou "em
 * andamento" com a exclusão já resolvida. Roda no job `privacy-deletions`: cada linha aberta ligada a uma exclusão (`detail.exclusao`) fecha
 * com o desfecho DELA. "Concluída" só vira "Atendido" se a conta está de fato excluída; pendente e sem ligação não mudam.
 */
export async function reconcileAccountRegistry(now = new Date()) {
  const out = { cancelados: 0, atendidos: 0, recusados: 0 };
  const open = await db.$queryRaw<{ id: string; exclusao: string }[]>`SELECT id::text, detail->>'exclusao' AS exclusao FROM privacy_requests
    WHERE channel = 'account' AND kind = 'anonymize' AND status IN ('open', 'in_progress') AND detail ? 'exclusao' ORDER BY number LIMIT 500`;
  for (const r of open) {
    const d = await db.accountDeletionRequest.findUnique({ where: { id: r.exclusao }, select: { id: true, status: true, cancelledVia: true, finishedAt: true, blockReasons: true,
      customer: { select: { deletedAt: true } } } }).catch(() => null);   // id inválido no `detail` → não toca
    if (!d || d.status === "pending") continue;
    const at = (d.finishedAt ?? now).toISOString();
    try {
      if (d.status === "cancelled" && (await updateAccountDeletionRequest(db, d.id, { status: "cancelled", detail: { canceladoVia: d.cancelledVia ?? "?", reconciliado: true }, now }))) out.cancelados++;
      else if (d.status === "done" && d.customer.deletedAt && (await updateAccountDeletionRequest(db, d.id, { status: "done", detail: { alreadyAnonymizedAt: at, reconciliado: true }, now }))) out.atendidos++;
      else if (d.status === "blocked" && (await updateAccountDeletionRequest(db, d.id, { status: "refused", detail: { motivos: d.blockReasons.slice(0, 30), recusadoEm: at, reconciliado: true }, now }))) out.recusados++;
    } catch (e) { console.warn(`[privacidade] reconciliação do pedido ${r.id.slice(0, 8)} falhou: ${(e as Error)?.name ?? "erro"}`); }
  }
  return out;
}

/** B-A3 da revisão do #103: todo cancelamento (conta, link, "não fui eu") avisa o e-mail da conta — uma sessão roubada não cancela em silêncio. */
export async function notifyDeletionCancelled(customerId: string) {
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { email: true, deletedAt: true } });
  if (c && !c.deletedAt) void sendAccountSecurityEmail(c.email, { kind: "deletion_cancelled" });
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
  // B-A5: as vencidas pelo relógio do BANCO
  const due = await db.$queryRaw<{ id: string; customerId: string }[]>`SELECT id::text, customer_id::text AS "customerId" FROM account_deletion_requests
    WHERE status = 'pending' AND execute_after <= now() ORDER BY execute_after LIMIT ${D.jobBatch}`;
  const out: RunResult = { done: 0, blocked: 0, aborted: 0 };
  let anonymized = false;
  try {
    for (const r of due) {
      // M-2 da revisão do #103: uma exclusão que falha (40P01, tempo, banco) fica pendente para a próxima rodada e NÃO para as outras
      try { anonymized = (await runOne(r, now, t, out)) || anonymized; }
      catch (e) { console.warn(`[privacidade] exclusão ${r.id.slice(0, 8)} não rodou nesta rodada: ${(e as Error)?.name ?? "erro"}`); }
    }
  } finally {
    if (anonymized) {
      // §14.6: a lista de fora; sem destino (ou fora do ar), a prontidão bloqueia até `pnpm ops:privacy-tombstones --exportar`
      try { await exportTombstones({ destination: destinationFromEnv() }); }
      catch (e) { console.warn(`[privacidade] lista de fora não gravada: ${(e as Error)?.name ?? "erro"}`); }
    }
  }
  return out;
}

/** PR-L4: fecha o pedido do registro ligado à exclusão. Falha aqui não desfaz nada: o pedido fica aberto e o painel mostra o prazo. */
async function closeRegistry(deletionId: string, status: "done" | "refused", detail: Record<string, unknown>, now: Date) {
  try { await updateAccountDeletionRequest(db, deletionId, { status, detail, now }); }
  catch (e) { console.warn(`[privacidade] registro do pedido da exclusão ${deletionId.slice(0, 8)} não atualizado: ${(e as Error)?.name ?? "erro"}`); }
}

async function blockRequest(r: { id: string; customerId: string }, now: Date, reasons: string[], out: RunResult, email: string | null, notice: "deletion_blocked" | "deletion_held" = "deletion_blocked") {
  const n = await db.accountDeletionRequest.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "blocked", finishedAt: now, blockReasons: reasons.slice(0, 30) } });
  if (!n.count) return;
  out.blocked++;
  await closeRegistry(r.id, "refused", { motivos: reasons.slice(0, 30), recusadoEm: now.toISOString() }, now);
  await audit({ actorType: "system", action: "privacy.deletion.blocked", entityType: "customer", entityId: r.customerId, after: { pedido: r.id, motivos: reasons.slice(0, 30) } });
  if (email) void sendAccountSecurityEmail(email, { kind: "deletion_blocked" });
  void sendPrivacyOwnerNotice(notice);
}

/** Uma exclusão vencida. Devolve se anonimizou (para exportar a lista de fora uma vez no fim). */
async function runOne(r: { id: string; customerId: string }, now: Date, t: { beforeGuard?: () => Promise<void> }, out: RunResult): Promise<boolean> {
  const c = await db.customer.findUnique({ where: { id: r.customerId }, select: { email: true, deletedAt: true } });
  if (!c || c.deletedAt) {   // o dono anonimizou pelo comando (a lápide já concluiu a exclusão) ou a linha sumiu
    const n = await db.accountDeletionRequest.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "done", finishedAt: now } });
    if (n.count) await closeRegistry(r.id, "done", { alreadyAnonymizedAt: now.toISOString() }, now);
    return false;
  }
  await t.beforeGuard?.();
  let heldByEmailChange = false;
  const res = await executeAnonymization({ email: c.email, operador: privacyAccount.download.operator, pedido: `conta:${r.id.slice(0, 8)}`, identidade: "codigo-no-email-cadastrado",
    via: "conta", now,
    guard: async (tx) => {
      if ((await tx.$queryRaw<{ status: string }[]>`SELECT status FROM account_deletion_requests WHERE id = ${r.id}::uuid FOR UPDATE`)[0]?.status !== "pending") return false;
      // §15.10: troca de e-mail aberta → não anonimiza (e a exclusão fica bloqueada abaixo)
      if (await openEmailChange(tx, r.customerId, now)) { heldByEmailChange = true; return false; }
      return true;
    } });
  if (res.status === "done") {
    out.done++;
    await closeRegistry(r.id, "done", { anonymizedAt: now.toISOString(), lapide: res.tombstoneId }, now);
    void sendAccountSecurityEmail(c.email, { kind: "deletion_done" });   // o endereço lido ANTES: depois do commit ele não existe mais
    return true;
  }
  if (res.status === "refused") { await blockRequest(r, now, res.reasons, out, c.email); return false; }
  if (res.status === "aborted" && heldByEmailChange) {
    // só o dono é avisado: o e-mail atual da conta pode ser o de quem trocou, e o texto ao cliente fala de pedido/pagamento em andamento
    await blockRequest(r, now, ["troca de e-mail da conta ainda aberta (no prazo do \"não fui eu\" ou contestada)"], out, null, "deletion_held");
    return false;
  }
  if (res.status === "aborted") { out.aborted++; return false; }
  // already / not_found — B-A1 da revisão do #103: só conclui se ESTE cadastro está de fato excluído; senão, bloqueia e avisa o dono
  const after = await db.customer.findUnique({ where: { id: r.customerId }, select: { deletedAt: true } });
  if (!after || after.deletedAt) {
    const n = await db.accountDeletionRequest.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "done", finishedAt: now } });
    if (n.count) await closeRegistry(r.id, "done", { alreadyAnonymizedAt: now.toISOString() }, now);
  } else await blockRequest(r, now, ["o titular não foi encontrado pelo e-mail da conta na hora da exclusão"], out, c.email);
  return false;
}

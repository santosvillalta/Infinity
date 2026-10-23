/**
 * LGPD, PR-L3 — trocar o e-mail da conta (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15.3; requisitos 1–7 da auditoria do Google).
 *  - prova: código no e-mail ATUAL e no NOVO, os dois presos à sessão (a sessão sozinha nunca troca e-mail);
 *  - R-99/R-104: o e-mail novo não pode existir em NENHUMA linha de `customers` nem em orçamento (igualdade exata, V-55) — resposta
 *    igual, nenhum código ao novo, só um aviso a ele: a conta nunca herda compra sem conta nem orçamento de outra pessoa;
 *  - travas: `privacy_anonymize|<e-mail>` dos dois endereços (em ordem), depois pedidos → orçamentos → cadastro (a ordem do "Pagar" e da
 *    anonimização: sem ciclo com a reserva, que referencia o cadastro);
 *  - na troca: o rastro DA CONTA no e-mail antigo vai junto (orçamentos e e-mail da foto dos pedidos dela), sessões de fora caem;
 *  - "não fui eu" por 7 dias no e-mail antigo: desfaz, derruba todas as sessões e apaga a senha (ou, com o antigo já ocupado, contesta).
 * Nada de e-mail na auditoria: só referências HMAC (`auditEmailRef`).
 */
import { createHash, randomBytes } from "node:crypto";
import { db, Prisma } from "@/lib/db";
import { env } from "@config/env";
import { privacyAccount } from "@config/privacy-account";
import { createRateLimiter } from "@/lib/rate-limit";
import { audit } from "@/modules/audit/audit.service";
import { auditEmailRef, consumeSessionCode, issueSessionCode, parseAccountEmail, resolveCustomerSession, sessionTokenHash } from "@/modules/customers/customer-auth.service";
import { sendAccountSecurityEmail } from "@/modules/notifications/notifications.service";
import { sendPrivacyOwnerNotice } from "@/modules/notifications/owner-notices";
import { closeCancelledInRegistry, notifyDeletionCancelled } from "./privacy-account.service";
import { markEmailChangeUndone, recordPrivacyRequest } from "./privacy-requests.service";
import { maskEmail } from "@/modules/quotes/quote-notice";

type Tx = Prisma.TransactionClient;
const X = privacyAccount.emailChange;
const limiter = createRateLimiter(X.requestsPerWindow);
/** M-3 da revisão do #103: o aviso "este e-mail já é usado" tem limite POR DESTINO (não vira canal de spam para um endereço de outra pessoa) */
const takenNotices = createRateLimiter({ max: 3, windowMs: 24 * 3_600_000 });
// baixa da revisão da junção do #102: o número único do REGISTRO dos pedidos (sequência atrasada) não é "e-mail ocupado" — esse vira erro de verdade
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && e.meta?.modelName !== "PrivacyRequest";
export function resetEmailChangeLimitsForTests(customerId: string) { limiter.reset(`troca-email:${customerId}`); }
/** B-1: o código ao e-mail novo sai em segundo plano (como `pendingQuoteIssues` do orçamento); os testes esperam por ele aqui. */
const pendingIssues = new Set<Promise<void>>();
export async function settleEmailChangeIssuesForTests() { await Promise.allSettled([...pendingIssues]); }
const revertHash = (t: string) => createHash("sha256").update(`email_change_revert|${t}`).digest("hex");
const validToken = (t: unknown): t is string => typeof t === "string" && t.length >= 32 && t.length <= 100;
const site = () => env.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
const dateBr = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });
const masked = (e: string) => maskEmail(e) ?? "o novo endereço";

/** As travas da troca, na ordem da anonimização: os dois e-mails (ordem alfabética), pedidos e orçamentos da conta, o cadastro, e os pedidos de novo. */
async function lockAccount(tx: Tx, customerId: string, emails: string[]) {
  for (const e of [...new Set(emails)].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`privacy_anonymize|${e}`}, 0))`;
  await tx.$queryRaw`SELECT id FROM orders WHERE customer_id = ${customerId}::uuid ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM quotes WHERE customer_id = ${customerId}::uuid ORDER BY id FOR UPDATE`;
  const [c] = await tx.$queryRaw<{ email: string; deleted_at: Date | null }[]>`SELECT email, deleted_at FROM customers WHERE id = ${customerId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM orders WHERE customer_id = ${customerId}::uuid ORDER BY id FOR UPDATE`;   // um pedido criado no meio entra na trava
  return c ?? null;
}

/** O e-mail já é usado na loja? Qualquer linha de `customers` (comprovada, visitante, não confirmada ou excluída) ou orçamento — igualdade EXATA. */
async function emailTaken(tx: Tx | typeof db, email: string) {
  const [r] = await tx.$queryRaw<{ n: number }[]>`SELECT ((SELECT count(*) FROM customers WHERE lower(email) = ${email}) + (SELECT count(*) FROM quotes WHERE lower(email) = ${email}))::int AS n`;
  return r!.n > 0;
}

/**
 * Move o rastro DA CONTA de um e-mail para outro: orçamentos dela e o e-mail da foto dos pedidos dela (nunca de outro cadastro). M-5 da revisão
 * do #103: na TROCA (`claim`), também o orçamento pedido SEM conta com o e-mail antigo (o titular provou esse e-mail com o código) — ele passa a
 * ser da conta, e a exclusão futura o acha. No desfazer, só os da conta voltam (um orçamento sem conta do e-mail novo, de quem tem a caixa nova, fica).
 */
async function moveAccountTrail(tx: Tx, customerId: string, from: string, to: string, now: Date, claim = false) {
  const quotes = claim
    ? await tx.$executeRaw`UPDATE quotes SET email = ${to}, customer_id = COALESCE(customer_id, ${customerId}::uuid), updated_at = ${now}
        WHERE (customer_id = ${customerId}::uuid OR customer_id IS NULL) AND lower(email) = ${from}`
    : await tx.$executeRaw`UPDATE quotes SET email = ${to}, updated_at = ${now} WHERE customer_id = ${customerId}::uuid AND lower(email) = ${from}`;
  const orders = await tx.$executeRaw`UPDATE orders SET customer_snapshot = jsonb_set(customer_snapshot, '{email}', to_jsonb(${to}::text)), updated_at = ${now}
    WHERE customer_id = ${customerId}::uuid AND lower(customer_snapshot->>'email') = ${from}`;
  // códigos e sessões de consulta do e-mail que sai deixam de valer
  await tx.$executeRaw`DELETE FROM customer_access_codes WHERE lower(email) = ${from}`;
  await tx.$executeRaw`DELETE FROM quote_viewer_sessions WHERE lower(email) = ${from}`;
  return { orcamentos: quotes, pedidos: orders };
}

// ---------------------------------------------------------------------------------------------------------------- pedir
export type EmailChangeRequest = { status: "sent" } | { status: "invalid"; message: string } | { status: "limited" } | { status: "blocked"; reason: "deletion" | "cooldown" } | { status: "unauthorized" };

/**
 * Passo 1. ALTA-2 da revisão do #103: a resposta, a troca pendente gravada e, portanto, a tela do passo 2 são as MESMAS esteja o e-mail novo
 * livre ou não — só o e-mail que chega ao novo endereço muda (código × aviso). B-B3: os dois códigos ficam presos à sessão E a esta troca.
 */
export async function requestEmailChange(sessionToken: unknown, rawNew: unknown, now = new Date()): Promise<EmailChangeRequest> {
  const c = typeof sessionToken === "string" ? await resolveCustomerSession(sessionToken) : null;
  if (!c) return { status: "unauthorized" };
  const parsed = parseAccountEmail(rawNew);
  if (!parsed.success) return { status: "invalid", message: "Informe um e-mail válido." };
  const next = parsed.data;
  if (next === c.email) return { status: "invalid", message: "Esse já é o e-mail da sua conta." };
  if (!limiter.hit(`troca-email:${c.id}`).allowed) return { status: "limited" };
  const r = await db.$transaction(async (tx) => {
    const cur = await lockAccount(tx, c.id, [c.email, next]);
    if (!cur || cur.deleted_at || cur.email !== c.email) return { status: "unauthorized" as const };
    if (await tx.accountDeletionRequest.count({ where: { customerId: c.id, status: "pending" } })) return { status: "blocked" as const, reason: "deletion" as const };
    // §15.10: a contestada também conta (contestar não abre caminho para trocar de novo na hora)
    if (await tx.customerEmailChange.count({ where: { customerId: c.id, status: { in: ["done", "contested"] }, doneAt: { gt: new Date(now.getTime() - X.cooldownHours * 3_600_000) } } }))
      return { status: "blocked" as const, reason: "cooldown" as const };
    // só a última troca pendente vale
    await tx.customerEmailChange.updateMany({ where: { customerId: c.id, status: "pending" }, data: { status: "expired", newEmail: null } });
    const taken = await emailTaken(tx, next);
    const change = await tx.customerEmailChange.create({ data: { customerId: c.id, newEmail: next, createdAt: now, expiresAt: new Date(now.getTime() + X.ttlMinutes * 60_000) }, select: { id: true } });
    await audit({ actorType: "customer", actorId: c.id, action: "customer.email_change_requested", entityType: "customer", entityId: c.id,
      after: { novoRef: auditEmailRef("email_change", next) } }, tx);
    return { status: "ok" as const, taken, changeId: change.id };
  });
  if (r.status !== "ok") return r;
  await issueSessionCode(c.email, "email_change_current", sessionToken as string, { target: masked(next), scope: r.changeId });
  // B-1 da revisão 6366557509: a resposta não espera o código ao e-mail novo (o ramo ocupado também não espera o aviso) — mesmo tempo nos dois
  if (!r.taken) {
    const job: Promise<void> = issueSessionCode(next, "email_change_new", sessionToken as string, { target: masked(next), scope: r.changeId })
      .then(() => undefined, (e) => { console.warn(`[privacidade] código da troca não emitido: ${(e as Error)?.name ?? "erro"}`); })
      .finally(() => { pendingIssues.delete(job); });
    pendingIssues.add(job);
  }
  else if (takenNotices.hit(`aviso-email-usado:${next}`).allowed) void sendAccountSecurityEmail(next, { kind: "email_change_taken" });
  return { status: "sent" };
}

/** Para a tela do passo 2: a troca pendente desta conta (o novo, mascarado), ou null. */
export async function pendingEmailChange(sessionToken: unknown, now = new Date()) {
  const c = typeof sessionToken === "string" ? await resolveCustomerSession(sessionToken) : null;
  if (!c) return null;
  const p = await db.customerEmailChange.findFirst({ where: { customerId: c.id, status: "pending", expiresAt: { gt: now } }, orderBy: { createdAt: "desc" }, select: { newEmail: true } });
  return p?.newEmail ? { target: masked(p.newEmail) } : null;
}

// ---------------------------------------------------------------------------------------------------------------- confirmar
export type EmailChangeConfirm = { ok: true; email: string } | { ok: false; reason: "invalid" | "locked" | "unavailable" | "unauthorized" };

/** Passo 2: os dois códigos (cada um na sua transação: a errada persiste) e a troca, numa transação só, reconferindo tudo sob as travas. */
export async function confirmEmailChange(sessionToken: unknown, raw: { currentCode?: unknown; newCode?: unknown } | null, now = new Date(),
  /** só para teste (B-B1): uma compra sem conta cria a linha com o e-mail novo no meio da troca */
  t: { beforeUpdate?: () => Promise<void> } = {}): Promise<EmailChangeConfirm> {
  const c = typeof sessionToken === "string" ? await resolveCustomerSession(sessionToken) : null;
  if (!c) return { ok: false, reason: "unauthorized" };
  const p = await db.customerEmailChange.findFirst({ where: { customerId: c.id, status: "pending", expiresAt: { gt: now } }, orderBy: { createdAt: "desc" }, select: { id: true, newEmail: true } });
  // sem troca pendente → o código do atual ainda é conferido (escopo vazio: não confere), para a tentativa contar
  const current = await consumeSessionCode(c.email, "email_change_current", raw?.currentCode, sessionToken as string, p?.id ?? "sem-troca");
  if (current !== "ok") return { ok: false, reason: current };
  if (!p?.newEmail) return { ok: false, reason: "invalid" };
  // ALTA-2: com o e-mail novo ocupado nenhum código foi emitido a ele — o consumo erra e conta a tentativa como no livre (o "bloqueado" chega igual)
  const neu = await consumeSessionCode(p.newEmail, "email_change_new", raw?.newCode, sessionToken as string, p.id);
  if (neu !== "ok") return { ok: false, reason: neu };
  const next = p.newEmail; const old = c.email;
  const token = randomBytes(32).toString("base64url");
  const revertUntil = new Date(now.getTime() + X.revertDays * 86_400_000);
  const r = await db.$transaction(async (tx) => {
    const cur = await lockAccount(tx, c.id, [old, next]);
    const still = await tx.customerEmailChange.findFirst({ where: { customerId: c.id, status: "pending" }, orderBy: { createdAt: "desc" }, select: { id: true, expiresAt: true } });
    const pendingDeletion = await tx.accountDeletionRequest.count({ where: { customerId: c.id, status: "pending" } });
    if (!cur || cur.deleted_at || cur.email !== old || still?.id !== p.id || still.expiresAt <= now || pendingDeletion || await emailTaken(tx, next)) {
      await tx.customerEmailChange.updateMany({ where: { id: p.id, status: "pending" }, data: { status: "expired", newEmail: null } });
      return null;
    }
    await t.beforeUpdate?.();   // teste (B-B1): a linha nasce DEPOIS da reconferência — só o índice único a pega
    await tx.customer.update({ where: { id: c.id }, data: { email: next, pendingSignupHash: null, pendingSignupUntil: null } });
    const moved = await moveAccountTrail(tx, c.id, old, next, now, true);
    const revoked = await tx.customerSession.updateMany({ where: { customerId: c.id, revokedAt: null, tokenHash: { not: sessionTokenHash(sessionToken as string) } }, data: { revokedAt: now } });
    await tx.customerEmailChange.update({ where: { id: p.id }, data: { status: "done", doneAt: now, oldEmail: old, revertTokenHash: revertHash(token), revertUntil } });
    await audit({ actorType: "customer", actorId: c.id, action: "customer.email_changed", entityType: "customer", entityId: c.id,
      after: { antigoRef: auditEmailRef("email_change", old), novoRef: auditEmailRef("email_change", next), ...moved, outrasSessoesEncerradas: revoked.count } }, tx);
    // PR-L4 (registro dos pedidos): a correção pedida e atendida pela Minha conta — com o e-mail NOVO (o que identifica a conta agora)
    await recordPrivacyRequest(tx, { kind: "correction", channel: "account", email: next, customerId: c.id, status: "done", detail: { corrigido: "e-mail", troca: p.id }, now });
    return true;
  }).catch(async (e) => {
    // B-B1: o índice único do e-mail (uma compra sem conta, um cadastro ou o Google criaram a linha no meio) → "indisponível", nunca 500
    if (!isUniqueViolation(e)) throw e;
    await db.customerEmailChange.updateMany({ where: { id: p.id, status: "pending" }, data: { status: "expired", newEmail: null } });
    return null;
  });
  if (!r) return { ok: false, reason: "unavailable" };
  void sendAccountSecurityEmail(old, { kind: "email_changed_old", target: masked(next), url: `${site()}${privacyAccount.paths.revertEmail}?t=${token}`, until: dateBr(revertUntil) });
  void sendAccountSecurityEmail(next, { kind: "email_changed_new" });
  return { ok: true, email: next };
}

// ---------------------------------------------------------------------------------------------------------------- "não fui eu"
/** Para a página do link: ainda dá para desfazer? (sem dizer de quem é a conta) */
export async function revertInfo(token: unknown, now = new Date()): Promise<{ valid: boolean }> {
  if (!validToken(token)) return { valid: false };
  const ch = await db.customerEmailChange.findUnique({ where: { revertTokenHash: revertHash(token) }, select: { status: true, revertUntil: true, oldEmail: true } });
  return { valid: !!ch && ch.status === "done" && !!ch.oldEmail && !!ch.revertUntil && ch.revertUntil > now };
}

/**
 * O POST do link. Com o e-mail antigo livre: desfaz tudo, derruba TODAS as sessões, apaga a senha (quem trocou pode tê-la) e — M-1 da revisão
 * do #103 — CANCELA a exclusão pendente (o invasor pode tê-la pedido com o e-mail dele); avisa o antigo, o novo e o dono (M-4). Antigo ocupado
 * (um cadastro, uma compra sem conta ou o Google criaram outra linha — nada disso exige login) ou a conta já mudou de novo: não desfaz,
 * derruba as sessões, CANCELA a exclusão pendente também (§15.10, MÉDIA-1 da revisão 6366557509) e avisa o dono.
 */
export async function revertEmailChange(token: unknown, now = new Date(),
  /** só para teste (B-8): o e-mail antigo é ocupado DEPOIS da reconferência — só o índice único o pega */
  t: { beforeUpdate?: () => Promise<void> } = {}): Promise<{ status: "reverted" | "contested" | "invalid" }> {
  if (!validToken(token)) return { status: "invalid" };
  const ch = await db.customerEmailChange.findUnique({ where: { revertTokenHash: revertHash(token) }, select: { id: true, customerId: true, status: true, oldEmail: true, newEmail: true, revertUntil: true } });
  if (!ch || ch.status !== "done" || !ch.oldEmail || !ch.revertUntil || ch.revertUntil <= now) return { status: "invalid" };
  const old = ch.oldEmail; const neu = ch.newEmail; const cur = await db.customer.findUnique({ where: { id: ch.customerId }, select: { email: true } });
  let deletionCancelled = false;
  let cancelledIds: string[] = [];
  // M-1: a exclusão pendente sai junto (o invasor pode tê-la pedido depois de trocar o e-mail para o dele) — no desfazer E na contestada
  const cancelDeletion = async (tx: Tx) => {
    const pending = await tx.accountDeletionRequest.findMany({ where: { customerId: ch.customerId, status: "pending" }, select: { id: true } });
    const cancelled = await tx.accountDeletionRequest.updateMany({ where: { id: { in: pending.map((p) => p.id) }, status: "pending" }, data: { status: "cancelled", cancelledVia: "link", finishedAt: now } });
    deletionCancelled = cancelled.count > 0;
    cancelledIds = pending.map((p) => p.id);   // o registro dos pedidos fecha DEPOIS do commit (MÉDIA-2 da revisão da junção)
    if (deletionCancelled) await audit({ actorType: "system", action: "privacy.deletion.cancelled", entityType: "customer", entityId: ch.customerId, after: { via: "nao_fui_eu", troca: ch.id } }, tx);
  };
  const contest = async (tx: Tx, motivo: string) => {
    await tx.customerSession.updateMany({ where: { customerId: ch.customerId, revokedAt: null }, data: { revokedAt: now } });
    await tx.customerEmailChange.update({ where: { id: ch.id }, data: { status: "contested" } });
    await cancelDeletion(tx);
    await audit({ actorType: "system", action: "customer.email_change_contested", entityType: "customer", entityId: ch.customerId, after: { troca: ch.id, motivo, exclusaoCancelada: deletionCancelled } }, tx);
    return "contested" as const;
  };
  const r = await db.$transaction(async (tx) => {
    const c = await lockAccount(tx, ch.customerId, [old, cur?.email ?? old]);
    const [again] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM customer_email_changes WHERE id = ${ch.id}::uuid FOR UPDATE`;
    if (again?.status !== "done" || !c || c.deleted_at) return "invalid" as const;
    await tx.customerSession.updateMany({ where: { customerId: ch.customerId, revokedAt: null }, data: { revokedAt: now } });
    const [other] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM customers WHERE lower(email) = ${old} AND id <> ${ch.customerId}::uuid`;
    if (other!.n > 0 || c.email !== ch.newEmail) return contest(tx, other!.n > 0 ? "antigo_ocupado" : "conta_mudou_de_novo");
    await t.beforeUpdate?.();
    await tx.customer.update({ where: { id: ch.customerId }, data: { email: old, passwordHash: null, passwordChangedAt: null, pendingSignupHash: null, pendingSignupUntil: null } });
    const moved = await moveAccountTrail(tx, ch.customerId, c.email, old, now);
    await tx.customerEmailChange.update({ where: { id: ch.id }, data: { status: "reverted", revertedAt: now, oldEmail: null, newEmail: null } });
    await cancelDeletion(tx);
    await audit({ actorType: "system", action: "customer.email_change_reverted", entityType: "customer", entityId: ch.customerId, after: { troca: ch.id, ...moved, senhaApagada: true, exclusaoCancelada: deletionCancelled } }, tx);
    return "reverted" as const;
  }).catch(async (e) => {
    // B-B1: o e-mail antigo foi ocupado no meio (índice único) → contestada, numa transação nova; nunca 500
    if (!isUniqueViolation(e)) throw e;
    return db.$transaction((tx) => contest(tx, "antigo_ocupado"));
  });
  // MÉDIA-2 da revisão da junção (6370585259): o registro dos pedidos só DEPOIS do commit — uma falha dele nunca desfaz o "não fui eu"
  if (r !== "invalid" && cancelledIds.length) await closeCancelledInRegistry(cancelledIds, "nao_fui_eu");
  // baixa da mesma revisão: a "Correção" desta troca foi desfeita — deixa de ser "Atendido" e não guarda mais o e-mail de quem trocou
  if (r === "reverted") {
    try { await markEmailChangeUndone(db, ch.id, old, now); }
    catch (e) { console.warn(`[privacidade] registro da troca ${ch.id.slice(0, 8)} não atualizado: ${(e as Error)?.name ?? "erro"}`); }
  }
  if (r === "reverted") {
    void sendAccountSecurityEmail(old, { kind: "email_change_reverted" });
    if (deletionCancelled) await notifyDeletionCancelled(ch.customerId);
    if (neu) void sendAccountSecurityEmail(neu, { kind: "email_change_reverted_new" });   // M-4
    void sendPrivacyOwnerNotice("email_change_reverted");
  }
  if (r === "contested") void sendPrivacyOwnerNotice("email_change_contested");
  return { status: r };
}

/** Job: depois do prazo, o e-mail antigo e o novo saem da linha (o "não fui eu" já não vale); troca pendente vencida perde o e-mail novo. */
export async function purgeEmailChanges(now = new Date()) {
  const kept = await db.customerEmailChange.updateMany({ where: { status: "done", revertUntil: { lt: now }, OR: [{ oldEmail: { not: null } }, { newEmail: { not: null } }] }, data: { oldEmail: null, newEmail: null } });
  const expired = await db.customerEmailChange.updateMany({ where: { status: "pending", expiresAt: { lt: now } }, data: { status: "expired", newEmail: null } });
  // contestada: o e-mail antigo fica para o atendimento resolver, no máximo 30 dias depois do prazo do link
  const contested = await db.customerEmailChange.updateMany({ where: { status: "contested", revertUntil: { lt: new Date(now.getTime() - 30 * 86_400_000) }, oldEmail: { not: null } }, data: { oldEmail: null, newEmail: null } });
  return { apagados: kept.count, vencidos: expired.count, contestadas: contested.count };
}

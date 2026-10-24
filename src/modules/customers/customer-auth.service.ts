/**
 * AUTENTICAÇÃO DO CLIENTE (24B.2) — separada do painel (Auth.js + `users`). Nada aqui toca `users`, papéis ou permissões.
 *  - conta: nome + e-mail + senha (Argon2id, `@/lib/password`) → código de CONFIRMAÇÃO por e-mail → conta ativa.
 *    O código de confirmação só vale no navegador que provou a senha (token aleatório em cookie httpOnly; no banco o
 *    SHA-256) e a senha aplicada é a que ESSE navegador escolheu (`pending_password_hash`). Assim, um cadastro alheio
 *    com o mesmo e-mail nunca faz o dono ativar uma conta com a senha de outra pessoa.
 *  - login: e-mail + senha. Erro sempre "E-mail ou senha inválidos." (mesmo custo de Argon2id exista ou não a conta).
 *    Conta não confirmada só é revelada a quem acertou a senha → novo código de confirmação.
 *  - recuperação: e-mail → código de uso único (resposta neutra) → nova senha. Revoga TODAS as sessões.
 *  - troca logado: exige a senha atual; mantém a sessão atual e revoga as demais.
 *  - códigos: 6 dígitos (`randomInt`), HMAC no banco, validade curta, tentativas limitadas, só o último vale, uso único.
 *    R-88: além das 5 tentativas por código, teto de tentativas ERRADAS por e-mail e finalidade numa janela de 24 h, somado
 *    no banco e contado igual para qualquer e-mail digitado (sem oráculo); no teto, nenhum código vale (`locked`). Teto de
 *    códigos emitidos por endereço na mesma janela. Ver docs/05-seguranca/R-88_TETO_TENTATIVAS_CODIGO.md.
 *  - sessão: token aleatório (256 bits) só no cookie; no banco só o SHA-256; revogável; novo token a cada login.
 *  - vínculo: pedidos já ficam no `Customer` do e-mail (checkout); a conta só os mostra DEPOIS que o e-mail é comprovado
 *    (confirmação ou redefinição por código). A 1ª comprovação é auditada (`customer.email_verified` + nº de pedidos).
 *  - nada de senha, hash, código, token ou e-mail em log, auditoria ou analytics.
 */
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { customerLoginIpLogOn } from "@/lib/customer-login-ip";
import { normalizeIp } from "@/lib/client-ip";
import { db, Prisma } from "@/lib/db";
import { serverSecret } from "@/lib/access-grant";
import { env } from "@config/env";
import { customerAccount } from "@config/customer-account";
import { createRateLimiter } from "@/lib/rate-limit";
import { hashPassword, spendPasswordTime, verifyPassword } from "@/lib/password";
import { audit } from "@/modules/audit/audit.service";
import { sendAccessCodeEmail, sendAccountSecurityEmail } from "@/modules/notifications/notifications.service";
import { customerPasswordError } from "./password-policy";
import { hasControlChars } from "@/lib/text";
import { notAnonymized } from "@/lib/anonymized-email";
import { TOMBSTONE_SELECT, hasTombstone } from "@/modules/orders/order-tombstone";
import { decodeCodeTicketCookie, decodeOAuthStateCookie, encodeCodeTicketCookie, encodeOAuthStateCookie, isGoogleOwnedEmail, type OAuthStateCookie } from "./google-oauth";

const C = customerAccount;
const emailSchema = z.string().trim().toLowerCase().max(254).email().refine(notAnonymized);   // G-20 (LGPD, PR-L2)
const codeSchema = z.string().trim().regex(new RegExp(`^\\d{${C.code.length}}$`));
const orderNumberSchema = z.string().trim().regex(/^\d{1,12}$/);
const nameSchema = z.string().trim().min(2).max(120).refine((v) => !hasControlChars(v));   // R-104 (B-4): recusado no cadastro, antes de gastar o código
/** senha como veio (sem trim: espaços contam); o teto evita Argon2id sobre entradas gigantes */
const rawPassword = (v: unknown) => (typeof v === "string" && v.length <= C.password.maxLength * 4 ? v : "");

/**
 * `login`: o código do "Entrar com o Google" fora do Gmail (M-1, LOGIN_GOOGLE.md §10) — preso a este navegador. LGPD, PR-L3 (R-08 §15):
 * `account_delete`, `email_change_current`, `email_change_new` e `data_export` (baixar os dados, ALTA-1 da revisão do #103) — códigos da conta presos à SESSÃO que os pediu.
 */
export const PURPOSES = ["order_lookup", "verify_email", "password_reset", "quote_access", "quote_list", "login", "account_delete", "email_change_current", "email_change_new", "data_export"] as const;
/**
 * Tetos de emissão do R-88 por endereço, em GRUPOS separados (M-3 da revisão do #103): os códigos de CONTA (cadastro, "esqueci minha
 * senha", Google) não dividem a cota com os de SESSÃO (excluir, trocar e-mail, baixar dados) — uma sessão roubada pedindo códigos de
 * sessão não esgota o "esqueci minha senha" do dono. Os de consulta (pedido/orçamento) contam todos, como antes.
 */
const ACCOUNT_PURPOSES: readonly Purpose[] = ["verify_email", "password_reset", "login"];
const SESSION_PURPOSES: readonly Purpose[] = ["account_delete", "email_change_current", "email_change_new", "data_export"];
export type Purpose = (typeof PURPOSES)[number];
export type RequestResult = { status: "sent" } | { status: "invalid"; field: "email" | "order" } | { status: "limited" };
export type QuoteRequestResult = { status: "sent" } | { status: "invalid"; field: "email" | "quote" } | { status: "limited" } | { status: "closed" };
export type Session = { token: string; expiresAt: Date };
/** Caminhos que comprovam o e-mail e transformam a linha em conta (auditoria `via`). */
type VerifiedVia = "confirmation" | "password_reset" | "google";
/** vínculo do navegador com a confirmação pendente (vai para cookie httpOnly) */
/** `name` (R-104): o nome digitado no cadastro — vai no cookie e vale na confirmação (quem provou o e-mail escolheu). */
export type ConfirmationTicket = { token: string; email: string; expiresAt: Date; name?: string };
type Field = "name" | "email" | "password" | "confirm" | "current";
export type Invalid = { status: "invalid"; field: Field; message: string };

// ---------------------------------------------------------------- limites (em memória: por processo)
const L = {
  reqIp: createRateLimiter(C.rate.requestPerIp), reqEmail: createRateLimiter(C.rate.requestPerEmail),
  verIp: createRateLimiter(C.rate.verifyPerIp),
  loginIpEmail: createRateLimiter(C.rate.loginPerIpEmail), loginIp: createRateLimiter(C.rate.loginPerIp), loginEmail: createRateLimiter(C.rate.loginPerEmail),
  signupIp: createRateLimiter(C.rate.signupPerIp), signupEmail: createRateLimiter(C.rate.signupPerEmail),
  resendEmail: createRateLimiter(C.rate.resendPerEmail),
  resetIp: createRateLimiter(C.rate.resetPerIp), resetEmail: createRateLimiter(C.rate.resetPerEmail),
  change: createRateLimiter(C.rate.passwordChangePerCustomer),
};
const K = {
  reqIp: (ip: string) => `conta-pedir-ip:${ip}`, reqEmail: (e: string) => `conta-pedir-email:${e}`, verIp: (ip: string) => `conta-validar-ip:${ip}`,
  loginIpEmail: (ip: string, e: string) => `conta-login-ip-email:${ip}|${e}`, loginIp: (ip: string) => `conta-login-ip:${ip}`, loginEmail: (e: string) => `conta-login-email:${e}`,
  signupIp: (ip: string) => `conta-cadastro-ip:${ip}`, signupEmail: (e: string) => `conta-cadastro-email:${e}`, resendEmail: (e: string) => `conta-reenvio-email:${e}`,
  resetIp: (ip: string) => `conta-recuperar-ip:${ip}`, resetEmail: (e: string) => `conta-recuperar-email:${e}`, change: (id: string) => `conta-trocar-senha:${id}`,
};
/** R-33: camada de IP só com IP de origem CONFIÁVEL; sem política (null) ficam os limites por e-mail/código/conta. */
const ipAllowed = (limiter: { hit: (k: string) => { allowed: boolean } }, key: (ip: string) => string, ip: string | null) => !ip || limiter.hit(key(ip)).allowed;
export function resetCustomerAuthLimitsForTests(ip: string, email?: string, customerId?: string) {
  L.reqIp.reset(K.reqIp(ip)); L.verIp.reset(K.verIp(ip)); L.loginIp.reset(K.loginIp(ip)); L.signupIp.reset(K.signupIp(ip)); L.resetIp.reset(K.resetIp(ip));
  if (email) {
    L.reqEmail.reset(K.reqEmail(email)); L.loginIpEmail.reset(K.loginIpEmail(ip, email)); L.loginEmail.reset(K.loginEmail(email));
    L.signupEmail.reset(K.signupEmail(email)); L.resendEmail.reset(K.resendEmail(email)); L.resetEmail.reset(K.resetEmail(email));
  }
  if (customerId) L.change.reset(K.change(customerId));
}

// ---------------------------------------------------------------- segredos
function secret(): string {
  // fonte única em lib/access-grant (também assina as permissões de pedido do R-71): AUTH_SECRET/APP_ENCRYPTION_KEY,
  // obrigatórios em produção (config/env); em dev sem eles, chave do processo
  return serverSecret();
}
/** `subjectId`: o pedido (order_lookup) ou o orçamento (quote_access) a que o código está preso; a finalidade entra no HMAC */
const codeHash = (purpose: Purpose, email: string, code: string, subjectId: string | null) =>
  createHmac("sha256", secret()).update(`${purpose}|${email}|${subjectId ?? ""}|${code}`).digest("hex");
export const sessionTokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
/**
 * LGPD, PR-L1: referência de um e-mail para a AUDITORIA, sem o e-mail (16 caracteres). HMAC com o segredo do servidor e rótulo
 * próprio: um hash simples se confirmaria por lista de e-mails. Mora aqui porque o segredo só é usado nos módulos de permissão e
 * de código (guarda do R-71, `order-access-callers.test.ts`).
 */
export const auditEmailRef = (purpose: "privacy_export" | "privacy_anonymize" | "fiscal_notice" | "privacy_request" | "email_change", email: string) =>
  createHmac("sha256", secret()).update(`audit_email_ref|${purpose}|${email.trim().toLowerCase()}`).digest("hex").slice(0, 16);
/**
 * LGPD, PR-L2 (G-19, D-10): marca pseudônima do e-mail para o limite de cupom por cliente sobreviver à anonimização. HMAC inteiro
 * com o segredo do servidor e rótulo próprio — sem a chave, não se confirma por lista de e-mails.
 */
export const couponSubjectHash = (email: string) =>
  createHmac("sha256", secret()).update(`coupon_subject|${email.trim().toLowerCase()}`).digest("hex");
const newCode = () => String(randomInt(0, 10 ** C.code.length)).padStart(C.code.length, "0");
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const validToken = (t: unknown): t is string => typeof t === "string" && t.length >= 32 && t.length <= 100;
function newTicket(email: string, name?: string): ConfirmationTicket {
  return { token: randomBytes(32).toString("base64url"), email, expiresAt: new Date(Date.now() + C.confirmation.ttlMinutes * 60_000), ...(name ? { name } : {}) };
}

/**
 * R-104: a linha de VISITANTE (criada por uma compra sem conta) guarda telefone e documento de QUEM COMPROU, que pode não ser
 * a dona do e-mail. Quando ela vira conta (confirmação do cadastro, redefinição de senha ou login com o Google), esses dados saem — o pedido
 * continua com os dele (`customerSnapshot`). A auditoria registra QUAIS campos, nunca os valores.
 */
async function clearInheritedGuestData(tx: Prisma.TransactionClient, c: { id: string; isGuest: boolean; phone: string | null; document: string | null }, via: VerifiedVia) {
  if (!c.isGuest) return {};
  const fields = [c.phone ? "phone" : null, c.document ? "document" : null].filter((f): f is string => !!f);
  if (fields.length) await audit({ actorType: "customer", actorId: c.id, action: "customer.guest_data_cleared", entityType: "customer", entityId: c.id, after: { fields, via } }, tx);
  return { phone: null, document: null, documentType: null };
}

/**
 * Escopo de "só o último código vale": (e-mail, finalidade) — um pedido novo invalida os códigos anteriores dessa
 * finalidade para esse e-mail, de QUALQUER pedido/orçamento. Emitir e consumir passam por esta trava de transação
 * (SEC-01/F2): sem ela, duas emissões concorrentes não se viam e deixavam dois códigos ativos.
 */
async function lockCodeScope(tx: Prisma.TransactionClient, email: string, purpose: Purpose) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customer_access_code|${purpose}|${email}`}, 0))`;
}

/** R-88: trava das EMISSÕES de um endereço (todas as finalidades) — o teto por endereço não estoura com pedidos simultâneos.
 *  Ordem fixa: esta trava antes da do escopo (só a emissão pega as duas; a validação só a do escopo). */
async function lockIssueScope(tx: Prisma.TransactionClient, email: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customer_access_code_issue|${email}`}, 0))`;
}

// ---------------------------------------------------------------- R-88: teto de tentativas erradas por e-mail e finalidade
/** Chave da contagem: HMAC do e-mail com o segredo do servidor — o e-mail digitado (de cliente ou não) nunca é gravado. */
const failureSubject = (email: string) => createHmac("sha256", secret()).update(`access_code_failure|${email}`).digest("hex");
/** Já são `maxWrongPerWindow` erradas na janela para (e-mail, finalidade)? Chamar sob a trava do escopo. */
async function wrongCapReached(tx: Prisma.TransactionClient | typeof db, email: string, purpose: Purpose) {
  const [r] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM access_code_failures
    WHERE subject_hash = ${failureSubject(email)} AND purpose = ${purpose} AND created_at > now() - (${C.code.capWindowHours}::int * interval '1 hour')`;
  return r!.n >= C.code.maxWrongPerWindow;
}
/** Grava uma tentativa errada — exista ou não código, conta, pedido ou orçamento para o e-mail. Sob a trava do escopo. */
async function recordWrongAttempt(tx: Prisma.TransactionClient, email: string, purpose: Purpose) {
  await tx.$executeRaw`INSERT INTO access_code_failures (subject_hash, purpose) VALUES (${failureSubject(email)}, ${purpose})`;
}
/** Tentativa que nem chega a um código (ex.: pedido inexistente): conta igual — senão o aviso de teto revelaria o caso. */
async function wrongWithoutCode(email: string, purpose: Purpose): Promise<"invalid" | "locked"> {
  return db.$transaction(async (tx) => {
    await lockCodeScope(tx, email, purpose);
    if (await wrongCapReached(tx, email, purpose)) return "locked" as const;
    await recordWrongAttempt(tx, email, purpose);
    return "invalid" as const;
  });
}
/**
 * Desbloqueio ANTECIPADO (operação, `pnpm ops:unlock-codes`): só com pedido do próprio cliente (WhatsApp) e conferência de
 * identidade. Apaga as tentativas erradas E os códigos já emitidos do e-mail (de uma finalidade ou de todas) — nenhum código
 * antigo continua valendo. O teto diário de ENVIO só fica livre sem finalidade (com finalidade, os códigos das outras seguem
 * contando: `remainingCodes`). Apagar os `verify_email` encerra o cadastro em andamento: o cliente refaz o cadastro ou usa
 * "Esqueci minha senha" (quem comprou sem conta não tem senha gravada — a do cadastro só existia no código apagado).
 * Auditado com o operador e o id do cliente (se houver conta), nunca com o e-mail. Pelo painel (`unlockAccessCodesFromPanel`),
 * `actorId` = usuário logado (auditoria `user`); pelo script, `system`.
 */
export async function clearAccessCodeFailures(rawEmail: string, o: { purpose?: Purpose; operator: string; actorId?: string }) {
  const email = emailSchema.parse(rawEmail);
  // revisão do delta do PR #34 (achado 3): o uso antigo (`<e-mail> [finalidade]`) punha a finalidade no lugar do operador
  const operator = z.string().trim().min(1).max(80)
    .refine((v) => !(PURPOSES as readonly string[]).includes(v) && !v.includes("@"), "operador inválido: o nome de quem atendeu (nunca uma finalidade nem um e-mail)")
    .parse(o.operator);
  const subject = failureSubject(email); const purpose = o.purpose;
  return db.$transaction(async (tx) => {
    await lockIssueScope(tx, email);
    const deletedFailures = purpose
      ? await tx.$executeRaw`DELETE FROM access_code_failures WHERE subject_hash = ${subject} AND purpose = ${purpose}`
      : await tx.$executeRaw`DELETE FROM access_code_failures WHERE subject_hash = ${subject}`;
    const deletedCodes = (await tx.customerAccessCode.deleteMany({ where: { email, ...(purpose ? { purpose } : {}) } })).count;
    const customer = await tx.customer.findUnique({ where: { email }, select: { id: true } });
    await audit({ actorType: o.actorId ? "user" : "system", actorId: o.actorId ?? null, action: "customer.access_codes_unlocked", entityType: "customer", entityId: customer?.id ?? null,
      after: { operator, purpose: purpose ?? "all", deletedFailures, deletedCodes } }, tx);
    const remainingCodes = await tx.customerAccessCode.count({ where: { email, createdAt: { gt: new Date(Date.now() - C.code.capWindowHours * 3_600_000) } } });
    return { deletedFailures, deletedCodes, remainingCodes };
  });
}
/** Limpeza diária (worker): a janela é de 24 h; linhas com mais de 2 dias não servem para nada. */
export async function purgeAccessCodeFailures() {
  const deleted = await db.$executeRaw`DELETE FROM access_code_failures WHERE created_at < now() - interval '2 days'`;
  // R-99 (revisão do PR #47, BAIXA-7): a senha de cadastro vencida não fica guardada sem prazo
  const signupMarksCleared = await db.$executeRaw`UPDATE customers SET pending_signup_hash = NULL, pending_signup_until = NULL WHERE pending_signup_until < now()`;
  return { deleted, signupMarksCleared };
}

/**
 * Emite um código (invalida os anteriores do mesmo e-mail/finalidade) e envia por e-mail. R-88: não emite (nem envia) se o
 * (e-mail, finalidade) está no teto de erradas (`locked`) ou se o endereço já recebeu `maxIssuedPerWindow` códigos na janela
 * (`capped`). NINGUÉM mostra `capped` (telas neutras e login respondem igual), e o teto dos códigos de CONTA não enxerga os de
 * pedido/orçamento, que só existem quando há pedido/orçamento (revisão do PR #34, achado 1, e do delta). Sem emitir, a
 * transação ainda grava e apaga uma marca (como a validação uniforme do SEC-01): o commit espera o flush do WAL do mesmo jeito.
 */
/**
 * `browser`: o código só vale no navegador (sessão, ou o comprovante do Google — M-1) que o pediu — o SHA-256 entra no HMAC do código (como o pedido/orçamento entra), sem
 * coluna: o `CHECK` do banco reserva `binding_hash` à confirmação do cadastro (`verify_email`). Em outro navegador, o código certo não
 * confere e conta como tentativa errada. `target`: o destino mascarado que o e-mail do código mostra (troca de e-mail, PR-L3).
 */
async function issueCode(email: string, purpose: Purpose, o: { orderId?: string; orderNumber?: string; quoteId?: string; quoteNumber?: string; binding?: string; browser?: string; target?: string; pendingPasswordHash?: string } = {}): Promise<"issued" | "locked" | "capped"> {
  const code = newCode();
  const orderId = o.orderId ?? null; const quoteId = o.quoteId ?? null;
  const outcome = await db.$transaction(async (tx) => {
    await lockIssueScope(tx, email);
    await lockCodeScope(tx, email, purpose);
    const locked = await wrongCapReached(tx, email, purpose);
    // Revisão do delta do PR #34 (achado 1, ALTA): códigos de CONTA (confirmar e-mail, redefinir senha) contam só os de conta —
    // os de pedido/orçamento só existem quando há pedido/orçamento, e quem sabe a senha de uma conta não confirmada veria a
    // diferença nos logins seguintes. Códigos de consulta contam todos (o envio total fica em até 2 × o teto por endereço).
    const group = ACCOUNT_PURPOSES.includes(purpose) ? ACCOUNT_PURPOSES : SESSION_PURPOSES.includes(purpose) ? SESSION_PURPOSES : null;
    const [issued] = group
      ? await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM customer_access_codes
          WHERE email = ${email} AND purpose = ANY(${[...group]}::text[]) AND created_at > now() - (${C.code.capWindowHours}::int * interval '1 hour')`
      : await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM customer_access_codes
          WHERE email = ${email} AND created_at > now() - (${C.code.capWindowHours}::int * interval '1 hour')`;
    if (locked || issued!.n >= C.code.maxIssuedPerWindow) {
      const [mark] = await tx.$queryRaw<{ id: bigint }[]>`INSERT INTO access_code_verify_marks DEFAULT VALUES RETURNING id`;
      await tx.$executeRaw`DELETE FROM access_code_verify_marks WHERE id = ${mark!.id}`;
      return locked ? "locked" as const : "capped" as const;
    }
    await tx.customerAccessCode.updateMany({ where: { email, purpose, consumedAt: null }, data: { consumedAt: new Date() } });
    await tx.customerAccessCode.create({ data: { email, purpose, orderId, quoteId, codeHash: codeHash(purpose, email, code, orderId ?? quoteId ?? o.browser ?? null), bindingHash: o.binding ?? null,
      pendingPasswordHash: o.pendingPasswordHash ?? null, expiresAt: new Date(Date.now() + C.code.ttlMinutes * 60_000) } });
    return "issued" as const;
  });
  if (outcome !== "issued") return outcome;
  // envio fora da resposta: o tempo não denuncia nada e falha de e-mail não vira mensagem diferente
  if (purpose === "order_lookup") void sendAccessCodeEmail(email, code, "order_lookup", C.code.ttlMinutes, o.orderNumber);
  else if (purpose === "quote_access") void sendAccessCodeEmail(email, code, "quote_access", C.code.ttlMinutes, o.quoteNumber);
  else if (purpose === "quote_list") void sendAccessCodeEmail(email, code, "quote_list", C.code.ttlMinutes);
  else if (purpose === "login") void sendAccessCodeEmail(email, code, "google_login", C.code.ttlMinutes);
  else if (purpose === "verify_email" || purpose === "password_reset" || purpose === "account_delete" || purpose === "data_export") void sendAccountSecurityEmail(email, { kind: purpose, code, minutes: C.code.ttlMinutes });
  else void sendAccountSecurityEmail(email, { kind: purpose, code, minutes: C.code.ttlMinutes, target: o.target ?? "" });
  return "issued";
}

type Consumed = { ok: true; pendingPasswordHash: string | null } | { ok: false; locked: boolean };
/**
 * Consome UM código válido (o mais recente, não usado, no prazo, abaixo do limite de tentativas). Atômico. R-88: no teto de
 * erradas, recusa ANTES de conferir (nem o certo vale; nada é gravado); errar grava a tentativa, exista ou não código.
 */
async function consumeCode(tx: Prisma.TransactionClient, email: string, purpose: Purpose, code: string, o: { orderId?: string; quoteId?: string; binding?: string; browser?: string } = {}): Promise<Consumed> {
  const orderId = o.orderId ?? null; const quoteId = o.quoteId ?? null; const binding = o.binding ?? null;
  await lockCodeScope(tx, email, purpose);
  if (await wrongCapReached(tx, email, purpose)) return { ok: false, locked: true };
  const rows = await tx.$queryRaw<{ id: string; code_hash: string; attempts: number; pending_password_hash: string | null }[]>`
    SELECT id, code_hash, attempts, pending_password_hash FROM customer_access_codes
    WHERE email = ${email} AND purpose = ${purpose} AND consumed_at IS NULL AND expires_at > now()
      AND order_id IS NOT DISTINCT FROM ${orderId}::uuid AND quote_id IS NOT DISTINCT FROM ${quoteId}::uuid
      AND binding_hash IS NOT DISTINCT FROM ${binding}::char(64)
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE`;
  const row = rows[0];
  if (!row || row.attempts >= C.code.maxAttempts) { await recordWrongAttempt(tx, email, purpose); return { ok: false, locked: false }; }
  if (!sameHash(row.code_hash, codeHash(purpose, email, code, orderId ?? quoteId ?? o.browser ?? null))) {
    await tx.customerAccessCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 }, ...(row.attempts + 1 >= C.code.maxAttempts ? { consumedAt: new Date() } : {}) } });
    await recordWrongAttempt(tx, email, purpose);
    return { ok: false, locked: false };
  }
  await tx.customerAccessCode.updateMany({ where: { email, purpose, consumedAt: null }, data: { consumedAt: new Date() } });   // uso único
  return { ok: true, pendingPasswordHash: row.pending_password_hash };
}

/** 1ª comprovação do e-mail: conta ativa, pedidos que já estavam no cadastro deste e-mail passam a aparecer (auditado). */
async function markVerified(tx: Prisma.TransactionClient, customerId: string, via: VerifiedVia) {
  const orders = await tx.order.count({ where: { customerId } });
  await audit({ actorType: "customer", actorId: customerId, action: "customer.email_verified", entityType: "customer", entityId: customerId, after: { ordersLinked: orders, via } }, tx);
}

// ---------------------------------------------------------------- cadastro
export type SignupResult = { status: "sent"; ticket: ConfirmationTicket } | Invalid | { status: "limited" };

/**
 * Cadastro. Resposta IGUAL exista ou não conta com o e-mail ("enviamos um código"):
 *  - e-mail novo → conta pendente (não verificada) SEM senha utilizável + código preso a este navegador (R-99, conferência do
 *    delta do PR #47, ALTA-A: a senha escolhida fica só na marca de 60 min e no código, como em qualquer linha — a confirmação
 *    a aplica);
 *  - e-mail sem conta confirmada (compra como visitante ou cadastro não confirmado) → só o código, com a senha escolhida
 *    guardada NO CÓDIGO (a conta só recebe a senha ao confirmar);
 *  - conta já confirmada → nenhum código; e-mail avisando "você já tem conta" (entrar / esqueci minha senha).
 */
export async function signUp(raw: unknown, ctx: { ip: string | null }): Promise<SignupResult> {
  const r = raw as { name?: unknown; email?: unknown; password?: unknown; confirm?: unknown } | null;
  const name = nameSchema.safeParse(r?.name);
  if (!name.success) return { status: "invalid", field: "name", message: "Informe seu nome." };
  const email = emailSchema.safeParse(r?.email);
  if (!email.success) return { status: "invalid", field: "email", message: "Informe um e-mail válido." };
  const password = rawPassword(r?.password);
  const weak = customerPasswordError(password, { email: email.data });
  if (weak) return { status: "invalid", field: "password", message: weak };
  if (password !== r?.confirm) return { status: "invalid", field: "confirm", message: "As senhas não são iguais." };
  if (!ipAllowed(L.signupIp, K.signupIp, ctx.ip) || !L.signupEmail.hit(K.signupEmail(email.data)).allowed) return { status: "limited" };

  const pending = await hashPassword(password);   // sempre (mesmo custo em todos os casos)
  const ticket = newTicket(email.data, name.data);
  const existing = await db.customer.findUnique({ where: { email: email.data }, select: { id: true, emailVerifiedAt: true, deletedAt: true } });
  if (existing?.deletedAt) return { status: "sent", ticket };
  // R-99: TODA linha (nova, visitante, não confirmada ou confirmada) guarda a senha deste cadastro por 60 min, e só ela — o login
  // com ela responde "Falta confirmar seu e-mail" do mesmo jeito em todos os casos, e só enquanto vale (ver `logInWithPassword`)
  const mark = { pendingSignupHash: pending, pendingSignupUntil: new Date(Date.now() + C.confirmation.ttlMinutes * 60_000) };
  if (existing) await db.customer.update({ where: { id: existing.id }, data: mark });
  if (existing?.emailVerifiedAt) { void sendAccountSecurityEmail(email.data, { kind: "signup_existing" }); return { status: "sent", ticket }; }
  if (!existing) {
    await db.$transaction(async (tx) => {
      const c = await tx.customer.create({ data: { email: email.data, name: name.data, passwordHash: null, ...mark, isGuest: false, emailVerifiedAt: null }, select: { id: true } });
      await audit({ actorType: "customer", actorId: c.id, action: "customer.account_created", entityType: "customer", entityId: c.id, after: { verified: false } }, tx);
    }).catch(async (e) => {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
      await db.customer.updateMany({ where: { email: email.data, deletedAt: null }, data: mark });   // corrida com outro cadastro: o último vale, neutro
    });
  }
  await issueCode(email.data, "verify_email", { binding: sessionTokenHash(ticket.token), pendingPasswordHash: pending });
  return { status: "sent", ticket };
}

// ---------------------------------------------------------------- login
export type LoginResult = { status: "ok"; customerId: string; session: Session } | { status: "unverified"; ticket: ConfirmationTicket } | { status: "invalid" } | { status: "limited" } | { status: "locked" };

/**
 * R-99 (revisão independente do PR #47, ALTA-1 e MÉDIA-2): os DOIS caminhos que respondem "Falta confirmar seu e-mail" (senha
 * de conta não confirmada e senha do último cadastro) seguem a MESMA regra, exista ou não conta, código ou teto cheio:
 *  1. o teto de erradas do R-88 decide primeiro (`locked`, sem emitir);
 *  2. SEMPRE conta no limite de reenvio por e-mail (3 a cada 15 min), reaproveitando ou não;
 *  3. o comprovante válido que ESTE navegador apresentou (mesmo e-mail) é mantido — só sem ele sai um novo;
 *  4. código novo só sem código vivo preso ao comprovante e com a conta não confirmada (`pendingPasswordHash` nulo = conta
 *     confirmada: nenhum código nem e-mail). `capped` responde igual a `issued`.
 * Assim a resposta e o comprovante dependem só dos limites e das erradas, iguais para qualquer e-mail. O trabalho de banco
 * ainda difere em milissegundos (sem `issueCode` para a conta confirmada) — classe do R-95.
 */
async function awaitingConfirmation(email: string, presented: { token?: unknown; email?: unknown; name?: unknown } | null | undefined, pendingPasswordHash: string | null): Promise<LoginResult> {
  if (await wrongCapReached(db, email, "verify_email")) return { status: "locked" };
  if (!L.resendEmail.hit(K.resendEmail(email)).allowed) return { status: "limited" };
  const keep = !!presented && validToken(presented.token) && presented.email === email;
  // R-104 (revisão do merge da main no PR #46, M-1): o comprovante mantido continua levando o nome digitado no cadastro; em
  // outro navegador não há de onde tirá-lo — sai sem nome e a confirmação mantém o da linha (R-106 d)
  const name = keep ? nameSchema.safeParse(presented!.name) : null;
  const ticket: ConfirmationTicket = keep ? { token: presented!.token as string, email, expiresAt: new Date(Date.now() + C.confirmation.ttlMinutes * 60_000), ...(name?.success ? { name: name.data } : {}) } : newTicket(email);
  const binding = sessionTokenHash(ticket.token);
  const live = await db.customerAccessCode.findFirst({ where: { email, purpose: "verify_email", bindingHash: binding, consumedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } });
  // conferência do delta do PR #47 (BAIXA-B): o resultado da emissão não muda a resposta — `locked` aqui só numa corrida com a
  // 10ª errada (a conferência acima já passou), que a conta confirmada (sem emissão) nunca veria; o `confirmEmail` mostra o bloqueio
  if (!live && pendingPasswordHash) await issueCode(email, "verify_email", { binding, pendingPasswordHash });
  return { status: "unverified", ticket };
}

/** `ctx.ticket`: a confirmação pendente que ESTE navegador já tem (cookie), mantida enquanto valer (R-88, R-99). */
export async function logInWithPassword(raw: unknown, ctx: { ip: string | null; ticket?: { token?: unknown; email?: unknown; name?: unknown } | null }): Promise<LoginResult> {
  const r = raw as { email?: unknown; password?: unknown } | null;
  const email = emailSchema.safeParse(r?.email); const password = rawPassword(r?.password);
  if (!email.success || !password) return { status: "invalid" };
  const ip = ctx.ip;
  const allowed = [ip ? L.loginIpEmail.hit(K.loginIpEmail(ip, email.data)) : null, ip ? L.loginIp.hit(K.loginIp(ip)) : null, L.loginEmail.hit(K.loginEmail(email.data))].every((h) => !h || h.allowed);
  if (!allowed) return { status: "limited" };

  const c = await db.customer.findUnique({ where: { email: email.data }, select: { id: true, passwordHash: true, emailVerifiedAt: true, deletedAt: true, pendingSignupHash: true, pendingSignupUntil: true } });
  const alive = !!c && !c.deletedAt;
  // sem conta, sem senha (visitante, conta antiga por código, conta NOVA ainda não confirmada) ou excluída: mesmo custo e mesma resposta
  const ok = alive && c?.passwordHash ? await verifyPassword(c.passwordHash, password) : await spendPasswordTime(password);
  // R-99: SEMPRE uma segunda conferência (custo constante) — a senha do último cadastro, se ainda vale, ou uma falsa
  const pendingLive = alive && !!c?.pendingSignupHash && !!c.pendingSignupUntil && c.pendingSignupUntil > new Date();
  const okPending = pendingLive ? await verifyPassword(c!.pendingSignupHash!, password) : await spendPasswordTime(password);
  if (!(ok && c?.passwordHash) && !(okPending && c)) return { status: "invalid" };
  // R-99: a senha do ÚLTIMO cadastro (não a da conta) → "Falta confirmar seu e-mail", como o e-mail novo. Visitante ou não
  // confirmado: o código leva a senha do cadastro (como no cadastro). Conta confirmada: nenhum código nem e-mail (e o
  // comprovante não confirma nada — a conta já é confirmada)
  if (!(ok && c.passwordHash)) return awaitingConfirmation(email.data, ctx.ticket, c.emailVerifiedAt ? null : c.pendingSignupHash);
  // senha certa de conta não confirmada — só contas criadas ANTES do R-99 (a conta nova nasce sem senha utilizável). R-88: o
  // teto que decide só conta códigos de CONTA (revisão do delta do PR #34)
  if (!c.emailVerifiedAt) return awaitingConfirmation(email.data, ctx.ticket, c.passwordHash);
  // R-99 (revisão do PR #47, MÉDIA-3): o limite de login por IP+e-mail só zera quando a sessão é criada
  if (ip) L.loginIpEmail.reset(K.loginIpEmail(ip, email.data));
  // R-99: quem entrou com a senha da conta apaga a senha de um cadastro alheio que estivesse valendo
  if (c.pendingSignupHash) await db.customer.update({ where: { id: c.id }, data: { pendingSignupHash: null, pendingSignupUntil: null } });
  const session = await createSession(db, c.id, { ip, method: "password" });
  return { status: "ok", customerId: c.id, session };
}

// ---------------------------------------------------------------- confirmação de e-mail
/** Reenvia o código — só para o navegador que já provou a senha desse e-mail. Resposta neutra. */
export async function resendConfirmation(ticket: { token?: unknown; email?: unknown } | null): Promise<{ status: "sent" } | { status: "limited" }> {
  const email = emailSchema.safeParse(ticket?.email);
  if (!email.success || !validToken(ticket?.token)) return { status: "sent" };
  if (!L.resendEmail.hit(K.resendEmail(email.data)).allowed) return { status: "limited" };
  const binding = sessionTokenHash(ticket.token);
  const prev = await db.customerAccessCode.findFirst({ where: { email: email.data, purpose: "verify_email", bindingHash: binding, pendingPasswordHash: { not: null } },
    orderBy: { createdAt: "desc" }, select: { pendingPasswordHash: true } });
  const c = await db.customer.findUnique({ where: { email: email.data }, select: { emailVerifiedAt: true, deletedAt: true } });
  if (prev?.pendingPasswordHash && c && !c.emailVerifiedAt && !c.deletedAt) await issueCode(email.data, "verify_email", { binding, pendingPasswordHash: prev.pendingPasswordHash });
  return { status: "sent" };
}

export type ConfirmResult = { ok: true; customerId: string; session: Session } | { ok: false; reason: "invalid" | "limited" | "locked" };

/** Código + navegador certo → e-mail comprovado, senha escolhida aplicada, sessão aberta. */
export async function confirmEmail(raw: unknown, ticket: { token?: unknown; email?: unknown; name?: unknown } | null, ctx: { ip: string | null }): Promise<ConfirmResult> {
  if (!ipAllowed(L.verIp, K.verIp, ctx.ip)) return { ok: false, reason: "limited" };
  const code = codeSchema.safeParse((raw as { code?: unknown } | null)?.code); const email = emailSchema.safeParse(ticket?.email);
  if (!code.success || !email.success || !validToken(ticket?.token)) return { ok: false, reason: "invalid" };
  // tentativa errada precisa PERSISTIR (contador) — por isso a validação tem transação própria
  const used = await db.$transaction((tx) => consumeCode(tx, email.data, "verify_email", code.data, { binding: sessionTokenHash(ticket.token as string) }));
  if (!used.ok) return { ok: false, reason: used.locked ? "locked" : "invalid" };
  if (!used.pendingPasswordHash) return { ok: false, reason: "invalid" };
  const pending = used.pendingPasswordHash;
  return db.$transaction(async (tx) => {
    const c = await tx.customer.findUnique({ where: { email: email.data }, select: { id: true, emailVerifiedAt: true, deletedAt: true, isGuest: true, phone: true, document: true } });
    // já confirmada por outro caminho (ex.: redefinição): a senha pendente NÃO sobrescreve
    if (!c || c.deletedAt || c.emailVerifiedAt) return { ok: false as const, reason: "invalid" as const };
    const now = new Date();
    // R-104: o nome é o digitado no cadastro por quem acabou de provar o e-mail (não o de uma linha antiga: visitante ou
    // cadastro não confirmado de outra pessoa); a linha de visitante perde telefone e documento de quem comprou
    const typed = nameSchema.safeParse(ticket?.name);
    const cleared = await clearInheritedGuestData(tx, c, "confirmation");
    await tx.customer.update({ where: { id: c.id }, data: { emailVerifiedAt: now, isGuest: false, passwordHash: pending, passwordChangedAt: now, pendingSignupHash: null, pendingSignupUntil: null, ...(typed.success ? { name: typed.data } : {}), ...cleared } });
    await tx.customerAccessCode.updateMany({ where: { email: email.data, pendingPasswordHash: { not: null } }, data: { pendingPasswordHash: null } });
    await markVerified(tx, c.id, "confirmation");
    return { ok: true as const, customerId: c.id, session: await createSession(tx, c.id, { ip: ctx.ip, method: "email_code" }) };
  });
}

// ---------------------------------------------------------------- e-mail comprovado por provedor externo (Google)
/**
 * "Entrar com o Google": o cookie do state/nonce/PKCE é assinado com o segredo do servidor (o mesmo dos códigos), aqui —
 * o segredo continua só nos módulos de permissão e de código (guarda do R-71).
 */
export const sealGoogleState = (p: OAuthStateCookie) => encodeOAuthStateCookie(p, secret());
export const openGoogleState = (v: string | null | undefined) => decodeOAuthStateCookie(v, secret());

export type VerifiedSignIn =
  | { ok: true; customerId: string; session: Session; created: boolean }
  | { ok: false; reason: "invalid" }
  /** M-1: linha existente fora do Gmail — o código foi para o e-mail; o comprovante vai para ESTE navegador (cookie httpOnly) */
  | { ok: false; reason: "code"; ticket: ConfirmationTicket };

/**
 * "Entrar com o Google" (docs/05-seguranca/LOGIN_GOOGLE.md §3): o provedor COMPROVOU o e-mail. Conta comprovada → só a sessão
 * (nada muda, só a marca do R-99 de um cadastro alheio recente sai). Linha de visitante ou cadastro não confirmado → vira conta
 * como na confirmação: R-104 (sem telefone e documento de quem comprou — R-106 c), nome de quem provou o e-mail, marca do R-99
 * apagada e confirmações pendentes sem valor; a SENHA da linha (cadastro não confirmado legado, anterior ao R-99) é apagada e as
 * sessões dela revogadas — a senha de um cadastro alheio nunca vira a senha da conta (revisão do PR #58, ALTA-1). E-mail novo → conta comprovada SEM senha. Conta excluída → recusa.
 * A linha existente é lida com trava; duas criações simultâneas do mesmo e-mail viram uma conta (a perdedora relê).
 *
 * M-1 (auditoria de 23/10/2026, §10): fora do Gmail, o Google comprovou o e-mail quando a conta Google NASCEU. Nada muda e nenhuma
 * sessão abre sem um código mandado AGORA ao próprio e-mail (`login`, preso a este navegador): `{ reason: "code" }`. Revisão do #101
 * (6361035142, item 1): vale também quando NÃO há linha — sem isso, quem tinha o endereço antes criava a conta (pré-cadastro com sessão de
 * 30 dias) e a resposta (código × entrada direta) dizia se o e-mail tinha cadastro. No Gmail, entra direto (com ou sem linha).
 */
// LGPD D-12 (B-2 da revisão do #102): o IP é OBRIGATÓRIO aqui — todo caminho que abre sessão pelo Google (o retorno e o código) passa o seu
export async function signInWithVerifiedEmail(i: { email: string; name: string | null }, via: "google", login: { ip: string | null }): Promise<VerifiedSignIn> {
  return verifiedSignIn(i, via, false, login);
}

/**
 * A regra em si. `codeProven` = a confirmação com o código (`signInWithGoogleCode`), DEPOIS de consumi-lo — interna (baixa 4 da revisão
 * do #101): nenhum chamador de fora (outro provedor, script) consegue pular o código. `login.ip`: D-12 (o IP vai para o registro de login).
 */
async function verifiedSignIn(i: { email: string; name: string | null }, via: "google", codeProven: boolean, login: { ip: string | null }): Promise<VerifiedSignIn> {
  const o = { codeProven, ip: login?.ip ?? null };
  const email = emailSchema.safeParse(i.email);
  if (!email.success) return { ok: false, reason: "invalid" };
  const typed = nameSchema.safeParse(i.name ?? "");
  const local = email.data.split("@")[0]!.slice(0, 120);
  const name = typed.success ? typed.data : nameSchema.safeParse(local).success ? local : email.data.slice(0, 120);
  const ownedByGoogle = isGoogleOwnedEmail(email.data);
  let firstGoogleEntry = false;
  const attempt = () => db.$transaction(async (tx): Promise<VerifiedSignIn | { ok: false; reason: "needs_code" }> => {
    await tx.$queryRaw`SELECT id FROM customers WHERE email = ${email.data} FOR UPDATE`;
    const c = await tx.customer.findUnique({ where: { email: email.data }, select: { id: true, emailVerifiedAt: true, deletedAt: true, isGuest: true, phone: true, document: true } });
    const now = new Date();
    if (c?.deletedAt) return { ok: false, reason: "invalid" };
    if (!ownedByGoogle && !o.codeProven) return { ok: false, reason: "needs_code" };   // M-1 + revisão do #101: nada é criado nem muda
    // 1ª entrada pelo Google numa linha que já existia: aviso ao e-mail da conta (depois do commit)
    firstGoogleEntry = !!c && (await tx.auditLog.count({ where: { entityType: "customer", entityId: c.id, action: `customer.login_${via}` } })) === 0;
    let id: string; let created = false;
    if (!c) {
      id = (await tx.customer.create({ data: { email: email.data, name, isGuest: false, emailVerifiedAt: now }, select: { id: true } })).id;
      created = true;
      await markVerified(tx, id, via);
    } else if (!c.emailVerifiedAt) {
      id = c.id;
      const cleared = await clearInheritedGuestData(tx, c, via);
      // ALTA-1 (revisão do PR #58): quem tinha senha legada e é o dono do e-mail cria outra pelo "esqueci minha senha"
      await tx.customer.update({ where: { id }, data: { emailVerifiedAt: now, isGuest: false, name, pendingSignupHash: null, pendingSignupUntil: null,
        passwordHash: null, passwordChangedAt: null, ...cleared } });
      await tx.customerSession.updateMany({ where: { customerId: id, revokedAt: null }, data: { revokedAt: now } });
      // confirmações pendentes (de qualquer navegador) deixam de valer: nenhuma senha de cadastro alheio entra depois
      await tx.customerAccessCode.updateMany({ where: { email: email.data, purpose: "verify_email", consumedAt: null }, data: { consumedAt: now } });
      await tx.customerAccessCode.updateMany({ where: { email: email.data, pendingPasswordHash: { not: null } }, data: { pendingPasswordHash: null } });
      await markVerified(tx, id, via);
    } else {
      id = c.id;
      // BAIXA-1 (revisão do PR #58): como o login com senha, a marca do R-99 de um cadastro alheio recente não sobrevive
      await tx.customer.updateMany({ where: { id, pendingSignupHash: { not: null } }, data: { pendingSignupHash: null, pendingSignupUntil: null } });
    }
    await audit({ actorType: "customer", actorId: id, action: `customer.login_${via}`, entityType: "customer", entityId: id, after: { created, ...(o.codeProven ? { comCodigo: true } : {}) } }, tx);
    return { ok: true, customerId: id, session: await createSession(tx, id, { ip: o.ip, method: via }), created };
  });
  let r: Awaited<ReturnType<typeof attempt>>;
  try { r = await attempt(); }
  catch (e) {
    // corrida: outra volta (ou uma compra sem conta) criou a linha entre a leitura e a criação (e-mail único) → segue como linha
    // existente, com a MESMA regra (fora do Gmail, pede código: do lado seguro)
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    r = await attempt();
  }
  if (r.ok && firstGoogleEntry) void sendAccountSecurityEmail(email.data, { kind: "google_linked" });
  if (r.ok || r.reason === "invalid") return r;
  // M-1: código no próprio e-mail, preso a um comprovante novo deste navegador; o nome do Google viaja no comprovante (R-104: vale
  // na confirmação, para quem provar o e-mail). `locked`/`capped` respondem igual: a tela do código mostra o bloqueio ao validar.
  const ticket = newTicket(email.data, typed.success ? typed.data : undefined);
  await issueCode(email.data, "login", { browser: sessionTokenHash(ticket.token) });
  return { ok: false, reason: "code", ticket };
}

export type GoogleCodeResult = { ok: true; customerId: string; session: Session; created: boolean } | { ok: false; reason: "invalid" | "limited" | "locked" };

/** O comprovante do código vai ASSINADO para o cookie (baixa 5 da revisão do #101); o segredo fica neste módulo (guarda do R-71). */
export const sealGoogleCodeTicket = (t: ConfirmationTicket) =>
  encodeCodeTicketCookie({ token: t.token, email: t.email, exp: t.expiresAt.getTime(), ...(t.name ? { name: t.name } : {}) }, secret());
/** Forjado, adulterado ou vencido → null (e a confirmação nem chega a conferir código: nenhuma tentativa é gravada). */
export function openGoogleCodeTicket(v: string | null | undefined): { token: string; email: string; name?: string } | null {
  const t = decodeCodeTicketCookie(v, secret());
  return t ? { token: t.token, email: t.email, ...(t.name ? { name: t.name } : {}) } : null;
}

/**
 * M-1: o código do `login` + o comprovante deste navegador (mesmo e-mail) → as regras do §3 valem, como se o Google fosse dono do
 * endereço. O consumo tem transação própria (a tentativa errada persiste, R-88); depois, a mesma regra de `signInWithVerifiedEmail`
 * (linha relida com trava: anonimizada no meio → conta nova vazia; `deletedAt` → recusa).
 */
export async function signInWithGoogleCode(raw: unknown, ticket: { token?: unknown; email?: unknown; name?: unknown } | null, ctx: { ip: string | null }): Promise<GoogleCodeResult> {
  if (!ipAllowed(L.verIp, K.verIp, ctx.ip)) return { ok: false, reason: "limited" };
  const code = codeSchema.safeParse((raw as { code?: unknown } | null)?.code); const email = emailSchema.safeParse(ticket?.email);
  if (!code.success || !email.success || !validToken(ticket?.token)) return { ok: false, reason: "invalid" };
  const used = await db.$transaction((tx) => consumeCode(tx, email.data, "login", code.data, { browser: sessionTokenHash(ticket.token as string) }));
  if (!used.ok) return { ok: false, reason: used.locked ? "locked" : "invalid" };
  const name = nameSchema.safeParse(ticket?.name);
  const r = await verifiedSignIn({ email: email.data, name: name.success ? name.data : null }, "google", true, { ip: ctx.ip });
  return r.ok ? { ok: true, customerId: r.customerId, session: r.session, created: r.created } : { ok: false, reason: "invalid" };
}

// ---------------------------------------------------------------- recuperação / redefinição
/** "Esqueci minha senha": mesma resposta exista ou não a conta. Código só se houver cadastro com o e-mail. */
export async function requestPasswordReset(raw: unknown, ctx: { ip: string | null }): Promise<RequestResult> {
  const email = emailSchema.safeParse((raw as { email?: unknown } | null)?.email);
  if (!email.success) return { status: "invalid", field: "email" };
  if (!ipAllowed(L.resetIp, K.resetIp, ctx.ip) || !L.resetEmail.hit(K.resetEmail(email.data)).allowed) return { status: "limited" };
  const c = await db.customer.findUnique({ where: { email: email.data }, select: { deletedAt: true } });
  if (c && !c.deletedAt) await issueCode(email.data, "password_reset");
  return { status: "sent" };
}

export type ResetResult = { ok: true } | { ok: false; reason: "invalid" | "limited" | "locked" } | { ok: false; reason: "password"; field: "password" | "confirm"; message: string };

/** Código + nova senha. Senha trocada, código consumido (sem replay), TODAS as sessões revogadas, e-mail comprovado. */
export async function resetPassword(raw: unknown, ctx: { ip: string | null }): Promise<ResetResult> {
  if (!ipAllowed(L.verIp, K.verIp, ctx.ip)) return { ok: false, reason: "limited" };
  const r = raw as { email?: unknown; code?: unknown; password?: unknown; confirm?: unknown } | null;
  const email = emailSchema.safeParse(r?.email); const code = codeSchema.safeParse(r?.code);
  if (!email.success || !code.success) return { ok: false, reason: "invalid" };
  // política antes de gastar a tentativa do código
  const password = rawPassword(r?.password);
  const weak = customerPasswordError(password, { email: email.data });
  if (weak) return { ok: false, reason: "password", field: "password", message: weak };
  if (password !== r?.confirm) return { ok: false, reason: "password", field: "confirm", message: "As senhas não são iguais." };
  const newHash = await hashPassword(password);

  const used = await db.$transaction((tx) => consumeCode(tx, email.data, "password_reset", code.data));
  if (!used.ok) return { ok: false, reason: used.locked ? "locked" : "invalid" };
  const done = await db.$transaction(async (tx) => {
    const c = await tx.customer.findUnique({ where: { email: email.data }, select: { id: true, emailVerifiedAt: true, deletedAt: true, isGuest: true, phone: true, document: true } });
    if (!c || c.deletedAt) return false;
    const now = new Date();
    // R-104: linha de visitante virando conta → sem telefone e documento de quem comprou (o nome fica: este fluxo não pede nome)
    const cleared = await clearInheritedGuestData(tx, c, "password_reset");
    await tx.customer.update({ where: { id: c.id }, data: { passwordHash: newHash, passwordChangedAt: now, emailVerifiedAt: c.emailVerifiedAt ?? now, isGuest: false, pendingSignupHash: null, pendingSignupUntil: null, ...cleared } });
    const revoked = await tx.customerSession.updateMany({ where: { customerId: c.id, revokedAt: null }, data: { revokedAt: now } });
    // confirmações pendentes (de qualquer navegador) deixam de valer: nenhuma senha pendente sobrescreve a nova
    await tx.customerAccessCode.updateMany({ where: { email: email.data, purpose: "verify_email", consumedAt: null }, data: { consumedAt: now } });
    await tx.customerAccessCode.updateMany({ where: { email: email.data, pendingPasswordHash: { not: null } }, data: { pendingPasswordHash: null } });
    if (!c.emailVerifiedAt) await markVerified(tx, c.id, "password_reset");
    await audit({ actorType: "customer", actorId: c.id, action: "customer.password_reset", entityType: "customer", entityId: c.id, after: { sessionsRevoked: revoked.count } }, tx);
    return true;
  });
  if (!done) return { ok: false, reason: "invalid" };
  void sendAccountSecurityEmail(email.data, { kind: "password_changed" });
  return { ok: true };
}

// ---------------------------------------------------------------- troca de senha (logado)
export type ChangeResult = { ok: true } | { ok: false; reason: "limited" } | { ok: false; reason: "no_password" } | { ok: false; reason: "field"; field: "current" | "password" | "confirm"; message: string };

/** Exige a senha atual (conferida no servidor). Mantém a sessão atual e revoga as demais. */
export async function changePassword(customerId: string, currentSessionToken: string | null | undefined, raw: unknown): Promise<ChangeResult> {
  if (!L.change.hit(K.change(customerId)).allowed) return { ok: false, reason: "limited" };
  const r = raw as { current?: unknown; password?: unknown; confirm?: unknown } | null;
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { id: true, email: true, passwordHash: true, deletedAt: true } });
  if (!c || c.deletedAt || !c.passwordHash) return { ok: false, reason: "no_password" };
  const current = rawPassword(r?.current);
  if (!current || !(await verifyPassword(c.passwordHash, current))) return { ok: false, reason: "field", field: "current", message: "A senha atual não confere." };
  const password = rawPassword(r?.password);
  const weak = customerPasswordError(password, { email: c.email });
  if (weak) return { ok: false, reason: "field", field: "password", message: weak };
  if (password !== r?.confirm) return { ok: false, reason: "field", field: "confirm", message: "As senhas não são iguais." };
  if (password === current) return { ok: false, reason: "field", field: "password", message: "A nova senha precisa ser diferente da atual." };
  const newHash = await hashPassword(password);
  const keep = validToken(currentSessionToken) ? sessionTokenHash(currentSessionToken) : "";
  await db.$transaction(async (tx) => {
    const now = new Date();
    await tx.customer.update({ where: { id: c.id }, data: { passwordHash: newHash, passwordChangedAt: now } });
    const revoked = await tx.customerSession.updateMany({ where: { customerId: c.id, revokedAt: null, tokenHash: { not: keep } }, data: { revokedAt: now } });
    await audit({ actorType: "customer", actorId: c.id, action: "customer.password_changed", entityType: "customer", entityId: c.id, after: { otherSessionsRevoked: revoked.count } }, tx);
  });
  void sendAccountSecurityEmail(c.email, { kind: "password_changed" });
  return { ok: true };
}

/** Para a tela "Segurança": só fatos, nada sensível. */
export async function getCustomerSecurity(customerId: string) {
  const [c, sessions] = await Promise.all([
    db.customer.findUnique({ where: { id: customerId }, select: { passwordHash: true, passwordChangedAt: true } }),
    db.customerSession.count({ where: { customerId, revokedAt: null, expiresAt: { gt: new Date() } } }),
  ]);
  return { hasPassword: !!c?.passwordHash, passwordChangedAt: c?.passwordChangedAt ?? null, activeSessions: sessions };
}

// ---------------------------------------------------------------- códigos da conta presos à sessão (LGPD, PR-L3)
export type SessionCodePurpose = "account_delete" | "email_change_current" | "email_change_new" | "data_export";
/** O comprovante do código de sessão: o token da sessão e, se houver, o ESCOPO (B-B3 da revisão do #103: o id da troca de e-mail). */
const sessionBrowser = (sessionToken: string, scope?: string) => sessionTokenHash(scope ? `${sessionToken}|${scope}` : sessionToken);
/** O e-mail como o cadastro o guarda (minúsculas, sem o domínio anonimizado) — a mesma regra de toda entrada de e-mail da conta. */
export const parseAccountEmail = (v: unknown) => emailSchema.safeParse(v);
/**
 * R-08 §15: código de exclusão ou de troca de e-mail para `email`, preso à SESSÃO que o pediu (o SHA-256 do token no HMAC do código).
 * Todas as regras do R-88. `locked`/`capped` não mudam a resposta de quem chama (a tela é neutra; o bloqueio aparece ao validar).
 */
export async function issueSessionCode(email: string, purpose: SessionCodePurpose, sessionToken: string, o: { target?: string; scope?: string } = {}) {
  return issueCode(email, purpose, { browser: sessionBrowser(sessionToken, o.scope), target: o.target });
}
/** Consome o código da sessão — transação própria: a tentativa errada persiste (R-88). */
export async function consumeSessionCode(email: string, purpose: SessionCodePurpose, rawCode: unknown, sessionToken: string, scope?: string): Promise<"ok" | "invalid" | "locked"> {
  const code = codeSchema.safeParse(rawCode);
  if (!code.success || !validToken(sessionToken)) return "invalid";
  const r = await db.$transaction((tx) => consumeCode(tx, email, purpose, code.data, { browser: sessionBrowser(sessionToken, scope) }));
  return r.ok ? "ok" : r.locked ? "locked" : "invalid";
}

// ---------------------------------------------------------------- consulta de pedido sem conta
/** Mesma resposta exista ou não o pedido/e-mail. Só há código se o número E o e-mail da compra baterem. */
export async function requestOrderLookupCode(raw: unknown, ctx: { ip: string | null }): Promise<RequestResult> {
  const r = raw as { email?: unknown; orderNumber?: unknown } | null;
  const email = emailSchema.safeParse(r?.email); const num = orderNumberSchema.safeParse(r?.orderNumber);
  if (!email.success) return { status: "invalid", field: "email" };
  if (!num.success) return { status: "invalid", field: "order" };
  if (!ipAllowed(L.reqIp, K.reqIp, ctx.ip) || !L.reqEmail.hit(K.reqEmail(email.data)).allowed) return { status: "limited" };
  const order = await db.order.findUnique({ where: { number: BigInt(num.data) }, select: { id: true, customerSnapshot: true, customer: { select: { deletedAt: true } } } });
  // LGPD, PR-L2 (§14.5): pedido com lápide (cadastro excluído) nunca recebe código — a mesma resposta neutra
  if (order && !order.customer.deletedAt && String((order.customerSnapshot as { email?: string }).email ?? "").toLowerCase() === email.data) await issueCode(email.data, "order_lookup", { orderId: order.id, orderNumber: num.data });
  return { status: "sent" };
}

export async function verifyOrderLookupCode(raw: unknown, ctx: { ip: string | null }): Promise<{ ok: true; orderId: string } | { ok: false; reason: "invalid" | "limited" | "locked" }> {
  const r = raw as { email?: unknown; orderNumber?: unknown; code?: unknown } | null;
  if (!ipAllowed(L.verIp, K.verIp, ctx.ip)) return { ok: false, reason: "limited" };
  const email = emailSchema.safeParse(r?.email); const num = orderNumberSchema.safeParse(r?.orderNumber); const code = codeSchema.safeParse(r?.code);
  if (!email.success || !num.success || !code.success) return { ok: false, reason: "invalid" };
  // LGPD, PR-L2 (§14.5): pedido com lápide conta como inexistente — um código emitido antes da anonimização não abre nada
  const found = await db.order.findUnique({ where: { number: BigInt(num.data) }, select: { id: true, ...TOMBSTONE_SELECT } });
  const order = found && !hasTombstone(found) ? found : null;   // A-B2 da revisão do #99: também a foto anonimizada
  if (!order) return { ok: false, reason: await wrongWithoutCode(email.data, "order_lookup") };   // R-88: conta igual
  const used = await db.$transaction((tx) => consumeCode(tx, email.data, "order_lookup", code.data, { orderId: order.id }));
  return used.ok ? { ok: true, orderId: order.id } : { ok: false, reason: used.locked ? "locked" : "invalid" };
}

// ---------------------------------------------------------------- consulta de orçamento sem conta (SEC-01)
/** Interruptor de rollback (env `QUOTE_PUBLIC_ACCESS`): fechado = nada público de orçamento funciona, nem pela conta. */
export const quotePublicAccessOpen = () => env.QUOTE_PUBLIC_ACCESS !== "closed";
const NIL_UUID = "00000000-0000-0000-0000-000000000000";
const pendingQuoteIssues = new Set<Promise<void>>();
/** Testes: espera as emissões em segundo plano terminarem (não há outra forma de observar o fim pelo resultado). */
export async function settleQuoteCodeIssuesForTests() { await Promise.allSettled([...pendingQuoteIssues]); }

async function issueQuoteCodeIfRecipient(quoteNumber: string, email: string) {
  const quote = await db.quote.findUnique({ where: { number: BigInt(quoteNumber) }, select: { id: true, email: true } });
  if (quote && quote.email.trim().toLowerCase() === email) await issueCode(email, "quote_access", { quoteId: quote.id, quoteNumber });
}

/**
 * Mesmo desenho da consulta de pedido: resposta IGUAL exista ou não o orçamento, confira ou não o e-mail. R1: a resposta
 * sai ANTES de qualquer consulta ao orçamento — procurar, emitir e enviar acontecem em segundo plano, então o tempo de
 * resposta não depende do caminho de banco. IP só de origem confiável (`rateLimitIpKey`); sem política (null) vale o limite
 * por e-mail (o por IP com chave comum trancaria todos os clientes).
 */
export async function requestQuoteAccessCode(raw: unknown, ctx: { ip: string | null }): Promise<QuoteRequestResult> {
  const r = raw as { email?: unknown; quoteNumber?: unknown } | null;
  const email = emailSchema.safeParse(r?.email); const num = orderNumberSchema.safeParse(r?.quoteNumber);
  if (!num.success) return { status: "invalid", field: "quote" };
  if (!email.success) return { status: "invalid", field: "email" };
  if (!quotePublicAccessOpen()) return { status: "closed" };
  if ((ctx.ip && !L.reqIp.hit(K.reqIp(ctx.ip)).allowed) || !L.reqEmail.hit(K.reqEmail(email.data)).allowed) return { status: "limited" };
  const job: Promise<void> = issueQuoteCodeIfRecipient(num.data, email.data)
    .catch((e) => { console.warn(`[orcamento] falha ao emitir código de consulta: ${(e as Error)?.name ?? "erro"}`); })
    .finally(() => { pendingQuoteIssues.delete(job); });
  pendingQuoteIssues.add(job);
  return { status: "sent" };
}

/**
 * Validação de código de ORÇAMENTO com caminho de banco UNIFORME (revisão 0acd5dd, item 2: medido pela action HTTP, o
 * retorno antecipado do e-mail errado e o commit sem escrita revelavam se o e-mail conferia). Todo caminho — número
 * inexistente, e-mail errado, sem código ativo, código errado, expirado, consumido ou esgotado — executa as MESMAS
 * instruções: escrita durável (marca transitória — o commit sempre espera o flush do WAL), leitura do destinatário,
 * trava do escopo do e-mail INFORMADO, busca do código ativo e o mesmo UPDATE de tentativa (0 linhas quando não há código
 * ativo). Consumo e tentativas são DURÁVEIS antes da resposta (e do cookie). Regras mantidas:
 * só o destinatário ATUAL (R2), 5 tentativas (a 5ª derruba o código), uso único (acerto consome todos do escopo).
 */
async function consumeQuoteCodeUniform(tx: Prisma.TransactionClient, email: string, code: string, quoteId: string, recipientOk: boolean): Promise<"ok" | "invalid" | "locked"> {
  await lockCodeScope(tx, email, "quote_access");
  const locked = await wrongCapReached(tx, email, "quote_access");   // R-88: em todo caminho, destinatário ou não
  const rows = await tx.$queryRaw<{ id: string; code_hash: string; attempts: number }[]>`
    SELECT id, code_hash, attempts FROM customer_access_codes
    WHERE email = ${email} AND purpose = 'quote_access' AND consumed_at IS NULL AND expires_at > now() AND quote_id = ${quoteId}::uuid
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE`;
  const row = rows[0];
  const expected = codeHash("quote_access", email, code, quoteId);              // calculado em todo caminho
  if (locked) return "locked";   // nem o código certo vale; nada é gravado
  const match = sameHash(row?.code_hash ?? "0".repeat(64), expected) && !!row && row.attempts < C.code.maxAttempts && recipientOk;
  if (match) {
    await tx.$executeRaw`UPDATE customer_access_codes SET consumed_at = now() WHERE email = ${email} AND purpose = 'quote_access' AND consumed_at IS NULL`;   // uso único
    return "ok";
  }
  await tx.$executeRaw`UPDATE customer_access_codes SET attempts = attempts + 1,
      consumed_at = CASE WHEN attempts + 1 >= ${C.code.maxAttempts} THEN now() ELSE consumed_at END
    WHERE id = ${row?.id ?? NIL_UUID}::uuid AND consumed_at IS NULL AND attempts < ${C.code.maxAttempts}`;
  await recordWrongAttempt(tx, email, "quote_access");
  return "invalid";
}

/**
 * Código certo → id do orçamento + destinatário (a action grava a permissão neste navegador, presa a esse destinatário).
 * Erro sempre "inválido", com o mesmo caminho de banco (acima). R2: o código só vale para o destinatário ATUAL lido na
 * validação; e a permissão emitida é ASSINADA com esse destinatário e conferida contra o e-mail atual a cada uso
 * (`grantMatches`) — numa troca de e-mail concorrente, o pior caso é uma permissão presa ao e-mail antigo, que não abre
 * nada. Código de quem deixou de ser destinatário nunca gera acesso (e a tentativa conta contra ele).
 */
export async function verifyQuoteAccessCode(raw: unknown, ctx: { ip: string | null }): Promise<{ ok: true; quoteId: string; recipient: string } | { ok: false; reason: "invalid" | "limited" | "closed" | "locked" }> {
  const r = raw as { email?: unknown; quoteNumber?: unknown; code?: unknown } | null;
  if (!quotePublicAccessOpen()) return { ok: false, reason: "closed" };
  if (ctx.ip && !L.verIp.hit(K.verIp(ctx.ip)).allowed) return { ok: false, reason: "limited" };
  const email = emailSchema.safeParse(r?.email); const num = orderNumberSchema.safeParse(r?.quoteNumber); const code = codeSchema.safeParse(r?.code);
  if (!email.success || !num.success || !code.success) return { ok: false, reason: "invalid" };
  const quote = await db.quote.findUnique({ where: { number: BigInt(num.data) }, select: { id: true } });
  const quoteId = quote?.id ?? NIL_UUID;
  const result = await db.$transaction(async (tx) => {
    // Só o caminho que ESCREVE (tentativa errada com código ativo, acerto) esperava o flush do WAL no commit: ~1 ms de
    // diferença medida pela action HTTP. Em vez de afrouxar a durabilidade (revisão 7d191cc: consumo e tentativas se
    // perdiam numa queda), TODO caminho grava e espera o flush: uma marca transitória inserida e apagada aqui mesmo.
    const [mark] = await tx.$queryRaw<{ id: bigint }[]>`INSERT INTO access_code_verify_marks DEFAULT VALUES RETURNING id`;
    await tx.$executeRaw`DELETE FROM access_code_verify_marks WHERE id = ${mark!.id}`;
    // leitura SEM trava: travar só quando o orçamento existe gravava um registro a mais e revelava se o número existe
    const cur = await tx.$queryRaw<{ email: string }[]>`SELECT email FROM quotes WHERE id = ${quoteId}::uuid`;
    return consumeQuoteCodeUniform(tx, email.data, code.data, quoteId, cur[0]?.email.trim().toLowerCase() === email.data);
  });
  if (result === "ok" && quote) return { ok: true, quoteId: quote.id, recipient: email.data };
  return { ok: false, reason: result === "locked" ? "locked" : "invalid" };
}

// ---------------------------------------------------------------- consulta de orçamentos SÓ pelo e-mail (SEC-01B)
/**
 * Pedir código: só o e-mail. Resposta SEMPRE igual e dada antes de qualquer consulta (emissão em segundo plano, como no
 * SEC-01). Código e e-mail só saem se existir ao menos um orçamento com esse e-mail — nunca vira canal de spam.
 */
export type QuoteListRequestResult = { status: "sent" } | { status: "invalid" } | { status: "limited" } | { status: "closed" };
export async function requestQuoteListCode(raw: unknown, ctx: { ip: string | null }): Promise<QuoteListRequestResult> {
  const email = emailSchema.safeParse((raw as { email?: unknown } | null)?.email);
  if (!email.success) return { status: "invalid" };
  if (!quotePublicAccessOpen()) return { status: "closed" };
  if ((ctx.ip && !L.reqIp.hit(K.reqIp(ctx.ip)).allowed) || !L.reqEmail.hit(K.reqEmail(email.data)).allowed) return { status: "limited" };
  const job: Promise<void> = (async () => {
    if (await db.quote.findFirst({ where: { email: email.data }, select: { id: true } })) await issueCode(email.data, "quote_list");
  })()
    .catch((e) => { console.warn(`[orcamento] falha ao emitir código de consulta por e-mail: ${(e as Error)?.name ?? "erro"}`); })
    .finally(() => { pendingQuoteIssues.delete(job); });
  pendingQuoteIssues.add(job);
  return { status: "sent" };
}

const viewerTokenHash = (token: string) => createHash("sha256").update(`quote_viewer|${token}`).digest("hex");

/**
 * Validar: o MESMO desenho uniforme e durável do SEC-01 (`consumeQuoteCodeUniform`): todo caminho grava a marca
 * transitória (commit espera o flush do WAL), trava o escopo do e-mail informado, busca o código ativo e executa o mesmo
 * UPDATE de tentativa (0 linhas sem código). 5 tentativas; uso único. O acerto consome o código E cria a sessão de
 * consulta na MESMA transação — durável antes do cookie. Erro sempre "inválido".
 */
export async function verifyQuoteListCode(raw: unknown, ctx: { ip: string | null }): Promise<{ ok: true; token: string; expiresAt: Date } | { ok: false; reason: "invalid" | "limited" | "closed" | "locked" }> {
  const r = raw as { email?: unknown; code?: unknown } | null;
  if (!quotePublicAccessOpen()) return { ok: false, reason: "closed" };
  if (ctx.ip && !L.verIp.hit(K.verIp(ctx.ip)).allowed) return { ok: false, reason: "limited" };
  const email = emailSchema.safeParse(r?.email); const code = codeSchema.safeParse(r?.code);
  if (!email.success || !code.success) return { ok: false, reason: "invalid" };
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + C.quoteViewer.ttlHours * 3_600_000);
  const result = await db.$transaction(async (tx) => {
    const [mark] = await tx.$queryRaw<{ id: bigint }[]>`INSERT INTO access_code_verify_marks DEFAULT VALUES RETURNING id`;
    await tx.$executeRaw`DELETE FROM access_code_verify_marks WHERE id = ${mark!.id}`;
    await lockCodeScope(tx, email.data, "quote_list");
    const locked = await wrongCapReached(tx, email.data, "quote_list");   // R-88: em todo caminho
    const rows = await tx.$queryRaw<{ id: string; code_hash: string; attempts: number }[]>`
      SELECT id, code_hash, attempts FROM customer_access_codes
      WHERE email = ${email.data} AND purpose = 'quote_list' AND consumed_at IS NULL AND expires_at > now()
        AND quote_id IS NULL AND order_id IS NULL
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE`;
    const row = rows[0];
    const expected = codeHash("quote_list", email.data, code.data, null);
    if (locked) return "locked" as const;   // nem o código certo vale; nada é gravado
    if (sameHash(row?.code_hash ?? "0".repeat(64), expected) && !!row && row.attempts < C.code.maxAttempts) {
      await tx.$executeRaw`UPDATE customer_access_codes SET consumed_at = now() WHERE email = ${email.data} AND purpose = 'quote_list' AND consumed_at IS NULL`;
      await tx.quoteViewerSession.create({ data: { email: email.data, tokenHash: viewerTokenHash(token), expiresAt } });
      return "ok" as const;
    }
    await tx.$executeRaw`UPDATE customer_access_codes SET attempts = attempts + 1,
        consumed_at = CASE WHEN attempts + 1 >= ${C.code.maxAttempts} THEN now() ELSE consumed_at END
      WHERE id = ${row?.id ?? NIL_UUID}::uuid AND consumed_at IS NULL AND attempts < ${C.code.maxAttempts}`;
    await recordWrongAttempt(tx, email.data, "quote_list");
    return "invalid" as const;
  });
  if (result === "ok") return { ok: true, token, expiresAt };
  return { ok: false, reason: result === "locked" ? "locked" : "invalid" };
}

/** Token do cookie → e-mail da sessão de consulta (ou null): inválido, revogado, expirado ou consulta fechada → null. */
export async function resolveQuoteViewerSession(token: string | null | undefined): Promise<string | null> {
  if (!quotePublicAccessOpen() || !validToken(token)) return null;
  const s = await db.quoteViewerSession.findUnique({ where: { tokenHash: viewerTokenHash(token) }, select: { email: true, expiresAt: true, revokedAt: true } });
  return s && !s.revokedAt && s.expiresAt > new Date() ? s.email : null;
}
export async function revokeQuoteViewerSession(token: string | null | undefined) {
  if (!validToken(token)) return;
  await db.quoteViewerSession.updateMany({ where: { tokenHash: viewerTokenHash(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

// ---------------------------------------------------------------- sessão
/**
 * LGPD D-12 (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §5): IP + hora do login de cliente, 6 meses, sob sigilo (nenhuma tela mostra; a
 * limpeza do PR-L4 apaga), só com `CUSTOMER_LOGIN_IP_LOG=on` (`customerLoginIpLogOn`). O IP é só o da origem confiável (`ctx.ip` vem de
 * `resolveClientIp`); sem política de IP, nulo.
 */
export type LoginMethod = "password" | "email_code" | "google";

async function createSession(tx: Prisma.TransactionClient | typeof db, customerId: string, login: { ip: string | null; method: LoginMethod }): Promise<Session> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + C.session.ttlDays * 86_400_000);
  const write = async (c: Prisma.TransactionClient) => {
    await c.customerSession.create({ data: { customerId, tokenHash: sessionTokenHash(token), expiresAt } });
    // na MESMA transação da sessão: com a chave ligada, sessão sem registro não existe
    // B-1 da revisão do #102: só um IP de verdade — o balde `ip-indisponivel:<origem>` do limite (proxy sem o cabeçalho) e lixo viram NULO
    if (customerLoginIpLogOn()) await c.customerLoginEvent.create({ data: { id: randomUUID(), customerId, ip: (login.ip && normalizeIp(login.ip)) || null, method: login.method } });
  };
  if ("$transaction" in tx) await tx.$transaction(write); else await write(tx);
  return { token, expiresAt };
}

export type CustomerIdentity = { id: string; name: string; email: string; phone: string | null };

/** Token do cookie → cliente (ou null). Sessão revogada/expirada, cliente excluído ou e-mail não comprovado → null. */
export async function resolveCustomerSession(token: string | null | undefined): Promise<CustomerIdentity | null> {
  if (!validToken(token)) return null;
  const s = await db.customerSession.findUnique({ where: { tokenHash: sessionTokenHash(token) },
    select: { id: true, expiresAt: true, revokedAt: true, lastSeenAt: true, customer: { select: { id: true, name: true, email: true, phone: true, emailVerifiedAt: true, deletedAt: true } } } });
  if (!s || s.revokedAt || s.expiresAt <= new Date() || !s.customer.emailVerifiedAt || s.customer.deletedAt) return null;
  if (Date.now() - s.lastSeenAt.getTime() > C.session.touchEveryMinutes * 60_000) await db.customerSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
  const { id, name, email, phone } = s.customer;
  return { id, name, email, phone };
}

export async function revokeCustomerSession(token: string | null | undefined) {
  if (!token) return;
  await db.customerSession.updateMany({ where: { tokenHash: sessionTokenHash(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

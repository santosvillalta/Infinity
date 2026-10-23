/**
 * Usuários e acessos (Etapa 23B). Regras de segurança:
 *  - só quem tem `users.write` gerencia usuários;
 *  - ninguém atribui um papel com permissões que ELE MESMO não tem (sem escalada);
 *  - ninguém desativa a si mesmo nem remove o último administrador ativo;
 *  - senha provisória é gerada no servidor, mostrada UMA vez e nunca gravada em texto, log ou auditoria;
 *  - o hash nunca sai deste módulo; papéis são escolhidos pelo nome, nunca por id de permissão.
 * Efeito imediato: `currentUser()` relê situação e permissões do banco a cada requisição.
 */
import { randomInt } from "node:crypto";
import { z } from "zod";
import { hash } from "@node-rs/argon2";
import { db, type Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { verify } from "@node-rs/argon2";
import { passwordPolicyError } from "@/lib/runtime-guard";
import { revokeUserSessions } from "@/modules/auth/admin-sessions.service";
import { accountKey } from "@/modules/auth/auth.service";
import { notAnonymized } from "@/lib/anonymized-email";

export const ROLE_LABELS: Record<string, { label: string; description: string }> = {
  admin: { label: "Administrador", description: "Acesso total, inclusive usuários e configurações." },
  financeiro: { label: "Financeiro", description: "Relatórios, custos e pedidos (leitura)." },
  estoque: { label: "Estoque e catálogo", description: "Produtos, preços, fotos e movimentação de estoque." },
  atendimento: { label: "Atendimento", description: "Pedidos, envios, cancelamentos, estornos e orçamentos." },
};

/** Senha provisória legível e forte (16 caracteres, 4 classes). */
export function generateTemporaryPassword() {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%&*-_"];
  const all = sets.join("");
  const chars = sets.map((s) => s[randomInt(s.length)]);
  while (chars.length < 16) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join("");
}

async function rolePermissionMap() {
  const roles = await db.role.findMany({ include: { permissions: { include: { permission: true } } } });
  return new Map(roles.map((r) => [r.code, { id: r.id, perms: r.permissions.map((p) => p.permission.code) }]));
}

/** Só permite papéis cujas permissões o próprio operador já possui. */
async function assertCanGrant(actor: SessionUser, roleCodes: string[]) {
  const map = await rolePermissionMap();
  for (const code of roleCodes) {
    const r = map.get(code);
    if (!r) throw new ValidationError("Papel desconhecido.", "roles");
    const excedentes = r.perms.filter((p) => !actor.permissions.includes(p as SessionUser["permissions"][number]));
    if (excedentes.length) throw new ValidationError(`Você não pode conceder o papel "${ROLE_LABELS[code]?.label ?? code}", que tem permissões que você não tem.`, "roles");
  }
  return map;
}

async function activeAdminCount(excludeUserId?: string) {
  return db.user.count({ where: { isActive: true, roles: { some: { role: { code: "admin" } } }, ...(excludeUserId ? { id: { not: excludeUserId } } : {}) } });
}

export async function listUsers(actor: SessionUser) {
  requirePermission(actor, "users.write");
  const users = await db.user.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, name: true, email: true, isActive: true, mustChangePassword: true, lastLoginAt: true, createdAt: true, totpEnabledAt: true, roles: { select: { role: { select: { code: true } } } } } });
  return users.map((u) => ({ id: u.id, name: u.name, email: u.email, isActive: u.isActive, mustChangePassword: u.mustChangePassword, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
    roles: u.roles.map((r) => r.role.code), isSelf: u.id === actor.id, mfaEnabled: !!u.totpEnabledAt }));
}

/** Papéis exibidos na tela; a checagem de escalada acontece no servidor em `assertCanGrant`. */
export function assignableRoles(_actor: SessionUser) {
  void _actor;
  return Object.entries(ROLE_LABELS).map(([code, l]) => ({ code, ...l }));
}

const createSchema = z.object({
  name: z.string().trim().min(3, "Informe o nome completo.").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido.").refine(notAnonymized, "E-mail inválido."),
  roles: z.array(z.string()).min(1, "Escolha ao menos um papel."),
});

type Actor = Pick<SessionUser, "id"> & { sessionId?: string };
/**
 * 4ª revisão do PR #72 (M4-1): quem AGE é reconferido DENTRO da transação que grava. Trava a linha da pessoa (`FOR SHARE`; o
 * `restore-owner` e a desativação travam `FOR UPDATE`) e recusa conta desativada ou sessão encerrada. Assim uma requisição que já
 * passou da reautenticação não grava DEPOIS do commit do `restore-owner`: ou termina antes (e o restore grava por cima), ou espera
 * e é recusada. Conta inexistente (nenhuma sessão real chega aqui sem conta) também é recusada.
 */
export async function lockActorLive(tx: Prisma.TransactionClient, actor: Actor) {
  const row = (await tx.$queryRaw<{ is_active: boolean }[]>`SELECT is_active FROM users WHERE id = ${actor.id}::uuid FOR SHARE`)[0];
  if (!row?.is_active) throw new ConflictError("Sua conta foi desativada: nada foi alterado. Entre de novo ou fale com o dono.", "session");
  if (actor.sessionId) {
    const s = await tx.adminSession.findUnique({ where: { id: actor.sessionId }, select: { userId: true, revokedAt: true } });
    if (!s || s.userId !== actor.id || s.revokedAt) throw new ConflictError("Esta sessão do painel foi encerrada: nada foi alterado. Entre de novo.", "session");
  }
}

/** Cria o usuário com senha provisória (devolvida uma única vez para o operador repassar). */
export async function createUser(actor: SessionUser, raw: unknown) {
  requirePermission(actor, "users.write");
  const i = createSchema.parse(raw);
  const map = await assertCanGrant(actor, i.roles);
  if (await db.user.findUnique({ where: { email: i.email } })) throw new ConflictError("Já existe um usuário com este e-mail.", "email");
  const temporaryPassword = generateTemporaryPassword();
  const u = await db.$transaction(async (tx) => {
    await lockActorLive(tx, actor);
    const user = await tx.user.create({ data: { name: i.name, email: i.email, passwordHash: await hash(temporaryPassword), isActive: true, mustChangePassword: true } });
    for (const code of i.roles) await tx.userRole.create({ data: { userId: user.id, roleId: map.get(code)!.id } });
    await audit({ actorType: "user", actorId: actor.id, action: "user.created", entityType: "user", entityId: user.id, after: { name: i.name, email: i.email, roles: i.roles } }, tx);
    return user;
  });
  return { userId: u.id, temporaryPassword };
}

export async function setUserRoles(actor: SessionUser, userId: string, rawRoles: unknown) {
  requirePermission(actor, "users.write");
  const roles = z.array(z.string()).min(1, "O usuário precisa de ao menos um papel.").parse(rawRoles);
  const map = await assertCanGrant(actor, roles);
  const target = await db.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
  if (!target) throw new NotFoundError("Usuário");
  const before = target.roles.map((r) => r.role.code);
  if (before.includes("admin") && !roles.includes("admin") && (await activeAdminCount(userId)) === 0) throw new ConflictError("Este é o último administrador ativo: dê o papel de administrador a outra pessoa antes.", "roles");
  if (userId === actor.id && before.includes("admin") && !roles.includes("admin")) throw new ConflictError("Você não pode remover seu próprio papel de administrador.", "roles");
  await db.$transaction(async (tx) => {
    await lockActorLive(tx, actor);
    await tx.userRole.deleteMany({ where: { userId } });
    for (const code of roles) await tx.userRole.create({ data: { userId, roleId: map.get(code)!.id } });
    await audit({ actorType: "user", actorId: actor.id, action: "user.roles.changed", entityType: "user", entityId: userId, before: { roles: before }, after: { roles } }, tx);
  });
}

/**
 * 4ª revisão do PR #72 (M4-3): conta desativada PELO SERVIDOR (`restore-owner` ou `ops:admin-deactivate` — incidente) só volta pela
 * tela com uma senha provisória gerada DEPOIS da desativação e o 2FA redefinido (o invasor pode ter trocado os dela). Desativação
 * feita pela tela (férias, desligamento) volta como sempre. A linha da conta fica travada até a reativação gravar.
 */
async function assertReactivationAllowed(tx: Prisma.TransactionClient, userId: string, via: "tela" | "servidor" = "tela") {
  const u = (await tx.$queryRaw<{ password_changed_at: Date | null; must_change_password: boolean; totp_enabled_at: Date | null }[]>`
    SELECT password_changed_at, must_change_password, totp_enabled_at FROM users WHERE id = ${userId}::uuid FOR UPDATE`)[0];
  if (!u) throw new NotFoundError("Usuário");
  const last = await tx.auditLog.findFirst({ where: { action: "user.deactivated", entityType: "user", entityId: userId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, after: true } });
  // 6ª conferência do #72 (N-1, "conta adormecida"): o MARCO é o mais recente entre a desativação pelo servidor e o último restore em
  // que a conta JÁ estava inativa (desativada antes dele, por qualquer via, ou sem desativação registrada) — o invasor que gerou a
  // senha de alguém e o desativou pela tela antes do restore não ganha uma conta que volta sem a guarda. Conta desativada pela tela
  // DEPOIS do último restore (férias, desligamento) volta como antes (plano §14)
  const restore = await tx.auditLog.findFirst({ where: { action: "auth.owner_restored" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const marks: number[] = [];
  if ((last?.after as { via?: string } | null)?.via === "servidor") marks.push(last!.createdAt.getTime());
  if (restore && (!last || last.createdAt.getTime() <= restore.createdAt.getTime())) marks.push(restore.createdAt.getTime());
  if (!marks.length) return;
  const mark = Math.max(...marks);
  const falta: string[] = [];
  if (!u.must_change_password || !u.password_changed_at || u.password_changed_at.getTime() <= mark) falta.push("gere uma senha provisória nova");
  if (u.totp_enabled_at) falta.push("redefina as 2 etapas");
  if (!falta.length) return;
  if (via === "servidor") throw new ConflictError("Esta conta foi desativada no incidente (ou já estava inativa no restore). Antes de reativar pelo servidor, rode `pnpm ops:admin-reset-2fa <e-mail> \"Nome — motivo\"` (senha provisória nova e 2 etapas zeradas): o invasor pode ter trocado a senha ou o celular.", "isActive");
  throw new ConflictError(`Esta conta foi desativada pelo servidor no incidente (ou já estava inativa quando a loja foi devolvida ao dono). Antes de reativar, ${falta.join(" e ")} dela — o invasor pode ter trocado a senha ou o celular.`, "isActive");
}

export async function setUserActive(actor: SessionUser, userId: string, active: boolean) {
  requirePermission(actor, "users.write");
  if (userId === actor.id && !active) throw new ConflictError("Você não pode desativar a si mesmo.", "isActive");
  const target = await db.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
  if (!target) throw new NotFoundError("Usuário");
  if (!active && target.roles.some((r) => r.role.code === "admin") && (await activeAdminCount(userId)) === 0) throw new ConflictError("Este é o último administrador ativo e não pode ser desativado.", "isActive");
  // quem desativa um usuário não pode ter menos poder que ele (evita derrubar acessos maiores que o seu)
  await assertCanGrant(actor, target.roles.map((r) => r.role.code));
  await db.$transaction(async (tx) => {
    await lockActorLive(tx, actor);
    // 5ª revisão do #72 (B5-1): sem efeito → recusado e SEM auditoria nova (desativar de novo uma conta desativada pelo servidor
    // gravaria uma desativação "da tela" por cima da marca que a guarda do M4-3 lê)
    const now = (await tx.$queryRaw<{ is_active: boolean }[]>`SELECT is_active FROM users WHERE id = ${userId}::uuid FOR UPDATE`)[0];
    if (!now) throw new NotFoundError("Usuário");
    if (now.is_active === active) throw new ConflictError(active ? "A conta já está ativa: nada a mudar." : "A conta já está desativada: nada a mudar.", "isActive");
    if (active) await assertReactivationAllowed(tx, userId);
    await tx.user.update({ where: { id: userId }, data: { isActive: active } });
    // B1 (R-125): desativar encerra as sessões NO SERVIDOR — reativar depois não ressuscita nenhuma
    if (!active) await revokeUserSessions(userId, "deactivated", { tx });
    await audit({ actorType: "user", actorId: actor.id, action: active ? "user.activated" : "user.deactivated", entityType: "user", entityId: userId, before: { isActive: target.isActive }, after: { isActive: active } }, tx);
  });
}

/**
 * B3 — 2ª revisão do PR #72 (N-1): desativar ou reativar uma conta do painel PELO SERVIDOR (`pnpm ops:admin-deactivate` /
 * `ops:admin-reactivate`), quando o invasor criou um administrador ou desativou o dono. Auditado como sistema, com quem fez.
 * Desativar encerra as sessões e os logins no meio da pessoa. 3ª revisão (A-1): no SERVIDOR, desativa também o último
 * administrador ativo — é a saída de recuperação (a conta do invasor não se protege atrás da trava); `activeAdminsLeft` = 0 → o
 * comando manda rodar `ops:admin-restore-owner`. Na TELA a trava continua (ninguém se tranca fora pelo painel).
 */
export async function serverSetUserActive(email: string, active: boolean, by: string, now = new Date()) {
  const who = (by ?? "").trim();
  if (who.length < 3) throw new ValidationError("Informe quem está fazendo e por quê (ex.: \"Eduardo — conta desconhecida\").", "by");
  const target = await db.user.findUnique({ where: { email: accountKey(String(email ?? "")) }, select: { id: true, email: true, isActive: true } });
  if (!target) throw new NotFoundError("Usuário");
  const activeAdminsLeft = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${target.id}::uuid FOR UPDATE`;
    // §12 do plano (coordenação, 17/10): pelo servidor vale a mesma regra da tela (M4-3) — conta desativada no incidente só volta
    // depois do `ops:admin-reset-2fa` (senha provisória nova e 2FA zerado)
    if (active) await assertReactivationAllowed(tx, target.id, "servidor");
    await tx.user.update({ where: { id: target.id }, data: { isActive: active } });
    if (!active) await revokeUserSessions(target.id, "deactivated", { tx, now });
    await audit({ actorType: "system", action: active ? "user.activated" : "user.deactivated", entityType: "user", entityId: target.id,
      before: { isActive: target.isActive }, after: { isActive: active, by: who.slice(0, 120), via: "servidor" } }, tx);
    return tx.user.count({ where: { isActive: true, roles: { some: { role: { code: "admin" } } } } });
  });
  return { email: target.email, active, activeAdminsLeft };
}

/**
 * 3ª revisão do PR #72 (M-1): a lista de contas do painel PELO SERVIDOR (`pnpm ops:admin-list-users`), para achar a conta que o
 * invasor criou, promoveu ou desativou. Só LEITURA: e-mail, nome, papéis, ativo, 2FA, criado em, último acesso e quem criou (da
 * auditoria `user.created`). Nunca hash, segredo ou código.
 */
export async function serverListUsers(now = new Date()) {
  const users = await db.user.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    select: { id: true, name: true, email: true, isActive: true, createdAt: true, lastLoginAt: true, totpEnabledAt: true, mustChangePassword: true, passwordChangedAt: true,
      roles: { select: { role: { select: { code: true } } } } } });
  const created = await db.auditLog.findMany({ where: { action: "user.created", entityType: "user", entityId: { in: users.map((u) => u.id) } }, select: { entityId: true, actorId: true } });
  const actorIds = [...new Set(created.map((c) => c.actorId).filter((x): x is string => !!x))];
  const actors = new Map((await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true } })).map((a) => [a.id, a.email]));
  const creator = new Map(created.map((c) => [c.entityId, c.actorId ? actors.get(c.actorId) ?? null : null]));
  // 4ª revisão (B4-4): sessões abertas por pessoa (não encerradas e dentro do prazo)
  const open = await db.adminSession.groupBy({ by: ["userId"], where: { userId: { in: users.map((u) => u.id) }, revokedAt: null, expiresAt: { gt: now } }, _count: { _all: true } });
  const sessions = new Map(open.map((o) => [o.userId, o._count._all]));
  return users.map((u) => ({ email: u.email, name: u.name, roles: u.roles.map((r) => r.role.code).sort(), isActive: u.isActive, mfaEnabled: !!u.totpEnabledAt,
    createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, createdBy: creator.get(u.id) ?? null, createdInPanel: creator.has(u.id),
    mustChangePassword: u.mustChangePassword, passwordChangedAt: u.passwordChangedAt, openSessions: sessions.get(u.id) ?? 0 }));
}

/**
 * 4ª revisão do PR #72 (B4-9): a conta-ALVO do `restore-owner`, mostrada ANTES de rodar, para o operador conferir que é mesmo a do
 * dono — e não um e-mail digitado errado nem um sósia criado pelo invasor (`l`/`1`, `rn`/`m`). Só leitura.
 */
export async function serverAccountPreview(email: string, now = new Date()) {
  const key = accountKey(String(email ?? ""));
  const row = (await serverListUsers(now)).find((u) => u.email === key);
  if (!row) throw new NotFoundError("Usuário");
  const warnings: string[] = [];
  if (row.createdBy) warnings.push(`criada por outra conta (${row.createdBy})`);
  if (now.getTime() - row.createdAt.getTime() < 30 * 86_400_000) warnings.push("criada há menos de 30 dias");
  if (!row.lastLoginAt) warnings.push("nunca entrou no painel");
  return { ...row, warnings };
}

/** Gera nova senha provisória. Mostrada uma vez; a anterior deixa de funcionar imediatamente. */
export async function resetUserPassword(actor: SessionUser, userId: string) {
  requirePermission(actor, "users.write");
  const target = await db.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
  if (!target) throw new NotFoundError("Usuário");
  await assertCanGrant(actor, target.roles.map((r) => r.role.code));
  const temporaryPassword = generateTemporaryPassword();
  await db.$transaction(async (tx) => {
    await lockActorLive(tx, actor);
    // provisória + sessões anteriores encerradas: quem estava logado precisa entrar de novo e trocar
    // revisão do #69 (P-5): a senha nova zera também o bloqueio do 2º fator (quem errou códigos com a senha antiga não tranca a pessoa)
    await tx.user.update({ where: { id: userId }, data: { passwordHash: await hash(temporaryPassword), mustChangePassword: true, passwordChangedAt: new Date(), mfaFailedCount: 0, mfaLockedUntil: null } });
    await revokeUserSessions(userId, "password_reset", { tx });   // B1 (R-125): revogação no servidor, não pelo `iat` do JWT
    await audit({ actorType: "user", actorId: actor.id, action: "user.password.reset", entityType: "user", entityId: userId, after: { by: actor.id } }, tx);
  });
  return { temporaryPassword };
}

/**
 * Troca da PRÓPRIA senha (obrigatória no primeiro acesso com senha provisória).
 * Não depende de permissão — só da identidade da sessão —, mas:
 *  - só aceita senha atual, nova e confirmação (qualquer outro campo é descartado);
 *  - exige a senha atual correta, política forte e nova ≠ atual;
 *  - encerra TODAS as sessões da pessoa no servidor (inclusive a atual): é preciso entrar de novo (B1 — R-125);
 *  - audita a conclusão sem registrar senha nem hash.
 */
const changeSchema = z.object({
  currentPassword: z.string().min(1, "Informe a senha atual."),
  newPassword: z.string(),
  confirmPassword: z.string(),
});
export async function changeOwnPassword(identity: Actor, raw: unknown) {
  const i = changeSchema.parse(raw);
  const u = await db.user.findUnique({ where: { id: identity.id }, select: { id: true, isActive: true, passwordHash: true, mustChangePassword: true, passwordChangedAt: true } });
  if (!u || !u.isActive) throw new NotFoundError("Usuário");
  if (!(await verify(u.passwordHash, i.currentPassword).catch(() => false))) throw new ValidationError("A senha atual não confere.", "currentPassword");
  const politica = passwordPolicyError(i.newPassword);
  if (politica) throw new ValidationError(politica, "newPassword");
  if (i.newPassword !== i.confirmPassword) throw new ValidationError("A confirmação não é igual à nova senha.", "confirmPassword");
  if (await verify(u.passwordHash, i.newPassword).catch(() => false)) throw new ValidationError("A nova senha precisa ser diferente da atual.", "newPassword");
  await db.$transaction(async (tx) => {
    // 4ª revisão do #72 (M4-1): grava só se a senha ainda é a que foi conferida acima (compara a hora da última troca, com a linha
    // travada) e a sessão segue viva — uma troca em voo não passa por cima do `restore-owner` nem de outra troca
    const now = (await tx.$queryRaw<{ is_active: boolean; password_changed_at: Date | null }[]>`
      SELECT is_active, password_changed_at FROM users WHERE id = ${u.id}::uuid FOR UPDATE`)[0];
    if (!now?.is_active || (now.password_changed_at?.getTime() ?? null) !== (u.passwordChangedAt?.getTime() ?? null))
      throw new ConflictError("Sua senha ou sua conta mudaram enquanto você trocava a senha: nada foi alterado. Entre de novo.", "currentPassword");
    await lockActorLive(tx, identity);
    // 2ª revisão do #69 (N-2): a senha nova zera também o bloqueio do código (quem errou códigos com a senha antiga não tranca a pessoa)
    await tx.user.update({ where: { id: u.id }, data: { passwordHash: await hash(i.newPassword), mustChangePassword: false, passwordChangedAt: new Date(), mfaFailedCount: 0, mfaLockedUntil: null } });
    await revokeUserSessions(u.id, "password_changed", { tx });
    await audit({ actorType: "user", actorId: u.id, action: "user.password.changed", entityType: "user", entityId: u.id, after: { wasTemporary: u.mustChangePassword } }, tx);
  });
}

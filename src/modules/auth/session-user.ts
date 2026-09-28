/**
 * Usuário da sessão lido do BANCO (Etapa 23B). O JWT só identifica quem é; situação e permissões
 * vêm daqui a cada requisição — desativar ou trocar papel vale imediatamente.
 * Separado de `lib/auth.ts` para não depender do Auth.js (testável e reutilizável).
 */
import { db } from "@/lib/db";
import type { SessionUser } from "./rbac";

/**
 * `issuedAtSec` = instante de emissão do JWT. Sessão emitida antes da última troca/redefinição de senha é recusada.
 * Usuário com senha provisória recebe `mustChangePassword` e **nenhuma permissão**: todo service barra no servidor,
 * qualquer que seja a rota, formulário ou requisição manual usada.
 */
export async function loadSessionUser(id: string, issuedAtSec?: number | null): Promise<SessionUser | null> {
  const u = await db.user.findUnique({ where: { id },
    select: { id: true, email: true, name: true, isActive: true, mustChangePassword: true, passwordChangedAt: true, roles: { select: { role: { select: { code: true, permissions: { select: { permission: { select: { code: true } } } } } } } } } });
  if (!u || !u.isActive) return null;
  if (issuedAtSec != null && u.passwordChangedAt && Math.floor(u.passwordChangedAt.getTime() / 1000) > issuedAtSec) return null;
  const roleCodes = u.roles.map((r) => r.role.code);
  const perms = [...new Set(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code)))] as SessionUser["permissions"];
  if (u.mustChangePassword) return { id: u.id, email: u.email, name: u.name, roles: roleCodes, permissions: [], mustChangePassword: true };
  return { id: u.id, email: u.email, name: u.name, roles: roleCodes, permissions: perms };
}

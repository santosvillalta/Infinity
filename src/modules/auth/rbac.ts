import type { Permission } from "@config/roles";

export type SessionUser = { id: string; email: string; name: string; roles: string[]; permissions: Permission[];
  /** senha provisória pendente de troca: permissões vêm vazias até a troca (correção final da 23B) */
  mustChangePassword?: boolean };

export function hasPermission(user: Pick<SessionUser, "permissions"> | null | undefined, perm: Permission): boolean {
  return !!user && user.permissions.includes(perm);
}

export class ForbiddenError extends Error {
  constructor(perm: Permission) { super(`Permissão necessária: ${perm}`); this.name = "ForbiddenError"; }
}

/** Use no início de cada serviço administrativo — a verificação é no servidor, nunca só na UI (regra 2/29). */
export function requirePermission(user: SessionUser | null | undefined, perm: Permission): asserts user is SessionUser {
  if (!hasPermission(user, perm)) throw new ForbiddenError(perm);
}

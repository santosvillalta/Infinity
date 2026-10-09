import { createHash } from "node:crypto";
import type { SessionUser } from "@/modules/auth/rbac";

/** Impressão das permissões do usuário: mudou (papel, permissão revogada) ⇒ o que foi guardado antes não é exibido. */
export const permsFingerprint = (u: Pick<SessionUser, "permissions">) => createHash("sha256").update([...u.permissions].sort().join("|")).digest("hex").slice(0, 32);

import { db, type Db } from "@/lib/db";
import type { ActorType } from "@/generated/prisma/enums";

export type AuditInput = {
  actorType: ActorType; actorId?: string | null; action: string; entityType: string; entityId?: string | null;
  before?: unknown; after?: unknown; ip?: string | null; userAgent?: string | null;
};

/** Grava um registro de auditoria. Passe `tx` para gravar na MESMA transação da mutação (regra 14). */
export async function audit(input: AuditInput, tx: Db | Parameters<Parameters<Db["$transaction"]>[0]>[0] = db) {
  await tx.auditLog.create({
    data: {
      actorType: input.actorType, actorId: input.actorId ?? null, action: input.action, entityType: input.entityType,
      entityId: input.entityId ?? null, before: input.before as never, after: input.after as never, ip: input.ip ?? null, userAgent: input.userAgent ?? null,
    },
  });
}

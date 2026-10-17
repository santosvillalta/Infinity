/**
 * PROVA da restauração (R-04, revisão M-2 e M-5). A restauração roda no computador do dono e termina num RECIBO sem segredo; no
 * servidor, `pnpm ops:backup-proof <recibo>` grava `backup.restore.verified` SÓ se o recibo bater com um backup que a própria loja
 * registrou (mesmo SHA-256 do `.ibk` e mesma impressão de chave), com banco restaurado não vazio e recibo recente. Assim a chave
 * privada nunca vai ao servidor, a credencial da produção nunca vai ao PC, e um backup forjado (que abre, porque a chave pública não
 * é segredo) não vira prova.
 */
import { db } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { RestoreRefusedError, type RestoreReceipt } from "./restore.service";

const RECEIPT_MAX_AGE_DAYS = 7;

export function encodeReceipt(r: RestoreReceipt) { return Buffer.from(JSON.stringify(r)).toString("base64url"); }

export function decodeReceipt(s: string): RestoreReceipt {
  try { return JSON.parse(Buffer.from(s.trim(), "base64url").toString("utf8")) as RestoreReceipt; }
  catch { throw new RestoreRefusedError("Recibo ilegível: copie a linha RECIBO=… inteira, como a restauração mostrou."); }
}

export async function recordRestoreProof(r: RestoreReceipt, now = new Date()) {
  if (!/^[0-9a-f]{64}$/.test(String(r?.ibkSha256 ?? "")) || !/^[0-9a-f]{16}$/.test(String(r?.keyId ?? "")))
    throw new RestoreRefusedError("Recibo inválido (SHA-256 ou impressão da chave fora do formato).");
  if (!(Number.isInteger(r.rows) && r.rows > 0 && Number.isInteger(r.tables) && r.tables > 0))
    throw new RestoreRefusedError("Recusado: o recibo é de um banco restaurado vazio (0 linhas) — não vale como prova.");
  const at = Date.parse(r.verifiedAt);
  if (Number.isNaN(at) || at > now.getTime() + 5 * 60_000 || now.getTime() - at > RECEIPT_MAX_AGE_DAYS * 86_400_000)
    throw new RestoreRefusedError(`Recusado: recibo antigo ou com data inválida — grave a prova até ${RECEIPT_MAX_AGE_DAYS} dias depois da restauração.`);
  const ok = await db.auditLog.findFirst({ where: { action: "backup.offsite.succeeded", after: { path: ["sha256"], equals: r.ibkSha256 } }, orderBy: { createdAt: "desc" } });
  const after = (ok?.after ?? {}) as { keyId?: string; objectKey?: string };
  if (!ok) throw new RestoreRefusedError("Recusado: este recibo não corresponde a nenhum backup gravado por esta loja (SHA-256 desconhecido) — um backup que abre não prova que veio da loja.");
  if (after.keyId !== r.keyId) throw new RestoreRefusedError("Recusado: este recibo não corresponde ao backup da loja — a chave usada na restauração não é a do backup.");
  await audit({ actorType: "system", action: "backup.restore.verified", entityType: "backup", entityId: r.backupId,
    after: { backupId: r.backupId, objectKey: after.objectKey ?? null, ibkSha256: r.ibkSha256, keyId: r.keyId, backupCreatedAt: r.backupCreatedAt,
      lastMigration: r.lastMigration, tables: r.tables, rows: r.rows, files: r.files, verifiedAt: r.verifiedAt } });
  return { objectKey: after.objectKey ?? null };
}

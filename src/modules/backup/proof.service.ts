/**
 * PROVA da restauração (R-04, revisão M-2 e M-5; 2ª conferência N-2). A restauração roda no computador do dono e termina num RECIBO
 * (que não abre nenhum backup); no servidor, `pnpm ops:backup-proof <recibo>` grava `backup.restore.verified` SÓ se o recibo bater
 * com um backup que a própria loja registrou: mesmo SHA-256 do `.ibk`, mesma impressão de chave, mesmas tabelas e linhas, recibo
 * recente e — o que só quem abriu o backup com a chave conhece — a MARCA aleatória de dentro do manifesto cifrado (a auditoria guarda
 * só o hash dela). Data, tabelas e linhas gravadas na prova vêm da AUDITORIA, nunca do recibo. Assim a chave privada nunca vai ao
 * servidor, a credencial da produção nunca vai ao PC, e nem um backup forjado (que abre, porque a chave pública não é segredo) nem um
 * recibo montado com o que está na auditoria viram prova.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { RestoreRefusedError, type RestoreReceipt } from "./restore.service";

const RECEIPT_MAX_AGE_DAYS = 7;
const HEX64 = /^[0-9a-f]{64}$/;

export function encodeReceipt(r: RestoreReceipt) { return Buffer.from(JSON.stringify(r)).toString("base64url"); }

export function decodeReceipt(s: string): RestoreReceipt {
  try { return JSON.parse(Buffer.from(s.trim(), "base64url").toString("utf8")) as RestoreReceipt; }
  catch { throw new RestoreRefusedError("Recibo ilegível: copie a linha RECIBO=… inteira, como a restauração mostrou."); }
}

type SuccessAfter = { keyId?: string; objectKey?: string; tables?: number; rows?: number; files?: number; lastMigration?: string | null; proofHash?: string };

export async function recordRestoreProof(r: RestoreReceipt, now = new Date()) {
  if (!HEX64.test(String(r?.ibkSha256 ?? "")) || !/^[0-9a-f]{16}$/.test(String(r?.keyId ?? "")))
    throw new RestoreRefusedError("Recibo inválido (SHA-256 ou impressão da chave fora do formato).");
  if (!(Number.isInteger(r.rows) && r.rows > 0 && Number.isInteger(r.tables) && r.tables > 0))
    throw new RestoreRefusedError("Recusado: o recibo é de um banco restaurado vazio (0 linhas) — não vale como prova.");
  const at = Date.parse(r.verifiedAt);
  if (Number.isNaN(at) || at > now.getTime() + 5 * 60_000 || now.getTime() - at > RECEIPT_MAX_AGE_DAYS * 86_400_000)
    throw new RestoreRefusedError(`Recusado: recibo antigo ou com data inválida — grave a prova até ${RECEIPT_MAX_AGE_DAYS} dias depois da restauração.`);
  const ok = await db.auditLog.findFirst({ where: { action: "backup.offsite.succeeded", after: { path: ["sha256"], equals: r.ibkSha256 } }, orderBy: { createdAt: "desc" } });
  const after = (ok?.after ?? {}) as SuccessAfter;
  if (!ok) throw new RestoreRefusedError("Recusado: este recibo não corresponde a nenhum backup gravado por esta loja (SHA-256 desconhecido) — um backup que abre não prova que veio da loja.");
  if (after.keyId !== r.keyId) throw new RestoreRefusedError("Recusado: este recibo não corresponde ao backup da loja — a chave usada na restauração não é a do backup.");
  // N-2 (forte): a marca de dentro do manifesto cifrado — o recibo montado com o que está na auditoria não a tem
  if (!HEX64.test(String(after.proofHash ?? "")))
    throw new RestoreRefusedError("Recusado: este backup é de antes da marca de prova (versão anterior do sistema) — rode um backup novo e refaça o teste de restauração com ele.");
  const proof = typeof r.proof === "string" && HEX64.test(r.proof) ? Buffer.from(r.proof, "hex") : null;
  if (!proof || !timingSafeEqual(createHash("sha256").update(proof).digest(), Buffer.from(String(after.proofHash), "hex")))
    throw new RestoreRefusedError("Recusado: o recibo não traz a marca de dentro do backup — só uma restauração de verdade, com a chave, a obtém. Refaça o teste de restauração e use o recibo que ela mostrar.");
  // N-2 (barata): as contagens são as da auditoria; recibo diferente = não é deste backup
  if (after.tables !== r.tables || after.rows !== r.rows)
    throw new RestoreRefusedError("Recusado: as contagens do recibo (tabelas/linhas) não conferem com as do backup registrado pela loja.");
  await audit({ actorType: "system", action: "backup.restore.verified", entityType: "backup", entityId: r.backupId,
    after: { backupId: r.backupId, objectKey: after.objectKey ?? null, ibkSha256: r.ibkSha256, keyId: r.keyId, backupCreatedAt: ok.createdAt.toISOString(),
      lastMigration: after.lastMigration ?? null, tables: after.tables, rows: after.rows, files: after.files ?? r.files, verifiedAt: r.verifiedAt } });
  return { objectKey: after.objectKey ?? null };
}

/**
 * Declaração da nota fiscal EMITIDA À MÃO (R-39; decisão do dono de 15/10/2026 — docs/07-lancamento/NF_EMITIDA_A_MAO.md §7).
 * Revisão do #67 (ideia de processo nº 1): uma variável de ambiente sozinha liberava o portão sem prova e sem rastro, inclusive por
 * um agente. Agora a declaração é REGISTRADA na auditoria pelo comando `pnpm ops:fiscal-declare` (no terminal do servidor, com
 * "SIM") e a prontidão só aceita a variável que bate com o ÚLTIMO registro; revogar (`--revogar`) volta a travar na hora.
 */
import { db } from "@/lib/db";
import { toCivilDate } from "@/lib/dates";
import { declarerProblem } from "@/lib/declarations";
import { ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";

/** A declaração fiscal não pode ser anterior à decisão do dono. */
export const FISCAL_DECISION_DATE = "2026-10-15";
export const FISCAL_DECLARED = "fiscal.manual_invoice.declared";
export const FISCAL_REVOKED = "fiscal.manual_invoice.revoked";
export const FISCAL_DECLARE_HOW = 'rode pnpm ops:fiscal-declare --por "<nome>" no terminal do servidor';

function cleanBy(by: string) {
  const s = String(by ?? "").trim();
  const p = declarerProblem(s);
  if (p) throw new ValidationError(`Responsável ${p}: informe o nome de quem responde pela emissão à mão.`, "by");
  return s;
}

/** Registra a declaração (data de hoje em Brasília + responsável). Devolve o que vai para o `.env.production`. */
export async function declareManualInvoice(i: { by: string; now?: Date }): Promise<{ declaredAt: string; by: string }> {
  const by = cleanBy(i.by);
  const declaredAt = toCivilDate(i.now ?? new Date());
  await audit({ actorType: "system", action: FISCAL_DECLARED, entityType: "fiscal", entityId: "manual_invoice",
    after: { declaredAt, by, decision: "docs/07-lancamento/NF_EMITIDA_A_MAO.md" } });
  return { declaredAt, by };
}

/** Revoga (gatilho de reabertura do §4): a prontidão volta a BLOQUEADO até uma declaração nova. */
export async function revokeManualInvoice(i: { by: string; reason?: string; now?: Date }) {
  const by = cleanBy(i.by);
  const reason = String(i.reason ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").trim().slice(0, 200);
  await audit({ actorType: "system", action: FISCAL_REVOKED, entityType: "fiscal", entityId: "manual_invoice",
    after: { revokedAt: toCivilDate(i.now ?? new Date()), by, reason: reason || null } });
}

/** Problema da declaração do ambiente contra o último registro, ou null (bate e não foi revogada). */
export async function fiscalRecordProblem(env: { FISCAL_MANUAL_INVOICE_DECLARED_AT?: string; FISCAL_MANUAL_INVOICE_DECLARED_BY?: string }): Promise<string | null> {
  const last = await db.auditLog.findFirst({ where: { action: { in: [FISCAL_DECLARED, FISCAL_REVOKED] } }, orderBy: { createdAt: "desc" },
    select: { action: true, after: true } });
  if (!last) return `sem registro da declaração — a variável sozinha não vale: ${FISCAL_DECLARE_HOW}`;
  const a = (last.after ?? {}) as { declaredAt?: string; revokedAt?: string; by?: string };
  if (last.action === FISCAL_REVOKED) return `declaração revogada em ${a.revokedAt ?? "?"} por ${a.by ?? "?"} — só volta a valer com uma declaração nova: ${FISCAL_DECLARE_HOW}`;
  const at = String(env.FISCAL_MANUAL_INVOICE_DECLARED_AT ?? "").trim(), by = String(env.FISCAL_MANUAL_INVOICE_DECLARED_BY ?? "").trim();
  if (a.declaredAt !== at || a.by !== by)
    return `a declaração do ambiente não bate com o registro (registrada em ${a.declaredAt ?? "?"} por ${a.by ?? "?"}) — use as linhas que o comando mostrou`;
  return null;
}

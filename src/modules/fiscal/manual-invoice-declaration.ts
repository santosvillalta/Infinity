/**
 * Declaração da nota fiscal EMITIDA À MÃO (R-39; decisão do dono de 15/10/2026 — docs/07-lancamento/NF_EMITIDA_A_MAO.md §7 e §8).
 * Revisão do #67 (ideia de processo nº 1): uma variável de ambiente sozinha liberava o portão sem prova e sem rastro, inclusive por
 * um agente. A declaração é REGISTRADA na auditoria pelo comando `pnpm ops:fiscal-declare` e a prontidão só aceita a variável que
 * bate com o ÚLTIMO registro; revogar (`--revogar`) volta a travar na hora.
 * Revisão do #88 (S-1): o registro diz COMO foi confirmado (`via`) e só vale o digitado num terminal; o ensaio sem terminal (só
 * num banco `_test`) fica registrado como "ensaio" e não libera nada. Quem tem o servidor ainda consegue simular um terminal ou
 * escrever no banco: por isso a procedência (`origem`) vai no registro e aparece no `pnpm ops:security-audit` (S-3).
 */
import { hostname, userInfo } from "node:os";
import { db } from "@/lib/db";
import { toCivilDate } from "@/lib/dates";
import { declarerProblem } from "@/lib/declarations";
import { ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { termSafe } from "@/modules/ops/security-audit";

/** A declaração fiscal não pode ser anterior à decisão do dono. */
export const FISCAL_DECISION_DATE = "2026-10-15";
export const FISCAL_DECLARED = "fiscal.manual_invoice.declared";
export const FISCAL_REVOKED = "fiscal.manual_invoice.revoked";
/** Diferença de relógio aceita entre quem grava o registro e quem o lê. */
export const FISCAL_FUTURE_TOLERANCE_MS = 5 * 60_000;
export const FISCAL_DECLARE_HOW = 'rode pnpm ops:fiscal-declare --por "<nome>" no terminal do servidor';

/** Como a declaração foi confirmada: digitada num terminal, ou ensaio sem terminal (só em banco `_test`; nunca vale). */
export type FiscalVia = "terminal" | "ensaio";
/** De onde veio (S-3): ajuda a enxergar uma declaração indevida no relatório de segurança. Nada aqui é segredo. */
export type FiscalOrigin = { terminal: boolean; maquina: string; usuarioSistema: string; nodeEnv: string; appEnv: string };

export function fiscalProvenance(terminal: boolean): FiscalOrigin {
  let user = "?";
  try { user = userInfo().username || "?"; } catch { /* sem conta de sistema */ }
  return { terminal, maquina: termSafe(hostname(), 80) || "?", usuarioSistema: termSafe(user, 60), nodeEnv: termSafe(process.env.NODE_ENV ?? "", 20),
    appEnv: termSafe(process.env.APP_ENV ?? "", 20) };
}

function cleanBy(by: string) {
  const s = String(by ?? "").trim();
  const p = declarerProblem(s);
  if (p) throw new ValidationError(`Responsável ${p}: informe o nome de quem responde pela emissão à mão.`, "by");
  return s;
}
function cleanVia(via: unknown): FiscalVia {
  if (via !== "terminal" && via !== "ensaio") throw new ValidationError("Forma de confirmação desconhecida.", "via");
  return via;
}

/** Registra a declaração (data de hoje em Brasília + responsável + como foi confirmada). Devolve o que vai para o `.env.production`. */
export async function declareManualInvoice(i: { by: string; via: FiscalVia; origem?: FiscalOrigin; now?: Date }): Promise<{ declaredAt: string; by: string; registro: string | null }> {
  const by = cleanBy(i.by); const via = cleanVia(i.via);
  const declaredAt = toCivilDate(i.now ?? new Date());
  const registro = await audit({ actorType: "system", action: FISCAL_DECLARED, entityType: "fiscal", entityId: "manual_invoice",
    after: { declaredAt, by, via, origem: i.origem ?? fiscalProvenance(via === "terminal"), decision: "docs/07-lancamento/NF_EMITIDA_A_MAO.md" } });
  return { declaredAt, by, registro };   // o id gravado: o aviso ao dono aponta para ELE (nunca para "o mais recente")
}

/** Revoga (gatilho de reabertura do §4): a prontidão volta a BLOQUEADO até uma declaração nova. */
export async function revokeManualInvoice(i: { by: string; reason?: string; via: FiscalVia; origem?: FiscalOrigin; now?: Date }): Promise<{ registro: string | null }> {
  const by = cleanBy(i.by); const via = cleanVia(i.via);
  const reason = termSafe(String(i.reason ?? ""), 200);
  const registro = await audit({ actorType: "system", action: FISCAL_REVOKED, entityType: "fiscal", entityId: "manual_invoice",
    after: { revokedAt: toCivilDate(i.now ?? new Date()), by, reason: reason || null, via, origem: i.origem ?? fiscalProvenance(via === "terminal") } });
  return { registro };
}

/** Mesmo nome escrito de formas diferentes (NFC, espaço especial) conta como igual (S-6). */
const sameText = (a: unknown, b: unknown) => {
  const n = (v: unknown) => String(v ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();
  return n(a) === n(b);
};
/** O que vem do registro vai para a tela e o terminal: sem controle, com tamanho limitado (S-9). */
const shown = (v: unknown, max = 80) => termSafe(String(v ?? ""), max) || "?";

/** Problema da declaração do ambiente contra o último registro, ou null (bate, foi digitada num terminal e não foi revogada). */
export async function fiscalRecordProblem(env: { FISCAL_MANUAL_INVOICE_DECLARED_AT?: string; FISCAL_MANUAL_INVOICE_DECLARED_BY?: string }): Promise<string | null> {
  const actions = { in: [FISCAL_DECLARED, FISCAL_REVOKED] };
  const newest = await db.auditLog.findFirst({ where: { action: actions }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (!newest) return `sem registro da declaração — a variável sozinha não vale: ${FISCAL_DECLARE_HOW}`;
  // revisão do #98: um registro com data no FUTURO (relógios diferentes ou escrito direto no banco) NUNCA é ignorado — ignorar uma revogação deixaria a trava aberta, e
  // uma declaração forjada viraria bomba-relógio. Até 5 min à frente é diferença de relógio e vale como sempre; além disso, BLOQUEADO até alguém conferir o banco.
  if (newest.createdAt.getTime() > Date.now() + FISCAL_FUTURE_TOLERANCE_MS)
    return `há registro fiscal com data no futuro (${newest.createdAt.toISOString().slice(0, 16)} UTC) — isso não acontece no uso normal: confira o banco e declare de novo: ${FISCAL_DECLARE_HOW}`;
  // S-4: TODOS os registros do instante mais recente — declaração e revogação no mesmo instante → do lado seguro, conta a revogação
  const tied = await db.auditLog.findMany({ where: { action: actions, createdAt: newest.createdAt }, orderBy: { id: "desc" }, select: { action: true, after: true } });
  const revocation = tied.find((r) => r.action === FISCAL_REVOKED);
  const last = tied[0]!;
  if (revocation) {
    const r = (revocation.after ?? {}) as { revokedAt?: unknown; by?: unknown };
    return `declaração revogada em ${shown(r.revokedAt, 20)} por ${shown(r.by)} — só volta a valer com uma declaração nova: ${FISCAL_DECLARE_HOW}`;
  }
  if (tied.length > 1) return `há ${tied.length} declarações registradas no mesmo instante — declare de novo: ${FISCAL_DECLARE_HOW}`;
  const a = (last.after ?? {}) as { declaredAt?: unknown; by?: unknown; via?: unknown };
  if (a.via === "ensaio") return `a declaração registrada é de ENSAIO (confirmada sem terminal) e não vale: ${FISCAL_DECLARE_HOW}`;
  if (a.via !== "terminal") return `o registro não diz como a declaração foi confirmada (feito antes da 2ª rodada do #88) e não vale: ${FISCAL_DECLARE_HOW}`;
  if (!sameText(a.declaredAt, env.FISCAL_MANUAL_INVOICE_DECLARED_AT) || !sameText(a.by, env.FISCAL_MANUAL_INVOICE_DECLARED_BY))
    return `a declaração do ambiente não bate com o registro (registrada em ${shown(a.declaredAt, 20)} por ${shown(a.by)}) — use as linhas que o comando mostrou`;
  return null;
}

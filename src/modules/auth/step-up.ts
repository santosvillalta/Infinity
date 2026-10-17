/**
 * REAUTENTICAÇÃO nas ações críticas (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md §2.1, §4.6 e §11). Chamada na server action,
 * ANTES do serviço, com a CHAVE do catálogo (`config/admin-actions.ts`):
 *  1. confere a PERMISSÃO da chave antes de tudo (revisão do #69, B-7: quem não pode a ação não gasta código nem soma erro);
 *  2. chave sem `stepUp` → segue (ex.: rascunho, cancelamento não pago);
 *  3. sessão reautenticada há menos de 5 min → segue — EXCETO `access.*` (P-3): ali o código é digitado AGORA, o login e a
 *     janela não valem e o código repetido é recusado;
 *  4. senão exige o código do aplicativo (campo `stepUpCode`), com anti-repetição; o ERRO conta por sessão (auditoria
 *     `auth.stepup.failed`), não no bloqueio do login (P-5), e no 5º a sessão é encerrada.
 * Quais actions chamam: chaves `stepUp` (teste estático `config/__tests__/admin-step-up.test.ts`).
 */
import { DomainError } from "@/lib/errors";
import { adminSecurity as C } from "@config/admin-security";
import { ADMIN_ACTIONS } from "@config/admin-actions";
import { stepUpFieldRequired, stepUpFresh, stepUpRemainingMs } from "./admin-security-rules";
import { db } from "@/lib/db";
import { verifyFailMessage, verifyStepUp, type VerifyFail } from "./admin-mfa.service";
import { requirePermission, type SessionUser } from "./rbac";
import type { Permission } from "@config/roles";

export type AdminActionKey = keyof typeof ADMIN_ACTIONS;

export class StepUpError extends DomainError {
  constructor(message: string) { super(message, "step_up", "stepUpCode"); this.name = "StepUpError"; }
}

type StepUpUser = SessionUser & { sessionId?: string; stepUpAt?: Date | null; mfaEnabled?: boolean };

/** O que o campo do código mostra (calculado no servidor, na hora da página). */
export type StepUpView = { required: boolean; mfaEnabled: boolean; remainingMinutes: number; validMinutes: number };
export function stepUpView(user: StepUpUser, now = new Date()): StepUpView {
  return { required: stepUpFieldRequired(user.stepUpAt, now), mfaEnabled: !!user.mfaEnabled, remainingMinutes: Math.ceil(stepUpRemainingMs(user.stepUpAt, now) / 60_000),
    validMinutes: C.stepUp.validMinutes };
}

/** Ações de ACESSO (a própria segurança, usuários e papéis): código digitado agora, sempre (revisão do #69, P-3). */
export const stepUpAlwaysFresh = (key: string) => key.startsWith("access.");

/**
 * Exige reautenticação para a ação `key`; `input` = o FormData da action (campo `stepUpCode`) ou o código em texto.
 * Ordem: permissão da chave → chave sem `stepUp` segue → janela de 5 min (não em `access.*`) → código.
 */
export async function requireStepUp(user: StepUpUser, input: FormData | string | null | undefined, key: AdminActionKey, now = new Date()): Promise<void> {
  const def = ADMIN_ACTIONS[key] as { stepUp?: true; permission: Permission | "self" | readonly Permission[] };
  if (def.permission !== "self") for (const p of typeof def.permission === "string" ? [def.permission] : def.permission) requirePermission(user, p);
  if (!def.stepUp) return;
  if (!user.sessionId) throw new StepUpError("Sessão do painel inválida. Saia e entre de novo.");
  const fresh = stepUpAlwaysFresh(key);
  if (!fresh && stepUpFresh(user.stepUpAt, now)) return;
  if (!user.mfaEnabled) throw new StepUpError("Ative a verificação em duas etapas (menu Segurança) para fazer esta ação.");
  const code = (typeof input === "string" ? input : input?.get("stepUpCode")?.toString() ?? "").trim();
  if (!code) throw new StepUpError(fresh ? "Esta ação de acesso pede o código de 6 dígitos do aplicativo toda vez. Digite o código e confirme."
    : "Esta ação pede o código de 6 dígitos do aplicativo autenticador. Digite o código e confirme de novo.");
  const sid = user.sessionId;
  // 2ª revisão do #69 (N-1/N-2): limite por sessão DENTRO da trava, antes de avaliar o código; o bloqueio do login não vale aqui
  const r = await verifyStepUp(user.id, sid, code, now);
  if (!r.ok) {
    // clique duplo / duas abas: o mesmo código acabou de confirmar ESTA sessão no envio vizinho → já está reautenticada. De outra
    // sessão (alguém que viu o código), a sessão dele não está marcada → recusa. Em `access.*` não há esse atalho (P-3): o código
    // do login, repetido logo depois, não pode valer como reautenticação.
    if (r.reason === "replay" && !fresh) {
      const s = await db.adminSession.findUnique({ where: { id: sid }, select: { stepUpAt: true, revokedAt: true } });
      if (s && !s.revokedAt && stepUpFresh(s.stepUpAt, now)) { user.stepUpAt = s.stepUpAt; return; }
    }
    if (r.reason === "session_limit") throw new StepUpError("Muitos códigos errados nesta sessão: por segurança, a sessão foi encerrada. Entre de novo.");
    if (r.reason === "session_revoked") throw new StepUpError("Esta sessão do painel foi encerrada. Entre de novo.");
    if (r.reason === "invalid") throw new StepUpError("Código do aplicativo incorreto. Confira os 6 dígitos (e se a hora do celular está automática).");
    throw new StepUpError(verifyFailMessage(r as VerifyFail));
  }
  user.stepUpAt = now;
}

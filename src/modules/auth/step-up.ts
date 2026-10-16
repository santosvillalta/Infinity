/**
 * REAUTENTICAÇÃO nas ações críticas (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md §2.1 e §4.6). Chamada na server action,
 * ANTES do serviço: sessão reautenticada há menos de 5 min → segue; senão exige o código do aplicativo (campo `stepUpCode`),
 * conferido com anti-repetição e bloqueio, e grava a hora na sessão. Quais actions chamam: chaves `stepUp` em
 * `config/admin-actions.ts` (teste estático `config/__tests__/admin-step-up.test.ts`).
 */
import { DomainError } from "@/lib/errors";
import { adminSecurity as C } from "@config/admin-security";
import { stepUpFieldRequired, stepUpFresh, stepUpRemainingMs } from "./admin-security-rules";
import { db } from "@/lib/db";
import { markStepUp } from "./admin-sessions.service";
import { verifyFailMessage, verifySecondFactor } from "./admin-mfa.service";
import type { SessionUser } from "./rbac";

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

/** Exige reautenticação recente; `input` = o FormData da action (campo `stepUpCode`) ou o código em texto. */
export async function requireStepUp(user: StepUpUser, input: FormData | string | null | undefined, now = new Date()): Promise<void> {
  if (!user.sessionId) throw new StepUpError("Sessão do painel inválida. Saia e entre de novo.");
  if (stepUpFresh(user.stepUpAt, now)) return;
  if (!user.mfaEnabled) throw new StepUpError("Ative a verificação em duas etapas (menu Segurança) para fazer esta ação.");
  const code = (typeof input === "string" ? input : input?.get("stepUpCode")?.toString() ?? "").trim();
  if (!code) throw new StepUpError("Esta ação pede o código de 6 dígitos do aplicativo autenticador. Digite o código e confirme de novo.");
  const sid = user.sessionId;
  const r = await verifySecondFactor(user.id, code, { allowRecovery: false, now, onOk: (tx) => markStepUp(sid, now, tx) });
  if (!r.ok) {
    // clique duplo / duas abas: o mesmo código acabou de confirmar ESTA sessão no envio vizinho → já está reautenticada.
    // De outra sessão (alguém que viu o código), a sessão dele não está marcada → recusa.
    if (r.reason === "replay") {
      const s = await db.adminSession.findUnique({ where: { id: sid }, select: { stepUpAt: true, revokedAt: true } });
      if (s && !s.revokedAt && stepUpFresh(s.stepUpAt, now)) { user.stepUpAt = s.stepUpAt; return; }
    }
    throw new StepUpError(r.reason === "invalid" ? "Código do aplicativo incorreto. Confira os 6 dígitos (e se a hora do celular está automática)." : verifyFailMessage(r));
  }
  user.stepUpAt = now;
}

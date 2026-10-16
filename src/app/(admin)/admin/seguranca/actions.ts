"use server";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { requireStepUp } from "@/modules/auth/step-up";
import { confirmMfaEnrollment, regenerateRecoveryCodes, startMfaEnrollment } from "@/modules/auth/admin-mfa.service";
import { revokeOtherOwnSessions, revokeOwnSession } from "@/modules/auth/admin-sessions.service";

/** Códigos de recuperação em texto: voltam UMA vez no estado do formulário (nunca na URL, no log ou no banco). */
export type CodesState = { error?: string; recoveryCodes?: string[] };

/** B1 (R-02): confirma a ativação (ou a troca de celular) com um código do QR mostrado. A identidade vem da sessão. */
export async function confirmMfaAction(_: CodesState, fd: FormData): Promise<CodesState> {
  let codes: string[] | undefined;
  const r = await runAdminAction(async (u) => { codes = (await confirmMfaEnrollment(u, String(fd.get("code") ?? ""))).recoveryCodes; });
  if (r.error || !codes) return { error: r.error ?? "Não foi possível ativar agora. Tente de novo." };
  return { recoveryCodes: codes };
}

/** "Trocar de celular": novo QR (o antigo vale até confirmar o novo). Ação crítica: reautenticação. */
export async function startMfaChangeAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "access.mfa_change"); await startMfaEnrollment(u, new Date(), { change: true }); });
  if (r.error) backWith("/admin/seguranca", r, "");
  redirect("/admin/seguranca/ativar");
}

/** "Gerar novos códigos de recuperação": os antigos deixam de valer. Ação crítica: reautenticação. */
export async function regenerateRecoveryCodesAction(_: CodesState, fd: FormData): Promise<CodesState> {
  let codes: string[] | undefined;
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "access.recovery_regenerate"); codes = (await regenerateRecoveryCodes(u)).recoveryCodes; });
  if (r.error || !codes) return { error: r.error ?? "Não foi possível gerar os códigos agora." };
  return { recoveryCodes: codes };
}

/** Encerra uma sessão da PRÓPRIA conta (o serviço confere que é dela). */
export async function revokeSessionAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await revokeOwnSession(u, String(fd.get("sessionId") ?? "")); });
  backWith("/admin/seguranca", r, "Sessão encerrada: aquele aparelho sai do painel na próxima página que abrir.");
}

/** Encerra todas as outras sessões da própria conta (mantém esta). */
export async function revokeOtherSessionsAction() {
  let n = 0;
  const r = await runAdminAction(async (u) => { n = await revokeOtherOwnSessions(u); });
  backWith("/admin/seguranca", r, n === 0 ? "Não havia outras sessões abertas." : `${n === 1 ? "1 sessão encerrada" : `${n} sessões encerradas`}: só esta continua aberta.`);
}

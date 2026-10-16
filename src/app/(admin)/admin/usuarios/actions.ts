"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import * as U from "@/modules/users/users.service";
import { requireStepUp } from "@/modules/auth/step-up";
import { resetUserMfa } from "@/modules/auth/admin-mfa.service";

/** Resultado com senha provisória: devolvido ao cliente UMA vez (estado do formulário), nunca na URL. */
export type PasswordState = { error?: string; ok?: string; temporaryPassword?: string; forEmail?: string };

export async function createUserAction(_: PasswordState, fd: FormData): Promise<PasswordState> {
  let out: { temporaryPassword: string } | null = null;
  const email = String(fd.get("email") ?? "");
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "access.user_create"); out = await U.createUser(u, { name: fd.get("name"), email, roles: fd.getAll("roles").map(String) }); });
  revalidatePath("/admin/usuarios");
  if (r.error || !out) return { error: r.error ?? "Não foi possível criar o usuário." };
  return { ok: `Usuário ${email} criado.`, temporaryPassword: (out as { temporaryPassword: string }).temporaryPassword, forEmail: email };
}

export async function resetPasswordAction(_: PasswordState, fd: FormData): Promise<PasswordState> {
  let out: { temporaryPassword: string } | null = null;
  const email = String(fd.get("$email") ?? "");
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "access.password_reset"); out = await U.resetUserPassword(u, String(fd.get("userId"))); });
  if (r.error || !out) return { error: r.error ?? "Não foi possível gerar nova senha." };
  return { ok: "Nova senha provisória gerada. A anterior já não funciona.", temporaryPassword: (out as { temporaryPassword: string }).temporaryPassword, forEmail: email };
}

export async function setRolesAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "access.roles"); await U.setUserRoles(u, String(fd.get("userId")), fd.getAll("roles").map(String)); });
  revalidatePath("/admin/usuarios");
  backWith("/admin/usuarios", r, `Papéis de ${String(fd.get("$email"))} atualizados — valem a partir da próxima página que a pessoa abrir.`);
}

export async function setActiveAction(fd: FormData) {
  const active = fd.get("active") === "true";
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, active ? "access.reactivate" : "access.deactivate"); await U.setUserActive(u, String(fd.get("userId")), active); });
  revalidatePath("/admin/usuarios");
  backWith("/admin/usuarios", r, active ? `${String(fd.get("$email"))} reativado.` : `${String(fd.get("$email"))} desativado: o acesso foi encerrado imediatamente.`);
}

/** B1 (R-02): redefine o 2FA de OUTRA pessoa (celular e códigos perdidos) — reautenticação, auditoria e e-mail no serviço. */
export async function resetMfaAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "access.mfa_reset"); await resetUserMfa(u, String(fd.get("userId") ?? "")); });
  revalidatePath("/admin/usuarios");
  backWith("/admin/usuarios", r, `Verificação em duas etapas de ${String(fd.get("$email"))} redefinida: as sessões dela foram encerradas e ela ativa de novo no próximo acesso.`);
}

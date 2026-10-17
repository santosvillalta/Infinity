"use server";
import { currentUser, signOut } from "@/lib/auth";
import { changeOwnPassword } from "@/modules/users/users.service";
import { DomainError } from "@/lib/errors";
import { ZodError } from "zod";

export type ChangeState = { error?: string };

/**
 * Troca da própria senha. A identidade vem da sessão do SERVIDOR (`currentUser` → `resolveAdminSession`; revisão do #69, B-1:
 * nunca só do JWT, que continua "válido" como identidade depois de a sessão ser encerrada); só os três campos de senha são lidos.
 * Ao concluir, todas as sessões anteriores deixam de valer — inclusive esta: o usuário entra de novo.
 */
export async function changePasswordAction(_: ChangeState, fd: FormData): Promise<ChangeState> {
  const me = await currentUser();
  const id = me?.id;
  if (!id) return { error: "Sua sessão expirou. Entre novamente." };
  try {
    // 4ª revisão do #72 (M4-1): a sessão vai junto — encerrada no meio (restore, "Encerrar todas"), a troca é recusada
    await changeOwnPassword({ id, sessionId: (me as { sessionId?: string }).sessionId }, { currentPassword: String(fd.get("currentPassword") ?? ""), newPassword: String(fd.get("newPassword") ?? ""), confirmPassword: String(fd.get("confirmPassword") ?? "") });
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    if (e instanceof ZodError) return { error: e.issues[0]?.message ?? "Dados inválidos." };
    console.error("[trocar-senha]", (e as Error).name);
    return { error: "Não foi possível trocar a senha agora. Tente novamente." };
  }
  await signOut({ redirectTo: "/admin/login?senha=trocada" });
  return {};
}

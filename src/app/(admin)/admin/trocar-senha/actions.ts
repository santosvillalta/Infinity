"use server";
import { auth, signOut } from "@/lib/auth";
import { changeOwnPassword } from "@/modules/users/users.service";
import { DomainError } from "@/lib/errors";
import { ZodError } from "zod";

export type ChangeState = { error?: string };

/**
 * Troca da própria senha. A identidade vem do JWT (não do formulário); só os três campos de senha são lidos.
 * Ao concluir, todas as sessões anteriores deixam de valer — inclusive esta: o usuário entra de novo.
 */
export async function changePasswordAction(_: ChangeState, fd: FormData): Promise<ChangeState> {
  const s = await auth();
  const id = (s?.user as { id?: string } | undefined)?.id;
  if (!id) return { error: "Sua sessão expirou. Entre novamente." };
  try {
    await changeOwnPassword({ id }, { currentPassword: String(fd.get("currentPassword") ?? ""), newPassword: String(fd.get("newPassword") ?? ""), confirmPassword: String(fd.get("confirmPassword") ?? "") });
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    if (e instanceof ZodError) return { error: e.issues[0]?.message ?? "Dados inválidos." };
    console.error("[trocar-senha]", (e as Error).name);
    return { error: "Não foi possível trocar a senha agora. Tente novamente." };
  }
  await signOut({ redirectTo: "/admin/login?senha=trocada" });
  return {};
}

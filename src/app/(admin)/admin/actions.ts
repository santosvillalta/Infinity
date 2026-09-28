"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { AuthError } from "next-auth";
import { signIn, signOut } from "@/lib/auth";
import { safeAdminPath } from "@/lib/admin-redirect";

export type LoginState = { error?: string };

export async function signInAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const callbackUrl = String(formData.get("callbackUrl") || "/admin");
  try {
    await signIn("credentials", { email: formData.get("email"), password: formData.get("password"), redirect: false });
  } catch (e) {
    if (e instanceof AuthError) return { error: "E-mail ou senha inválidos, ou muitas tentativas. Tente novamente." };
    throw e;
  }
  // destino decidido AQUI, num único redirecionamento: senha provisória vai direto para a troca
  // (um segundo redirect feito pelo layout depois da action deixava a tela em branco no navegador)
  const u = await db.user.findUnique({ where: { email: String(formData.get("email") ?? "").trim().toLowerCase() }, select: { mustChangePassword: true } });
  redirect(u?.mustChangePassword ? "/admin/trocar-senha" : safeAdminPath(callbackUrl));
}

export async function signOutAction() {
  await signOut({ redirectTo: "/admin/login" });
}

"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { auth, signIn, signOut } from "@/lib/auth";
import { safeAdminPath } from "@/lib/admin-redirect";
import { adminLoginContext } from "@/lib/client-ip";
import { adminSecurity as C } from "@config/admin-security";
import { beginAdminLogin, completeAdminLogin, type Landing } from "@/modules/auth/admin-login.service";
import { revokeSession } from "@/modules/auth/admin-sessions.service";

export type LoginState = { error?: string; expired?: boolean };

const secure = process.env.NODE_ENV === "production";
const LANDING: Record<Exclude<Landing, "panel">, string> = { change_password: "/admin/trocar-senha", enroll_mfa: "/admin/seguranca/ativar" };

/** Entrega o bilhete ao Auth.js (no servidor), guarda o cookie do aparelho e decide o destino num único redirecionamento. */
async function enter(r: { ticket: string; deviceToken: string; landing: Landing }, callbackUrl: string): Promise<LoginState> {
  try {
    await signIn("credentials", { ticket: r.ticket, redirect: false });
  } catch (e) {
    if (e instanceof AuthError) return { error: "Não foi possível abrir a sessão agora. Entre de novo." };
    throw e;
  }
  const jar = await cookies();
  jar.set(C.cookies.device, r.deviceToken, { httpOnly: true, sameSite: "lax", path: "/admin", maxAge: C.device.cookieDays * 86_400, secure });
  jar.delete({ name: C.cookies.challenge, path: "/admin" });
  // destino decidido AQUI, num único redirecionamento (um 2º redirect feito pelo layout deixava a tela em branco no navegador)
  redirect(r.landing === "panel" ? safeAdminPath(callbackUrl) : LANDING[r.landing]);
}

/**
 * 1º passo (B1 — R-02): e-mail e senha. Com 2FA → cookie do desafio e tela do código; sem 2FA → sessão (o administrador cai na
 * ativação obrigatória). Mesma mensagem para senha errada, conta inexistente ou limite (R-01).
 */
export async function signInAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const callbackUrl = safeAdminPath(String(formData.get("callbackUrl") || "/admin"));
  const jar = await cookies();
  const r = await beginAdminLogin({ email: formData.get("email"), password: formData.get("password") }, adminLoginContext(await headers()), jar.get(C.cookies.device)?.value ?? null);
  if (r.kind === "error") return { error: "E-mail ou senha inválidos, ou muitas tentativas. Tente novamente." };
  if (r.kind === "second_factor") {
    jar.set(C.cookies.challenge, r.challengeToken, { httpOnly: true, sameSite: "strict", path: "/admin", expires: r.expiresAt, secure });
    redirect(`/admin/login/codigo?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }
  return enter(r, callbackUrl);
}

/** 2º passo: código do aplicativo autenticador (ou um código de recuperação) para o desafio do cookie. */
export async function verifyLoginCodeAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const callbackUrl = safeAdminPath(String(formData.get("callbackUrl") || "/admin"));
  const jar = await cookies();
  const r = await completeAdminLogin(jar.get(C.cookies.challenge)?.value ?? null, String(formData.get("code") ?? ""), adminLoginContext(await headers()),
    jar.get(C.cookies.device)?.value ?? null);
  if (r.kind === "session") return enter(r, callbackUrl);
  if (r.reason === "challenge_invalid") {
    jar.delete({ name: C.cookies.challenge, path: "/admin" });
    return { error: "O tempo para digitar o código acabou (5 minutos) ou as tentativas terminaram. Entre de novo com e-mail e senha.", expired: true };
  }
  if (r.reason === "replay") return { error: "Este código já foi usado. Espere o próximo aparecer no aplicativo (a cada 30 segundos) e digite de novo." };
  if (r.reason === "locked") {
    const ate = r.lockedUntil?.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    return { error: `Muitos códigos errados seguidos. Por segurança, o código fica bloqueado${ate ? ` até ${ate}` : " por alguns minutos"}. Fica registrado para o dono; se perdeu o celular, use um código de recuperação.`, expired: true };
  }
  const left = r.attemptsLeft ?? 0;
  return { error: `Código incorreto. Confira os 6 dígitos do aplicativo (e se a hora do celular está automática).${left > 0 ? ` ${left === 1 ? "Resta 1 tentativa" : `Restam ${left} tentativas`}.` : ""}`,
    expired: left === 0 };
}

/** Sair: encerra a sessão NO SERVIDOR (B1 — R-125) e apaga o cookie do Auth.js. */
export async function signOutAction() {
  const sid = ((await auth())?.user as { sessionId?: string } | undefined)?.sessionId;
  if (sid) await revokeSession(sid, "logout");
  await signOut({ redirectTo: "/admin/login" });
}

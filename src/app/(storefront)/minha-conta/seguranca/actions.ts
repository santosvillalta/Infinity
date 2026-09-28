"use server";
import { revalidatePath } from "next/cache";
import { changePassword } from "@/modules/customers/customer-auth.service";
import { currentCustomer, currentSessionToken } from "@/lib/customer-session";

export type ChangePasswordState = { ok: true } | { ok: false; field?: "current" | "password" | "confirm"; error: string };

/** Troca de senha: o cliente vem da SESSÃO; a senha atual é conferida no servidor. Mantém esta sessão, encerra as outras. */
export async function changePasswordAction(input: { current: string; password: string; confirm: string }): Promise<ChangePasswordState> {
  const me = await currentCustomer();
  if (!me) return { ok: false, error: "Sua sessão expirou. Entre novamente." };
  const s = (v: unknown) => (typeof v === "string" ? v.slice(0, 600) : "");
  const r = await changePassword(me.id, await currentSessionToken(), { current: s(input?.current), password: s(input?.password), confirm: s(input?.confirm) });
  if (r.ok) { revalidatePath("/minha-conta/seguranca"); return { ok: true }; }
  if (r.reason === "limited") return { ok: false, error: "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo." };
  if (r.reason === "no_password") return { ok: false, error: "Sua conta ainda não tem senha. Crie uma pelo e-mail em “Esqueci minha senha”." };
  return { ok: false, field: r.field, error: r.message };
}

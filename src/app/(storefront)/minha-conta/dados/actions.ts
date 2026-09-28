"use server";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { currentCustomer } from "@/lib/customer-session";
import { removeCustomerAddress, updateCustomerProfile } from "@/modules/customers/customer-account.service";

export type ProfileState = { ok?: boolean; error?: string; field?: string };

/** Só nome e telefone; o id vem da SESSÃO (nunca do formulário). E-mail não muda por aqui. */
export async function saveProfileAction(_prev: ProfileState, fd: FormData): Promise<ProfileState> {
  const me = await currentCustomer();
  if (!me) return { error: "Sua sessão expirou. Entre novamente." };
  try {
    await updateCustomerProfile(me.id, { name: String(fd.get("name") ?? ""), phone: String(fd.get("phone") ?? "") });
    revalidatePath("/minha-conta", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof ZodError) return { error: e.issues[0]?.message ?? "Confira os dados.", field: String(e.issues[0]?.path?.[0] ?? "") };
    if (e instanceof DomainError) return { error: e.message };
    console.error("[conta] dados", (e as Error).name);
    return { error: "Não foi possível salvar agora. Tente de novo." };
  }
}

export async function removeAddressAction(fd: FormData) {
  const me = await currentCustomer();
  if (!me) return;
  await removeCustomerAddress(me.id, String(fd.get("id") ?? "")).catch(() => false);
  revalidatePath("/minha-conta/dados");
}

"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { updateCompany, updateOwnerNoticeSettings, updatePolicy } from "@/modules/store-settings/store-settings.service";

export async function saveCompanyAction(fd: FormData) {
  let changed: string[] = [];
  const r = await runAdminAction(async (u) => { changed = (await updateCompany(u, formToObject(fd))).changed; });
  revalidatePath("/", "layout");
  backWith("/admin/empresa", r, changed.length ? `Salvo: ${changed.join(", ")}.` : "Nada mudou — os dados já estavam assim.");
}
/** Seção "Avisos por e-mail para a loja" (aviso de venda e de novo pedido de orçamento/manutenção). */
export async function saveOwnerNoticesAction(fd: FormData) {
  let changed: string[] = [];
  const r = await runAdminAction(async (u) => { changed = (await updateOwnerNoticeSettings(u, { email: String(fd.get("email") ?? ""), quoteRequests: fd.get("quoteRequests") === "on" })).changed; });
  backWith("/admin/empresa", r, changed.length ? `Salvo: ${changed.join(", ")}.` : "Nada mudou — os avisos já estavam assim.");
}
export async function savePolicyAction(fd: FormData) {
  const key = String(fd.get("key")); const label = String(fd.get("$label") ?? "Política");
  let pending = false;
  const r = await runAdminAction(async (u) => { pending = (await updatePolicy(u, key, fd.get("text"))).pending; });
  revalidatePath("/institucional", "layout");
  backWith(`/admin/politicas?p=${encodeURIComponent(key)}`, r, pending ? `${label}: texto apagado — a política voltou a ficar pendente.` : `${label} publicada na loja.`);
}

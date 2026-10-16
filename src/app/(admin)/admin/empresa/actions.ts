"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { updateCompany, updatePolicy } from "@/modules/store-settings/store-settings.service";
import { updateAlertSettings } from "@/modules/security-alerts/alerts-settings.service";

export async function saveCompanyAction(fd: FormData) {
  let changed: string[] = [];
  const r = await runAdminAction(async (u) => { changed = (await updateCompany(u, formToObject(fd))).changed; });
  revalidatePath("/", "layout");
  backWith("/admin/empresa", r, changed.length ? `Salvo: ${changed.join(", ")}.` : "Nada mudou — os dados já estavam assim.");
}
/** Seção "Alertas de segurança por e-mail" (R-23): para onde vão o login errado, o estorno alto, os papéis e as mudanças de dados da empresa. */
export async function saveAlertsEmailAction(fd: FormData) {
  let changed: string[] = [];
  const r = await runAdminAction(async (u) => { changed = (await updateAlertSettings(u, { email: String(fd.get("email") ?? "") })).changed; });
  backWith("/admin/empresa", r, changed.length ? "Salvo: e-mail para alertas de segurança." : "Nada mudou — o e-mail já estava assim.");
}
export async function savePolicyAction(fd: FormData) {
  const key = String(fd.get("key")); const label = String(fd.get("$label") ?? "Política");
  let pending = false;
  const r = await runAdminAction(async (u) => { pending = (await updatePolicy(u, key, fd.get("text"))).pending; });
  revalidatePath("/institucional", "layout");
  backWith(`/admin/politicas?p=${encodeURIComponent(key)}`, r, pending ? `${label}: texto apagado — a política voltou a ficar pendente.` : `${label} publicada na loja.`);
}

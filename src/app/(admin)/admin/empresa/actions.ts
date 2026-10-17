"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { requireStepUp } from "@/modules/auth/step-up";
import { updateCompany, updatePolicy } from "@/modules/store-settings/store-settings.service";

export async function saveCompanyAction(fd: FormData) {
  let changed: string[] = [];
  // B1: dados da empresa (inclui o WhatsApp da loja) = ação crítica; o campo do código não entra nos dados salvos
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "store.company"); const { stepUpCode: _c, ...data } = formToObject(fd); void _c; changed = (await updateCompany(u, data)).changed; });
  revalidatePath("/", "layout");
  backWith("/admin/empresa", r, changed.length ? `Salvo: ${changed.join(", ")}.` : "Nada mudou — os dados já estavam assim.");
}
export async function savePolicyAction(fd: FormData) {
  const key = String(fd.get("key")); const label = String(fd.get("$label") ?? "Política");
  let pending = false;
  // revisão do #69 (P-11): política publicada na loja ("pague por Pix na chave X") = golpe em nome da loja se for sessão roubada
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "store.policy"); pending = (await updatePolicy(u, key, fd.get("text"))).pending; });
  revalidatePath("/institucional", "layout");
  backWith(`/admin/politicas?p=${encodeURIComponent(key)}`, r, pending ? `${label}: texto apagado — a política voltou a ficar pendente.` : `${label} publicada na loja.`);
}

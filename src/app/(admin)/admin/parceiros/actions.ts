"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { runAdminAction, type ActionState } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { revalidateStore } from "@/lib/store-revalidate";
import { requireStepUp } from "@/modules/auth/step-up";
import { DISPLAY_FORM_FIELDS } from "@/modules/partners/partner-display";
import { createPartner, setPartnerActive, setPartnerLogo, updatePartner } from "@/modules/partners/partners-admin.service";

/*
 * Painel › Parceiros (docs/03-funcionalidades/LINK_PARCEIRO.md §5). Finas: permissão (`coupons.write`), regras, travas, "foto" e auditoria
 * ficam no SERVIÇO. Criar, editar e reativar dão desconto = código do aplicativo ANTES de tudo; pausar só tira desconto.
 */
const FIELDS = ["name", "slug", "percent", "cookieDays", "notifyEnabled", "notifyEmail", "startsAt", "endsAt", ...DISPLAY_FORM_FIELDS] as const;
const form = (fd: FormData) => Object.fromEntries(FIELDS.map((k) => [k, String(fd.get(k) ?? "")]));
const idOf = (fd: FormData) => String(fd.get("id") ?? "").replace(/[^0-9a-f-]/gi, "").slice(0, 36);

export async function createPartnerAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "partner.save");
    id = (await createPartner(u, { ...form(fd), isActive: fd.get("isActive") === "on" })).id;
  });
  if (r.error) return r;
  revalidatePath("/admin/parceiros");
  redirect(`/admin/parceiros/${id}?msg=${encodeURIComponent("Parceiro criado. Copie o link e teste numa janela anônima.")}`);
}

export async function updatePartnerAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = idOf(fd);
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "partner.save");
    await updatePartner(u, id, form(fd), String(fd.get("fingerprint") ?? ""));
  });
  if (r.error) return r;
  revalidatePath("/admin/parceiros");
  redirect(`/admin/parceiros/${id}?msg=${encodeURIComponent("Parceiro salvo.")}`);
}

export async function pausePartnerAction(fd: FormData) {
  const id = idOf(fd);
  const r = await runAdminAction(async (u) => { await setPartnerActive(u, id, false, String(fd.get("fingerprint") ?? "")); });
  revalidatePath("/admin/parceiros");
  backWith(`/admin/parceiros/${id}`, r, "Parceiro pausado: o link já não dá desconto nem mostra a faixa.");
}

export async function resumePartnerAction(fd: FormData) {
  const id = idOf(fd);
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "partner.resume");
    await setPartnerActive(u, id, true, String(fd.get("fingerprint") ?? ""));
  });
  revalidatePath("/admin/parceiros");
  backWith(`/admin/parceiros/${id}`, r, "Parceiro reativado: o link volta a dar desconto (dentro das datas).");
}

/** Tirar a logo (PR 2): volta o ícone de aperto de mão. Só aparência — sem código do aplicativo (como apagar a foto de um produto); fica no histórico. O arquivo fica guardado (sem uso). */
export async function removePartnerLogoAction(fd: FormData) {
  const id = idOf(fd);
  const r = await runAdminAction(async (u) => { await setPartnerLogo(u, id, null); });
  revalidatePath("/admin/parceiros");
  if (!r.error) revalidateStore();
  backWith(`/admin/parceiros/${id}`, r, "Logo retirada: a faixa volta a mostrar o ícone.");
}

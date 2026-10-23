"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/lib/admin-action";
import { requireStepUp } from "@/modules/auth/step-up";
import { changeRequestStatusFromPanel, registerRequestFromPanel, requestLabel } from "@/modules/privacy/privacy-requests.service";

/**
 * LGPD, PR-L4 — registro dos pedidos do titular (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §3). Permissão `privacy.manage` checada no
 * SERVIÇO; o código do celular de novo aqui (B1). O e-mail digitado vai só no POST e volta como ESTADO — nunca na URL, no log ou no registro
 * (o registro guarda só a máscara e o HMAC).
 */
export type PrivacyRequestState = { ok?: boolean; error?: string; message?: string; at?: number };

export async function registerRequestAction(_prev: PrivacyRequestState, fd: FormData): Promise<PrivacyRequestState> {
  let message = "";
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "privacy.request_create");                                     // B1: código do aplicativo de novo
    const received = String(fd.get("receivedAt") ?? "").trim();
    const row = await registerRequestFromPanel(u, { email: String(fd.get("email") ?? ""), kind: String(fd.get("kind") ?? ""), ...(received ? { receivedAt: received } : {}) });
    message = `Pedido ${requestLabel(row.number)} registrado. Prazo de resposta: 15 dias. Para atender no servidor, use o número ${requestLabel(row.number)} nos comandos.`;
  });
  if (r.error) return { error: r.error, at: Date.now() };
  revalidatePath("/admin/privacidade");
  return { ok: true, message, at: Date.now() };
}

export async function changeRequestStatusAction(_prev: PrivacyRequestState, fd: FormData): Promise<PrivacyRequestState> {
  let message = "";
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "privacy.request_status");                                     // B1: código do aplicativo de novo
    const done = await changeRequestStatusFromPanel(u, { id: String(fd.get("id") ?? ""), status: String(fd.get("status") ?? "") });
    message = `${requestLabel(done.number)} atualizado.`;
  });
  if (r.error) return { error: r.error, at: Date.now() };
  revalidatePath("/admin/privacidade");
  return { ok: true, message, at: Date.now() };
}

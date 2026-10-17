"use server";
import { runAdminAction } from "@/lib/admin-action";
import { requireStepUp } from "@/modules/auth/step-up";
import { unlockAccessCodesFromPanel } from "@/modules/customers/access-codes-admin.service";

/**
 * R-88 — "Liberar códigos deste e-mail". Sessão e permissão (`customers.write`) checadas no SERVIÇO; o operador vem da
 * sessão. O resultado volta como ESTADO (nunca na URL: o e-mail do cliente não vai para endereço, histórico nem log).
 */
export type UnlockState = { ok?: boolean; error?: string; message?: string; at?: number };

export async function unlockCodesAction(_prev: UnlockState, fd: FormData): Promise<UnlockState> {
  let message = "";
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "customer.unlock_codes");                                      // B1: ação crítica (código do aplicativo de novo)
    message = (await unlockAccessCodesFromPanel(u, { email: String(fd.get("email") ?? ""), purpose: String(fd.get("purpose") ?? "all"),
      confirmed: fd.get("confirmed") === "1" ? "1" : undefined })).message;
  });
  if (r.error) return { error: r.error, at: Date.now() };
  return { ok: true, message, at: Date.now() };
}

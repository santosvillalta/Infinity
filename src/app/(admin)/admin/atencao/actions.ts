"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { changeAttentionState } from "@/modules/attention/tracking.service";
import { STATE_LABEL, ATTENTION_STATES } from "@config/attention";
import { safeAdminPath } from "@/lib/admin-redirect";

/** Muda o estado humano de um item. Prioridade, evidências e duração nunca vêm do formulário. */
export async function changeStateAction(fd: FormData) {
  const to = String(fd.get("to") ?? "");
  const back = String(fd.get("$back") ?? "/admin/atencao");
  const r = await runAdminAction(async (u) => {
    await changeAttentionState(u, { attentionId: String(fd.get("attentionId") ?? ""), to, version: fd.get("version"), note: (fd.get("note") as string) || null });
  });
  revalidatePath("/admin/atencao");
  const label = (ATTENTION_STATES as readonly string[]).includes(to) ? STATE_LABEL[to as keyof typeof STATE_LABEL] : to;
  // retorno só para páginas do próprio centro (sem redirecionamento aberto)
  backWith(safeAdminPath(back, "/admin/atencao", { prefix: "/admin/atencao" }), r, to === "aberto" ? "Item reaberto." : to === "ignorado" && fd.get("$from") === "ignorado" ? "Nova evidência reconhecida; o item continua ignorado." : `Item marcado como “${label}”.`);
}

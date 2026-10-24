"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction, type ActionState } from "@/lib/admin-action";
import { ValidationError } from "@/lib/errors";
import { requireStepUp } from "@/modules/auth/step-up";
import { saveMaintenancePlans } from "@/modules/maintenance-plans/maintenance-plans.service";

/**
 * Pacotes da manutenção (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §11). Texto que vira compromisso na loja (como a política): o código do
 * aplicativo de novo (B1) ANTES de tudo; `settings.write` e a validação (texto puro, limites, sem preço) no serviço. Devolve o resultado à
 * tela (sem redirecionar): com erro, o que o dono digitou continua na tela. `id` = a versão nova (data), para o próximo salvar.
 */
export async function saveMaintenancePlansAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let version = "";
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "store.maintenance_plans");
    let payload: unknown;
    try { payload = JSON.parse(String(fd.get("payload") ?? "")); } catch { throw new ValidationError("Não foi possível ler os pacotes. Recarregue a página e tente de novo."); }
    version = (await saveMaintenancePlans(u, payload, String(fd.get("version") ?? ""))).version;
  });
  if (r.error) return r;
  revalidatePath("/manutencao"); revalidatePath("/admin/pacotes");
  return { ok: true, id: version };
}

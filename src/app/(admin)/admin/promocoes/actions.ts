"use server";
import { revalidatePath } from "next/cache";
import { revalidateStore } from "@/lib/store-revalidate";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { requireStepUp } from "@/modules/auth/step-up";
import { discardDraft, endPromotion, pausePromotion, previewPromotion, resumePromotion, savePromotion, unschedulePromotion, type ImpactPreview } from "@/modules/promotions/promotions.service";
import { createCommercialEvent, deactivateCommercialEvent } from "@/modules/promotions/calendar";
import { PROMOTION_STATUS } from "@config/promotions";

/*
 * Ações da CENTRAL DE PROMOÇÕES (26A.4/26A.5). Finas: sessão + permissão + validação + lock/versão + auditoria ficam no
 * SERVIÇO. O assistente chama a prévia (somente leitura) e depois salva mandando a impressão digital que VIU — o servidor
 * recalcula e recusa se o impacto mudou. Nada aqui altera preço regular; publicar muda o preço PROMOCIONAL na loja.
 */
export type PreviewState = { ok?: boolean; error?: string; field?: string; preview?: ImpactPreview };
export type SaveState = { ok?: boolean; error?: string; field?: string; id?: string; status?: string };

export async function previewPromotionAction(draft: unknown, excludeId?: string): Promise<PreviewState> {
  let preview: ImpactPreview | undefined;
  const r = await runAdminAction(async (u) => { preview = await previewPromotion(u, draft, { excludeId: excludeId || undefined }); });
  return r.error ? { error: r.error, field: r.field } : { ok: true, preview };
}

export async function savePromotionAction(payload: unknown): Promise<SaveState> {
  let out: { id: string; status: string } | undefined;
  // B1: promoção muda o preço de muitos produtos de uma vez (preço em massa) = ação crítica — inclusive o rascunho (lado seguro: quem
  // decide se o "salvar" publica é o serviço, sob a trava — rascunho de promoção já publicada É alteração no ar)
  const { stepUpCode, ...rest } = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const r = await runAdminAction(async (u) => { await requireStepUp(u, typeof stepUpCode === "string" ? stepUpCode : null, "promotion.publish"); out = await savePromotion(u, rest); });
  if (r.error) return { error: r.error, field: r.field };
  revalidatePath("/admin/promocoes");
  revalidateStore();                                                      // promoção muda o preço na loja (B-3 da revisão do #166)
  return { ok: true, id: out!.id, status: out!.status };
}

const back = (fd: FormData) => `/admin/promocoes/${String(fd.get("id") ?? "").replace(/[^0-9a-f-]/gi, "")}`;
const idv = (fd: FormData) => ({ id: String(fd.get("id") ?? ""), version: String(fd.get("version") ?? "") });
/** pausar, encerrar, desagendar e reativar mudam o preço na loja: renova as páginas dela só quando deu certo (B-3 da revisão do #166) */
const doneStore = (r: { error?: string }) => { if (!r.error) revalidateStore(); };

export async function pausePromotionAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await pausePromotion(u, idv(fd)); });
  doneStore(r);
  backWith(back(fd), r, "Promoção pausada: o preço sem promoção voltou a valer na loja.");
}
export async function endPromotionAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await endPromotion(u, idv(fd)); });
  doneStore(r);
  backWith(back(fd), r, "Promoção encerrada. Para repetir, use “Duplicar”.");
}
export async function unschedulePromotionAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await unschedulePromotion(u, idv(fd)); });
  doneStore(r);
  backWith(back(fd), r, "Agendamento cancelado: a promoção voltou a ser rascunho.");
}
export async function resumePromotionAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "promotion.resume"); await resumePromotion(u, { ...idv(fd), fingerprint: String(fd.get("fingerprint") ?? ""), ack: fd.getAll("ack").map(String) }); });
  doneStore(r);
  backWith(back(fd), r, `Promoção reativada: status “${PROMOTION_STATUS.active.label}”.`);
}
export async function discardDraftAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await discardDraft(u, idv(fd)); });
  if (r.error) backWith(back(fd), r, "");
  revalidatePath("/admin/promocoes");
  backWith("/admin/promocoes?aba=promocoes", r, "Rascunho descartado.");
}

export async function createEventAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await createCommercialEvent(u, { name: String(fd.get("name") ?? ""), kind: String(fd.get("kind") ?? "internal"),
    startsOn: String(fd.get("startsOn") ?? ""), endsOn: String(fd.get("endsOn") ?? ""), prepDays: String(fd.get("prepDays") ?? "14"), notes: fd.get("notes") ? String(fd.get("notes")) : null }); });
  backWith("/admin/promocoes?aba=calendario", r, "Data adicionada ao calendário (só lembrete — nenhum preço muda).");
}
export async function deactivateEventAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await deactivateCommercialEvent(u, { id: String(fd.get("id") ?? "") }); });
  backWith("/admin/promocoes?aba=calendario", r, "Data removida do calendário.");
}

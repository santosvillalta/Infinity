"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { hideReviewText, replyToReview, setProductReviewsEnabled, showReviewText } from "@/modules/product-feedback/reviews.service";
import { setReviewInvitesEnabled } from "@/modules/product-feedback/review-invites.service";

/**
 * Tela Avaliações (PR 3 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.2/§5). Permissões e regras no SERVIÇO
 * (`product_feedback.moderate`; ligar/desligar = `settings.write`). NÃO existe ação de apagar avaliação nem de mudar a nota (decisão C).
 */
const LIST = "/admin/avaliacoes";
const back = (fd: FormData) => { const v = String(fd.get("$ver") ?? ""); return /^(todas|sem-resposta|notas-baixas|texto-oculto)$/.test(v) ? `${LIST}?ver=${v}` : LIST; };
const base = (fd: FormData) => ({ id: String(fd.get("id") ?? ""), version: String(fd.get("version") ?? "") });
const refresh = (slug: FormDataEntryValue | null) => { revalidatePath(LIST); if (typeof slug === "string" && /^[a-z0-9-]{2,120}$/.test(slug)) revalidatePath(`/p/${slug}`); };

export async function replyReviewAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await replyToReview(u, { ...base(fd), reply: String(fd.get("reply") ?? "") }); });
  refresh(fd.get("$slug"));
  backWith(back(fd), r, "Resposta publicada embaixo da avaliação.");
}

export async function hideReviewTextAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await hideReviewText(u, { ...base(fd), reason: String(fd.get("reason") ?? "") }); });
  refresh(fd.get("$slug"));
  backWith(back(fd), r, "Texto ocultado. A nota continua valendo; o cliente recebe o motivo por e-mail.");
}

export async function showReviewTextAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await showReviewText(u, base(fd)); });
  refresh(fd.get("$slug"));
  backWith(back(fd), r, "O texto voltou a aparecer na loja.");
}

export async function toggleReviewsAction(fd: FormData) {
  const on = fd.get("on") === "1";
  const r = await runAdminAction(async (u) => { await setProductReviewsEnabled(u, on); });
  revalidatePath(LIST);
  backWith(back(fd), r, on ? "Avaliações ligadas: as estrelas aparecem na loja e quem recebeu a compra pode avaliar." : "Avaliações desligadas: somem da loja e do Google. Nada foi apagado.");
}

/** R-218: interruptor PRÓPRIO do e-mail que pede avaliação (desligado por padrão). Ligar grava a hora: só entregas DEPOIS dela recebem. */
export async function toggleReviewInvitesAction(fd: FormData) {
  const on = fd.get("on") === "1";
  const r = await runAdminAction(async (u) => { await setReviewInvitesEnabled(u, on); });
  revalidatePath(LIST);
  backWith(back(fd), r, on ? "Pedido de avaliação por e-mail ligado: vale só para pedidos entregues daqui para a frente. Nenhum pedido antigo recebe." : "Pedido de avaliação por e-mail desligado: nenhum e-mail novo sai.");
}

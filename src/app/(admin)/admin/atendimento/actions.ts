"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { addInternalNote, assignSupportCase, changeSupportStatus, escalateSupportPriority, removeSupportEscalation, sendStaffConversationMessage, staffReply } from "@/modules/support/support.service";
import { resendDelivery } from "@/modules/notifications/deliveries.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";
import { SUPPORT_LEVEL_UI, SUPPORT_STATUS_ADMIN, type SupportLevel, type SupportStatus } from "@config/support";

/*
 * Ações do ATENDIMENTO no painel. Sessão + permissão checadas no SERVIÇO; o formulário manda só o que o serviço aceita
 * (`.strict()`): id do atendimento, texto, chave de idempotência, versão. Nenhuma destas ações altera pedido, pagamento,
 * devolução, estoque ou orçamento — o atendente usa os links "Ver pedido"/"Ver pós-venda" para isso.
 * Resposta e nota DEVOLVEM estado (a tela mantém o texto se falhar); as demais voltam com mensagem (backWith).
 */
export type SupportFormState = { ok?: boolean; error?: string; info?: string; at?: number };
const s = (fd: FormData, k: string) => { const v = fd.get(k); return v == null || v === "" ? undefined : String(v); };
const back = (fd: FormData) => `/admin/atendimento/${String(fd.get("number") ?? "").replace(/\D/g, "")}`;
const event = async (type: "support_reply_sent" | "support_case_resolved" | "support_case_reopened", meta: Record<string, string>) => {
  try { await recordServerEvent(await analyticsContext({ create: false }), { type, meta }); } catch { /* não bloqueia */ }
};

export async function staffReplyAction(_prev: SupportFormState, fd: FormData): Promise<SupportFormState> {
  let info = "Resposta enviada ao cliente.";
  const r = await runAdminAction(async (u) => {
    const out = await staffReply(u, { caseId: s(fd, "caseId"), message: String(fd.get("message") ?? ""), k: s(fd, "k"), ...(fd.get("resolve") === "1" ? { resolve: "1" } : {}) });
    if (out.duplicate) { info = "Esta resposta já tinha sido enviada — nada foi repetido."; return; }
    await event("support_reply_sent", { author: "staff" });
    if (fd.get("resolve") === "1") await event("support_case_resolved", { via: "reply" });
    info = `${fd.get("resolve") === "1" ? "Resposta enviada e atendimento resolvido." : "Resposta enviada ao cliente."} ${out.notified ? "O cliente recebe um aviso por e-mail." : out.staffConversation
      ? "Sem novo e-mail agora: limite de avisos desta conversa (o cliente vê a mensagem ao abrir a conversa)."
      : "Sem novo e-mail: o cliente ainda não abriu o aviso anterior (a resposta aparece na conta)."}`;
  });
  if (r.error) return { error: r.error, at: Date.now() };
  revalidatePath(back(fd));
  return { ok: true, info, at: Date.now() };
}

/**
 * "Falar com o cliente" a partir da tela da entidade (orçamento, pedido): o serviço abre ou reaproveita a conversa DAQUELA
 * entidade. O formulário manda só o vínculo (tipo + id da própria tela), o texto e a chave; a tela de volta é recalculada aqui.
 */
export async function staffConversationAction(_prev: SupportFormState, fd: FormData): Promise<SupportFormState> {
  const kind = fd.get("kind") === "quote" ? "quote" : fd.get("kind") === "order" ? "order" : fd.get("kind") === "after_sales" ? "after_sales" : null;
  const id = String(fd.get("entityId") ?? "");
  if (!kind || !/^[0-9a-f-]{36}$/i.test(id)) return { error: "Tela inválida.", at: Date.now() };
  let info = "";
  const r = await runAdminAction(async (u) => {
    const out = await sendStaffConversationMessage(u, { kind, id }, { message: String(fd.get("message") ?? ""), k: s(fd, "k") });
    if (out.duplicate) { info = "Esta mensagem já tinha sido enviada — nada foi repetido."; return; }
    await event("support_reply_sent", { author: "staff" });
    info = `${out.created ? `Conversa aberta (Atendimento #${out.caseNumber}) e mensagem enviada.` : "Mensagem enviada."} ${out.notified
      ? "O cliente recebe um aviso por e-mail, sem o texto."
      : "Sem novo e-mail agora: limite de avisos desta conversa (o cliente vê a mensagem ao abrir a conversa)."}`;
  });
  if (r.error) return { error: r.error, at: Date.now() };
  revalidatePath(kind === "quote" ? `/admin/orcamentos/${id}` : kind === "after_sales" ? `/admin/pos-venda/${id}` : `/admin/pedidos/${id}`);
  return { ok: true, info, at: Date.now() };
}

export async function internalNoteAction(_prev: SupportFormState, fd: FormData): Promise<SupportFormState> {
  const r = await runAdminAction(async (u) => { await addInternalNote(u, { caseId: s(fd, "caseId"), note: String(fd.get("note") ?? ""), k: s(fd, "k") }); });
  if (r.error) return { error: r.error, at: Date.now() };
  revalidatePath(back(fd));
  return { ok: true, info: "Nota interna registrada (visível só para a equipe).", at: Date.now() };
}

// `to` vem VINCULADO no servidor (bind por botão), não de um campo do formulário
export async function changeSupportStatusAction(to: SupportStatus, fd: FormData) {
  const r = await runAdminAction(async (u) => {
    const wasResolved = fd.get("from") === "resolved";
    await changeSupportStatus(u, { caseId: s(fd, "caseId"), to, version: s(fd, "version") });
    if (to === "resolved") await event("support_case_resolved", { via: "status" });
    if (wasResolved) await event("support_case_reopened", { by: "staff" });
  });
  backWith(back(fd), r, `Situação: “${SUPPORT_STATUS_ADMIN[to].label}”.${to === "resolved" ? " O cliente recebe um aviso por e-mail." : ""}`);
}

export async function assignAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await assignSupportCase(u, { caseId: s(fd, "caseId"), assignee: s(fd, "assignee") }); });
  backWith(back(fd), r, "Responsável atualizado.");
}

// 26A.2: só ELEVAR (o servidor recusa se o calculado já estiver no nível); o nível e o motivo são revalidados no serviço
export async function escalateAction(fd: FormData) {
  let level = "";
  const r = await runAdminAction(async (u) => { level = (await escalateSupportPriority(u, { caseId: s(fd, "caseId"), level: s(fd, "level"), reason: String(fd.get("reason") ?? "") })).level; });
  backWith(back(fd), r, `Prioridade elevada para “${SUPPORT_LEVEL_UI[level as SupportLevel]?.label ?? level}”.`);
}

export async function removeEscalationAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await removeSupportEscalation(u, { caseId: s(fd, "caseId") }); });
  backWith(back(fd), r, "Elevação removida: vale a prioridade calculada.");
}

export async function resendEmailAction(fd: FormData) {
  let msg = "Aviso reenviado.";
  const r = await runAdminAction(async (u) => {
    const out = await resendDelivery(u, String(fd.get("deliveryId") ?? ""));
    msg = out === "sent" ? "Aviso reenviado ao cliente." : out === "failed" ? "O reenvio falhou de novo — veja o motivo no histórico de avisos." : "Nada a reenviar agora.";
  });
  backWith(back(fd), r, msg);
}

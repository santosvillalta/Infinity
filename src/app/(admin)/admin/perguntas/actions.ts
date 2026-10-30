"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { answerAndPublish, editAnswer, moveQuestionToPrivate, rejectQuestion, setProductQuestionsEnabled, unpublishQuestion } from "@/modules/product-feedback/questions.service";

/**
 * Tela Perguntas (PR 2 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.2). Permissões e regras no SERVIÇO
 * (`product_feedback.moderate`; ligar/desligar = `settings.write`); aqui só a entrada e a volta. Sem reautenticação: nada de dinheiro,
 * acesso ou dado de cliente vai à loja (a pergunta nunca leva o nome; a recusa só leva o motivo ao cliente).
 */
const LIST = "/admin/perguntas";
const back = (fd: FormData) => { const v = String(fd.get("$ver") ?? ""); return /^(responder|publicadas|recusadas)$/.test(v) ? `${LIST}?ver=${v}` : LIST; };
const base = (fd: FormData) => ({ id: String(fd.get("id") ?? ""), version: String(fd.get("version") ?? "") });
const refresh = (slug: FormDataEntryValue | null) => { revalidatePath(LIST); if (typeof slug === "string" && /^[a-z0-9-]{2,120}$/.test(slug)) revalidatePath(`/p/${slug}`); };

export async function publishQuestionAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await answerAndPublish(u, { ...base(fd), answer: String(fd.get("answer") ?? "") }); });
  refresh(fd.get("$slug"));
  backWith(back(fd), r, "Respondida e publicada: a pergunta já aparece na página do produto, sem o nome do cliente.");
}

export async function editAnswerAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await editAnswer(u, { ...base(fd), answer: String(fd.get("answer") ?? "") }); });
  refresh(fd.get("$slug"));
  backWith(back(fd), r, "Resposta corrigida na página do produto.");
}

export async function rejectQuestionAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await rejectQuestion(u, { ...base(fd), reason: String(fd.get("reason") ?? "") }); });
  refresh(null);
  backWith(back(fd), r, "Pergunta recusada. O cliente recebe o motivo por e-mail (sem o texto).");
}

export async function unpublishQuestionAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await unpublishQuestion(u, { ...base(fd), reason: String(fd.get("reason") ?? "") }); });
  refresh(fd.get("$slug"));
  backWith(back(fd), r, "Pergunta tirada da loja.");
}

export async function privateQuestionAction(fd: FormData) {
  let caseNumber = "";
  const r = await runAdminAction(async (u) => { caseNumber = (await moveQuestionToPrivate(u, base(fd))).caseNumber; });
  refresh(null);
  if (r.error) backWith(back(fd), r, "");
  redirect(`/admin/atendimento/${caseNumber}?msg=${encodeURIComponent("Pergunta levada para uma conversa particular. Responda o cliente aqui.")}`);
}

export async function toggleQuestionsAction(fd: FormData) {
  const on = fd.get("on") === "1";
  const r = await runAdminAction(async (u) => { await setProductQuestionsEnabled(u, on); });
  revalidatePath(LIST);
  backWith(back(fd), r, on ? "Perguntas ligadas: a página dos produtos mostra \"Perguntas e respostas\"." : "Perguntas desligadas: some da loja e ninguém pergunta. Nada foi apagado.");
}

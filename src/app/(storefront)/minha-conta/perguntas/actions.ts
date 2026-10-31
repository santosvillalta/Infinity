"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireCustomer } from "@/lib/customer-session";
import { DomainError } from "@/lib/errors";
import { removeMyQuestion } from "@/modules/product-feedback/questions.service";

/** O cliente apaga a PRÓPRIA pergunta (dono no serviço; alheia = não encontrada). Texto apagado de verdade (desenho §6). */
export async function removeMyQuestionAction(fd: FormData) {
  const me = await requireCustomer("/minha-conta/perguntas");
  const n = String(fd.get("numero") ?? "");
  let msg = "Pergunta apagada. Se ela estava publicada, já saiu da página do produto.";
  try { await removeMyQuestion(me.id, n); }
  catch (e) { msg = e instanceof DomainError ? "Não encontramos essa pergunta na sua conta." : "Não foi possível apagar agora. Tente de novo em instantes."; }
  revalidatePath("/minha-conta/perguntas");
  redirect(`/minha-conta/perguntas?msg=${encodeURIComponent(msg)}`);
}

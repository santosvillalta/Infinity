import { unstable_rethrow } from "next/navigation";
import type { ActionState } from "@/lib/admin-action";

/** r284 B3 (frase aprovada pelo dono em 29/12, segundo a coordenação): o envio pode ter chegado e só a resposta se perdeu; não afirma que nada foi criado. */
export const offlineActionError = (item: string): string => `Não recebemos a confirmação. Veja em outra aba se o ${item} já aparece na lista antes de tentar de novo. O que você digitou continua aqui.`;

/**
 * Ação do painel SEM INTERNET (R-234 parte B, melhoria 1): quando o envio nem chega ao servidor (rede caiu, sessão vencida, painel atualizado), a promessa da
 * ação é rejeitada e o React leva a tela inteira para a página de erro — junto com o que foi digitado. Aqui a falha vira uma mensagem NA tela
 * (o formulário e o texto ficam). Redirecionamento e "não encontrado" do Next passam (`unstable_rethrow`). Para formulários que usam `useActionState`.
 */
export const offlineAction = (action: (s: ActionState, fd: FormData) => Promise<ActionState>, item: "produto" | "parceiro") => async (s: ActionState, fd: FormData): Promise<ActionState> => {
  try { return await action(s, fd); }
  catch (e) { unstable_rethrow(e); return { error: offlineActionError(item), unconfirmed: true }; }
};

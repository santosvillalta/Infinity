import { unstable_rethrow } from "next/navigation";
import type { ActionState } from "@/lib/admin-action";

export const OFFLINE_ACTION_ERROR = "Não deu para enviar. O que você digitou continua aqui. Confira a internet e tente de novo. Se continuar, entre no painel em outra aba e tente outra vez.";

/**
 * Ação do painel SEM INTERNET (R-234 parte B, melhoria 1): quando o envio nem chega ao servidor (rede caiu, sessão vencida, painel atualizado), a promessa da
 * ação é rejeitada e o React leva a tela inteira para a página de erro — junto com o que foi digitado. Aqui a falha vira uma mensagem NA tela
 * (o formulário e o texto ficam). Redirecionamento e "não encontrado" do Next passam (`unstable_rethrow`). Para formulários que usam `useActionState`.
 */
export const offlineAction = (action: (s: ActionState, fd: FormData) => Promise<ActionState>) => async (s: ActionState, fd: FormData): Promise<ActionState> => {
  try { return await action(s, fd); }
  catch (e) { unstable_rethrow(e); return { error: OFFLINE_ACTION_ERROR }; }
};

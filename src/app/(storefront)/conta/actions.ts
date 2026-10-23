"use server";
import { requestHasAllowedOrigin } from "@/lib/same-origin";
import { cancelDeletionByToken } from "@/modules/privacy/privacy-account.service";
import { revertEmailChange } from "@/modules/privacy/email-change.service";

/**
 * Os links dos e-mails da privacidade (LGPD, PR-L3 — R-08 §15): funcionam SEM entrar na conta (D-4) e só pelo botão (POST) — abrir o link
 * (GET) não muda nada, então um leitor de e-mail que "visita" links não cancela nem desfaz. Origem conferida de forma estrita (SEC-01).
 */
export type LinkState = { ok: true; message: string } | { ok: false; error: string };
const BAD_ORIGIN = "Não foi possível confirmar de onde veio o pedido. Abra o link do e-mail de novo.";
const tok = (v: unknown) => (typeof v === "string" ? v.slice(0, 100) : "");

export async function cancelDeletionLinkAction(token: string): Promise<LinkState> {
  if (!(await requestHasAllowedOrigin())) return { ok: false, error: BAD_ORIGIN };
  const r = await cancelDeletionByToken(tok(token));
  return r.status === "cancelled" ? { ok: true, message: "Pronto: a exclusão foi cancelada e a sua conta continua como estava." }
    : { ok: false, error: "Este link não vale mais: a exclusão já foi cancelada ou concluída. Se precisar de ajuda, fale com o nosso atendimento." };
}

export async function revertEmailLinkAction(token: string): Promise<LinkState> {
  if (!(await requestHasAllowedOrigin())) return { ok: false, error: BAD_ORIGIN };
  const r = await revertEmailChange(tok(token));
  if (r.status === "reverted") return { ok: true, message: "Pronto: desfizemos a troca. A conta voltou a usar este e-mail, todas as sessões foram encerradas e a senha foi apagada. Crie uma senha nova em “Esqueci minha senha”." };
  if (r.status === "contested") return { ok: true, message: "Encerramos todas as sessões da conta e cancelamos a exclusão da conta, se alguém a tinha pedido, mas não deu para desfazer a troca sozinho. Nossa equipe foi avisada; fale com o nosso atendimento para concluir." };
  return { ok: false, error: "Este link não vale mais (já foi usado ou passou do prazo). Se você não reconhece a troca, fale com o nosso atendimento." };
}

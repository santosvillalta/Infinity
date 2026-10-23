/**
 * R-88 — "Liberar códigos deste e-mail" pelo PAINEL (condição do dono ao aceitar o teto de tentativas). É o mesmo desbloqueio
 * do `pnpm ops:unlock-codes` (`clearAccessCodeFailures`, fonte única): aqui só entram permissão, a confirmação de que o
 * próprio cliente pediu e teve a identidade conferida, o operador vindo da SESSÃO e a mensagem para quem atendeu.
 * Plano: docs/05-seguranca/R-88_BOTAO_LIBERAR_CODIGOS.md.
 */
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { clearAccessCodeFailures, PURPOSES, type Purpose } from "./customer-auth.service";
import { notAnonymized } from "@/lib/anonymized-email";

/** Finalidades como o atendente as conhece (a tela e a mensagem usam estes nomes). */
export const ACCESS_CODE_PURPOSE_LABEL: Record<Purpose, string> = {
  order_lookup: "Consultar pedido",
  verify_email: "Confirmar cadastro",
  password_reset: "Trocar senha (esqueci minha senha)",
  quote_access: "Ver um orçamento",
  quote_list: "Lista de orçamentos por e-mail",
  login: "Entrar com o Google (e-mail que não é Gmail)",
  account_delete: "Excluir a conta (Minha conta)",
  email_change_current: "Trocar e-mail: código no e-mail atual",
  email_change_new: "Trocar e-mail: código no e-mail novo",
  data_export: "Baixar os dados (Minha conta)",
};

const inputSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email().refine(notAnonymized),
  purpose: z.enum(["all", ...PURPOSES]),
  confirmed: z.string().optional(),
});

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export async function unlockAccessCodesFromPanel(user: SessionUser, raw: unknown) {
  requirePermission(user, "customers.write");
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    throw new ValidationError(field === "email" ? "Digite o e-mail do cliente (ex.: nome@exemplo.com)." : "Escolha qual código liberar.", field);
  }
  const input = parsed.data;
  if (input.confirmed !== "1") throw new ValidationError("Marque que o próprio cliente pediu e que você conferiu a identidade dele.", "confirmed");
  const purpose = input.purpose === "all" ? undefined : input.purpose;
  // operador = quem está logado (nunca digitado); o serviço recusa nome com "@" ou igual a uma finalidade
  const operator = (user.name || "").replace(/@/g, " ").trim().slice(0, 80) || "Painel";
  const r = await clearAccessCodeFailures(input.email, { purpose, operator, actorId: user.id });

  const what = purpose ? `“${ACCESS_CODE_PURPOSE_LABEL[purpose]}”` : "todas as finalidades";
  const lines = [`Códigos liberados para ${what}: ${plural(r.deletedFailures, "tentativa errada", "tentativas erradas")} e ${plural(r.deletedCodes, "código", "códigos")} apagados. O cliente já pode pedir um código novo.`];
  if (purpose && r.remainingCodes > 0)
    lines.push(`Ainda há ${plural(r.remainingCodes, "código", "códigos")} de outras finalidades contando no limite diário de envio. Se o cliente não recebe códigos novos, libere de novo com “Todas”.`);
  if (!purpose || purpose === "verify_email")
    lines.push("Isto encerra o cadastro em andamento: o cliente refaz o cadastro ou usa “Esqueci minha senha”.");
  return { ...r, purpose: input.purpose, message: lines.join(" ") };
}

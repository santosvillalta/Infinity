import { ZodError } from "zod";
import { currentUser } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import type { AdminSessionUser } from "@/modules/auth/admin-sessions.service";

/** `unconfirmed`: o envio saiu e a resposta não voltou — a loja não sabe se salvou; a tela mostra aviso amarelo ("Atenção:"), nunca falha em vermelho. */
export type ActionState = { ok?: boolean; error?: string; field?: string; id?: string; unconfirmed?: boolean };

/**
 * Envelopa uma Server Action do painel: exige sessão (a do servidor — B1), converte erros de domínio em mensagens, nunca vaza
 * stack. O usuário traz a reautenticação (`requireStepUp`) e a situação do 2FA.
 */
export async function runAdminAction(fn: (user: AdminSessionUser) => Promise<ActionState | void>): Promise<ActionState> {
  const user = await currentUser();
  if (!user) return { error: "Sessão expirada. Entre novamente." };
  try {
    return (await fn(user)) ?? { ok: true };
  } catch (e) {
    if (e instanceof ZodError) { const i = e.issues[0]; return { error: `${i.path.join(".") || "campo"}: ${i.message}`, field: String(i.path[0] ?? "") }; }
    if (e instanceof ForbiddenError || e instanceof DomainError) return { error: e.message, field: (e as DomainError).field };
    if (e && typeof e === "object" && "digest" in e) throw e; // NEXT_REDIRECT
    console.error(e);
    return { error: "Algo deu errado do nosso lado. Tente de novo; se repetir, fale com o suporte." };
  }
}

/** FormData → objeto simples (checkbox ausente = false; vazio = undefined). */
export function formToObject(fd: FormData, checkboxes: string[] = []): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$")) o[k] = v === "" ? undefined : v;
  for (const c of checkboxes) o[c] = fd.get(c) === "on" || fd.get(c) === "true";
  return o;
}

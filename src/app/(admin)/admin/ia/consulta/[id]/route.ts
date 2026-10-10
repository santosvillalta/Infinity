import { currentUser } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import { getAiRequest } from "@/modules/ai/agent/chat.service";
import { json } from "../../http";

export const dynamic = "force-dynamic";

/**
 * Infinity AI R1 — reabre uma consulta do PRÓPRIO usuário (após recarregar a página). Leitura sem efeito: não chama a IA.
 * Consulta de outro usuário, vencida ou inexistente ⇒ 404 (sem distinguir). Permissões mudaram ⇒ não exibe a resposta.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return json(401, { error: "Sua sessão expirou. Entre novamente." });
  try { return json(200, await getAiRequest(user, (await ctx.params).id)); }
  catch (e) {
    if (e instanceof ForbiddenError) return json(403, { error: "Você não tem acesso à consulta por IA." });
    if (e instanceof DomainError && e.code === "not_found") return json(404, { error: "Consulta não encontrada." });
    console.error("[ai-chat] ler", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível abrir a consulta agora." });
  }
}
